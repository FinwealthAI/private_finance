#!/usr/bin/env python3
"""Nhập sao kê thường niên của công ty bảo hiểm vào Finwealth và đối chiếu với hợp đồng.

Mọi phép kiểm tra nằm trong app (insurance.js: audit) để màn hình Bảo hiểm và skill dùng chung một logic.
Script chạy mã của app bên trong container wallet_ui, nên không cần đăng nhập và dùng đúng validation của app.
Không bao giờ in token Firefly.
"""
import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import urllib.request

CONTAINER = "wallet_ui"
# FINWEALTH_DOCKER_HOST (vd ssh://user@may-chu-tailscale) cho docker exec chạy trên máy chủ đang giữ dữ liệu
# mà không đổi DOCKER_HOST của cả shell; bỏ trống là docker trên máy này.
DOCKER_ENV = {**os.environ, "DOCKER_HOST": os.environ["FINWEALTH_DOCKER_HOST"]} if os.environ.get("FINWEALTH_DOCKER_HOST") else None
DEFAULT_PROFILES = os.environ.get("FINWEALTH_PROFILES_FILE") or os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "firefly-iii", "import", "profiles.json")
)
LEVEL_TEXT = {"danger": "GẤP", "warn": "CHÚ Ý", "info": "LƯU Ý", "ok": "KHỚP"}

# Chạy trong container: đọc {command, payload} từ biến PAYLOAD, in JSON ra stdout.
NODE_RUNNER = r"""
const {openDatabase}=require('/app/db.js'),lib=require('/app/insurance.js');
const request=JSON.parse(process.env.PAYLOAD||'{}');
const store=openDatabase(process.env.WALLET_DB_FILE||'/data/db/wallet-ui.db');
const contracts=store.insuranceContracts(),values=store.insuranceValues();
const find=ref=>contracts.find(item=>String(item.id)===String(ref)||item.policyNo===String(ref));
const auditOf=contract=>lib.audit(contract,values.filter(item=>item.contractId===contract.id));
const brief=contract=>({id:contract.id,name:contract.name,insurer:contract.insurer,policyNo:contract.policyNo,insured:contract.insured,profileId:contract.profileId,startDate:contract.startDate,mandatoryYears:contract.mandatoryYears,adminFeeMonth:contract.adminFeeMonth,initialFees:contract.initialFees,guarantee:contract.guarantee,costSchedule:(contract.costSchedule||[]).length,statements:values.filter(item=>item.contractId===contract.id).map(item=>({asOf:item.asOf,value:item.value,periodStart:item.periodStart}))});
let out;
if(request.command==='contracts')out=contracts.map(brief);
else if(request.command==='audit')out=contracts.filter(item=>!request.contract||find(request.contract)?.id===item.id).map(contract=>({contract:brief(contract),audit:auditOf(contract)}));
else if(request.command==='links')out={profiles:Object.fromEntries(contracts.map(item=>[item.id,item.profileId])),links:store.insuranceLinks().filter(link=>['premium','topup'].includes(link.kind)),statements:values.filter(item=>item.periodStart),contracts:contracts.map(brief)};
else if(request.command==='record'){
  const results=[];
  for(const entry of request.entries){
    const contract=find(entry.contractId??entry.policyNo);
    if(!contract)throw new Error('Không tìm thấy hợp đồng '+(entry.contractId??entry.policyNo));
    const row=lib.valueInput(entry);
    if(!request.dryRun)store.saveInsuranceValue(contract.id,row);
    const merged=values.filter(item=>item.contractId===contract.id&&item.asOf!==row.asOf).concat([{id:-1,contractId:contract.id,...row}]);
    const audit=lib.audit(contract,merged).find(item=>item.asOf===row.asOf)||{asOf:row.asOf,periodStart:row.periodStart,checks:[]};
    results.push({contract:brief(contract),saved:!request.dryRun,row,audit});
  }
  out=results;
}else throw new Error('Lệnh không hợp lệ: '+request.command);
store.close();
console.log(JSON.stringify(out));
"""


def run_node(command, **payload):
    request = json.dumps({"command": command, **payload}, ensure_ascii=False)
    result = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PAYLOAD={request}", CONTAINER, "node", "-"],
        input=NODE_RUNNER, capture_output=True, text=True, env=DOCKER_ENV,
    )
    if result.returncode != 0:
        raise RuntimeError((result.stderr or result.stdout).strip().splitlines()[-1] if (result.stderr or result.stdout).strip() else "docker exec thất bại")
    lines = [line for line in result.stdout.splitlines() if line.startswith(("{", "["))]
    if not lines:
        raise RuntimeError("Không đọc được kết quả từ container: " + result.stdout[-300:])
    return json.loads(lines[-1])


def vn(day):
    return dt.date.fromisoformat(day).strftime("%d/%m/%Y") if day else "—"


def print_audit(item):
    contract = item["contract"]
    print(f"\n== {contract['name']} · {contract['policyNo']} · {contract['insured']}")
    if not item["audit"]:
        print("   Chưa có sao kê thường niên (cần kỳ sao kê và số dư đầu kỳ).")
    worst = "ok"
    order = ["ok", "info", "warn", "danger"]
    for period in item["audit"]:
        if not period["periodStart"]:
            print(f"   Sao kê {vn(period['asOf'])}: chỉ lưu giá trị tài khoản, chưa có số liệu kỳ nên chưa đối chiếu.")
            continue
        print(f"   Kỳ {vn(period['periodStart'])} – {vn(period['asOf'])}")
        for check in period["checks"]:
            print(f"     [{LEVEL_TEXT[check['level']]:<5}] {check['text']}")
            if order.index(check["level"]) > order.index(worst):
                worst = check["level"]
    return worst


def read_entries(filename):
    with open(filename, encoding="utf-8") as handle:
        data = json.load(handle)
    return data if isinstance(data, list) else [data]


def firefly_transaction(base_url, token, txn_id):
    request = urllib.request.Request(
        f"{base_url}/api/v1/transactions/{txn_id}",
        headers={"Authorization": "Bearer " + token, "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            splits = json.load(response)["data"]["attributes"]["transactions"]
    except Exception:
        return None
    return {"date": splits[0]["date"][:10], "amount": sum(float(item["amount"]) for item in splits), "description": splits[0]["description"]}


def command_ledger(args):
    """So sánh phí đóng trong kỳ ghi trên sao kê với các giao dịch Firefly đã gán vào hợp đồng."""
    data = run_node("links")
    with open(args.profiles, encoding="utf-8") as handle:
        tokens = {item["id"]: item["token"] for item in json.load(handle).get("profiles", [])}
    contracts = {item["id"]: item for item in data["contracts"]}
    problems = 0
    for contract_id, contract in contracts.items():
        if args.contract and str(args.contract) not in (str(contract_id), contract["policyNo"]):
            continue
        periods = [row for row in data["statements"] if row.get("contractId") == contract_id and row.get("premium") is not None]
        links = [link for link in data["links"] if link["contractId"] == contract_id]
        print(f"\n== {contract['name']} · {contract['policyNo']}")
        txns = []
        for link in links:
            token = tokens.get(link["profileId"])
            info = firefly_transaction(args.base_url, token, link["txnId"]) if token else None
            if not info:
                print(f"   [CHÚ Ý] Không đọc được giao dịch {link['txnId']} (hồ sơ {link['profileId']}).")
                problems += 1
                continue
            txns.append({**info, **link})
            if link["profileId"] != contract["profileId"]:
                print(f"   [CHÚ Ý] Giao dịch {link['txnId']} ({vn(info['date'])}, {info['amount']:,.0f}) nằm ở hồ sơ khác hồ sơ ghi sổ của hợp đồng.")
                problems += 1
        if not periods:
            print("   Chưa có sao kê thường niên có ghi phí đã đóng trong kỳ nên chưa đối chiếu được sổ.")
        for row in periods:
            start, end = dt.date.fromisoformat(row["periodStart"]), dt.date.fromisoformat(row["asOf"])
            inside = [t for t in txns if start <= dt.date.fromisoformat(t["date"]) <= end]
            near = [t for t in txns if t not in inside and abs((dt.date.fromisoformat(t["date"]) - (start if dt.date.fromisoformat(t["date"]) < start else end)).days) <= args.tolerance_days]
            booked = sum(t["amount"] for t in inside)
            label = f"Kỳ {vn(row['periodStart'])} – {vn(row['asOf'])}: sao kê {row['premium']:,.0f}, sổ {booked:,.0f}"
            if abs(booked - row["premium"]) <= 1:
                print(f"   [KHỚP ] {label}")
            else:
                problems += 1
                print(f"   [GẤP  ] {label} → lệch {booked - row['premium']:+,.0f}")
            for t in inside + near:
                print(f"            · {vn(t['date'])} {t['amount']:,.0f} {t['description']} (giao dịch {t['txnId']}){'' if t in inside else ' — sát ranh giới kỳ, kiểm tra ngày công ty bảo hiểm nhận phí'}")
    print(f"\nTổng số điểm cần xem: {problems}")
    return 2 if problems else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("contracts", help="Liệt kê hợp đồng và tham số dùng để đối chiếu")
    record = sub.add_parser("record", help="Lưu sao kê từ file JSON rồi in kết quả đối chiếu")
    record.add_argument("--file", required=True)
    record.add_argument("--dry-run", action="store_true", help="Chỉ kiểm tra, không ghi vào app")
    audit = sub.add_parser("audit", help="In kết quả đối chiếu của các sao kê đã lưu")
    audit.add_argument("--contract", help="Mã hợp đồng trong app hoặc số hợp đồng bảo hiểm")
    ledger = sub.add_parser("ledger", help="Đối chiếu phí đã đóng trên sao kê với giao dịch Firefly đã gán")
    ledger.add_argument("--contract")
    ledger.add_argument("--profiles", default=DEFAULT_PROFILES)
    ledger.add_argument("--base-url", default=os.environ.get("FIREFLY_BASE_URL", "http://127.0.0.1"))
    ledger.add_argument("--tolerance-days", type=int, default=10)
    args = parser.parse_args()

    if args.command == "contracts":
        for item in run_node("contracts"):
            print(f"#{item['id']} {item['name']} · {item['policyNo']} · {item['insurer']} · người được bảo hiểm {item['insured']} · hồ sơ ghi sổ {item['profileId']}")
            print(f"    hiệu lực {vn(item['startDate'])} · bắt buộc {item['mandatoryYears']} năm · phí quản lý hợp đồng {item['adminFeeMonth']:,.0f}/tháng · phí ban đầu {item['initialFees'] or 'chưa nhập'} · lãi cam kết {item['guarantee'] or 'không'} · bảng phí rủi ro {item['costSchedule']} dòng")
            for statement in item["statements"]:
                print(f"    sao kê {vn(statement['asOf'])}: {statement['value']:,.0f}{' (có kỳ ' + vn(statement['periodStart']) + ')' if statement['periodStart'] else ''}")
        return 0
    if args.command == "record":
        results = run_node("record", entries=read_entries(args.file), dryRun=args.dry_run)
        worst = "ok"
        for result in results:
            print(f"{'[THỬ] ' if args.dry_run else '[ĐÃ LƯU] '}{result['contract']['name']}: sao kê {vn(result['row']['asOf'])} giá trị {result['row']['value']:,.0f}")
            worst = max(worst, print_audit({"contract": result["contract"], "audit": [result["audit"]]}), key=["ok", "info", "warn", "danger"].index)
        return 2 if worst == "danger" else 0
    if args.command == "audit":
        worst = "ok"
        for item in run_node("audit", contract=args.contract):
            worst = max(worst, print_audit(item), key=["ok", "info", "warn", "danger"].index)
        return 2 if worst == "danger" else 0
    return command_ledger(args)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print(f"AUDIT_FAILED: {error}", file=sys.stderr)
        sys.exit(1)
