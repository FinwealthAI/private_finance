#!/usr/bin/env python3
"""Ghi hồ sơ bồi thường bảo hiểm sức khỏe vào Finwealth và tính hạn mức còn lại.

Mọi phép tính (phân bổ vào quyền lợi, hạn mức chung, hạn mức còn lại, kiểm tra vượt giới hạn) nằm trong app (insurance.js: claimInput, limits, claimChecks)
để màn hình Tài khoản › Bảo hiểm và skill dùng chung một logic. Script chạy mã của app bên trong container wallet_ui, nên không cần đăng nhập.
Chỉ ghi vào cơ sở dữ liệu của app (không đụng Firefly). Không bao giờ in token.
"""
import argparse
import json
import os
import subprocess
import sys

CONTAINER = "wallet_ui"
# FINWEALTH_DOCKER_HOST (vd ssh://user@may-chu-tailscale) cho docker exec chạy trên máy chủ đang giữ dữ liệu
# mà không đổi DOCKER_HOST của cả shell; bỏ trống là docker trên máy này.
DOCKER_ENV = {**os.environ, "DOCKER_HOST": os.environ["FINWEALTH_DOCKER_HOST"]} if os.environ.get("FINWEALTH_DOCKER_HOST") else None
LEVEL_TEXT = {"danger": "GẤP", "warn": "CHÚ Ý", "info": "LƯU Ý", "ok": "KHỚP"}
STATUS_TEXT = {"approved": "được duyệt", "partial": "duyệt một phần", "rejected": "từ chối", "pending": "đang chờ"}

NODE_RUNNER = r"""
const {openDatabase}=require('/app/db.js'),lib=require('/app/insurance.js');
const request=JSON.parse(process.env.PAYLOAD||'{}');
const store=openDatabase(process.env.WALLET_DB_FILE||'/data/db/wallet-ui.db');
const norm=value=>String(value??'').normalize('NFC').trim().toLowerCase();
const contracts=store.insuranceContracts().filter(item=>!request.kind||item.kind===request.kind);
const claims=store.insuranceClaims(),claimLines=store.insuranceClaimLines(),allBenefits=store.insuranceBenefits();
const fail=message=>{throw new Error(message)};
function findContract(ref){
  if(ref===undefined||ref===null||ref==='')fail('Thiếu hợp đồng (số hiệu hợp đồng trong app hoặc tên người được bảo hiểm).');
  const text=String(ref),byId=contracts.find(item=>String(item.id)===text);if(byId)return byId;
  const byName=contracts.filter(item=>norm(item.insured).includes(norm(text)));
  if(byName.length===1)return byName[0];
  fail(byName.length?`“${text}” khớp nhiều hợp đồng: ${byName.map(item=>`#${item.id} ${item.insured}`).join(', ')}. Dùng số hợp đồng.`:`Không tìm thấy hợp đồng “${text}” (loại ${request.kind||'bất kỳ'}).`);
}
const benefitsOf=contract=>allBenefits.filter(item=>item.contractId===contract.id);
function resolveBenefit(contract,ref){
  const list=benefitsOf(contract);
  if(typeof ref==='number'||/^\d+$/.test(String(ref))){const hit=list.find(item=>item.id===Number(ref));if(!hit)fail(`Quyền lợi #${ref} không thuộc hợp đồng #${contract.id}.`);return hit.id}
  const exact=list.filter(item=>norm(item.name)===norm(ref));if(exact.length===1)return exact[0].id;
  const part=list.filter(item=>norm(item.name).includes(norm(ref)));if(part.length===1)return part[0].id;
  fail(part.length?`Quyền lợi “${ref}” khớp nhiều dòng: ${part.map(item=>`#${item.id} ${item.name}`).join(' | ')}.`:`Không có quyền lợi “${ref}” trong hợp đồng #${contract.id}. Chạy lệnh contracts để xem danh sách.`);
}
const limitRows=(contract,claimList,lineList)=>{
  const benefits=benefitsOf(contract),map=lib.limits(contract,benefits,claimList.filter(item=>item.contractId===contract.id),lineList);
  return benefits.filter(item=>item.limitType).map(item=>({id:item.id,name:item.name,type:item.limitType,poolId:item.poolId,amount:item.amount,maxCount:item.maxCount,...map.get(item.id)}));
};
const brief=contract=>({id:contract.id,insured:contract.insured,name:contract.name,kind:contract.kind,insurer:contract.insurer,startDate:contract.startDate,endDate:contract.endDate,status:contract.status});
let out;
try{
if(request.command==='contracts')out=contracts.map(contract=>({contract:brief(contract),benefits:benefitsOf(contract).map(item=>({id:item.id,name:item.name,product:item.product,type:item.limitType,amount:item.amount,maxDays:item.maxCount,poolId:item.poolId,basis:item.basis}))}));
else if(request.command==='limits')out=contracts.filter(item=>!request.contract||findContract(request.contract).id===item.id).map(contract=>({contract:brief(contract),rows:limitRows(contract,claims,claimLines)}));
else if(request.command==='claims')out=claims.filter(item=>contracts.some(contract=>contract.id===item.contractId)&&(!request.contract||item.contractId===findContract(request.contract).id)).map(item=>({...item,insured:contracts.find(contract=>contract.id===item.contractId).insured,lines:claimLines.filter(line=>line.claimId===item.id).map(line=>({...line,benefit:allBenefits.find(benefit=>benefit.id===line.benefitId)?.name}))}));
else if(request.command==='delete'){
  const claim=claims.find(item=>item.id===Number(request.id));if(!claim)fail(`Không có hồ sơ #${request.id}.`);
  if(!request.dryRun)store.deleteInsuranceClaim(claim.id);out={deleted:!request.dryRun,claim};
}else if(request.command==='record'){
  out=[];
  for(const entry of request.entries){
    const contract=findContract(entry.contract??entry.contractId),benefits=benefitsOf(contract);
    const lines=(entry.lines||[]).map(line=>({...line,benefitId:resolveBenefit(contract,line.benefit??line.benefitId)}));
    const data=lib.claimInput({...entry,contractId:contract.id,lines},benefits);
    const existing=data.claimNo?claims.find(item=>item.contractId===contract.id&&item.claimNo===data.claimNo):null;
    const checks=lib.claimChecks(contract,benefits,data,claims,claimLines,existing?existing.id:null);
    const duplicate=claims.find(item=>item.contractId===contract.id&&item.id!==existing?.id&&item.treatmentDate===data.treatmentDate&&item.approved===data.approved&&item.facility===data.facility);
    if(duplicate)checks.push({level:'warn',text:`Có thể trùng hồ sơ #${duplicate.id} (cùng ngày khám, cơ sở và số tiền được duyệt). Nếu đúng là cùng một hồ sơ thì đừng ghi lại.`});
    let id=existing?existing.id:null;
    if(!request.dryRun)id=store.saveInsuranceClaim(id,data);
    const simClaims=claims.filter(item=>item.id!==existing?.id).concat([{id:id||-1,...data}]);
    const simLines=claimLines.filter(line=>line.claimId!==existing?.id).concat(data.lines.map(line=>({claimId:id||-1,...line})));
    const touched=new Set(data.lines.flatMap(line=>{const benefit=benefits.find(item=>item.id===line.benefitId);return [benefit.id,benefit.poolId].filter(Boolean)}));
    out.push({contract:brief(contract),saved:!request.dryRun,id,updated:Boolean(existing),claim:data,checks,after:limitRows(contract,simClaims,simLines).filter(row=>touched.has(row.id))});
  }
}else if(request.command==='setup-limits'){
  // Gắn loại hạn mức và hạn mức chung cho quyền lợi của chương trình HSC/PTICARE theo tên quyền lợi (chạy lại an toàn); dùng sau khi nhập hợp đồng của năm mới.
  const IN='Giới hạn chung nội trú / người / năm',OUT='Giới hạn chung ngoại trú và chăm sóc răng / người / năm',AID='Trợ cấp nằm viện (tối đa 60 ngày/năm)';
  const RULES=[['Chi phí y tế do tai nạn','year',null,null],[IN,'pool',null,null],['Viện phí (tối đa 60 ngày/năm)','day',IN,60],['Phòng chăm sóc đặc biệt / ICU (tối đa 45 ngày/năm)','day',IN,45],['Phẫu thuật / thủ thuật','event',IN,null],['Điều trị tại phòng cấp cứu','event',IN,null],['Vận chuyển cấp cứu nội địa bằng xe cứu thương hoặc taxi','event',IN,null],['Chi phí trước nhập viện (30 ngày)','year',IN,null],['Điều trị sau xuất viện (30 ngày)','year',IN,null],['Y tá chăm sóc tại nhà (15 ngày sau xuất viện)','year',IN,null],['Hỗ trợ mai táng','event',IN,null],['Phẫu thuật theo yêu cầu, ngoài giờ tại cơ sở y tế nhà nước','event',IN,null],[OUT,'pool',null,null],['Một lần khám và điều trị ngoại trú','visit',OUT,null],['Chăm sóc răng','year',OUT,null],['Xét nghiệm có kết quả âm tính liên quan chẩn đoán cuối','year',OUT,null],['Vitamin, thuốc bổ, thực phẩm chức năng ngoại trú (kê kèm thuốc điều trị)','year',OUT,null],['Nước muối sinh lý, nước biển sâu, nước mắt nhân tạo, men vi sinh','year',OUT,null],['Thiết bị y tế khác (vớ y khoa, miếng cao dán…)','year',OUT,null],['Khám từ xa (trực tuyến)','visit',OUT,null],['Trợ cấp lương nghỉ điều trị nội trú do ốm đau, bệnh tật','day',null,90],['Trợ cấp ngày nghỉ điều trị tai nạn','day',null,90]];
  const TIERS=['Trợ cấp nằm viện: bệnh viện tư/quốc tế hoặc khoa dịch vụ/quốc tế/tự nguyện','Trợ cấp nằm viện: bệnh viện công','Trợ cấp nằm viện: khám dùng BHYT (BHYT thanh toán từ 50% trở lên)'];
  out=[];
  for(const contract of contracts.filter(item=>!request.contract||findContract(request.contract).id===item.id)){
    const list=()=>store.insuranceBenefits().filter(item=>item.contractId===contract.id),byName=name=>list().find(item=>item.name===name);
    let aid=byName(AID);const tiers=TIERS.map(byName).filter(Boolean);let created=0,updated=0;
    if(!aid&&tiers.length&&!request.dryRun){const first=tiers[0],id=store.saveInsuranceBenefit(null,{...first,id:undefined,name:AID,amount:null,basis:'Dùng chung cho 3 mức bên dưới, tối đa 60 ngày mỗi năm',conditions:'',notes:'',maxCount:60,usedCount:0,limitType:'pool',poolId:null,sort:first.sort-1});aid=store.insuranceBenefit(id);created++}
    const missing=[];
    for(const [name,type,poolName,maxDays] of RULES){
      const benefit=byName(name);if(!benefit){missing.push(name);continue}
      if(!request.dryRun)store.saveInsuranceBenefit(benefit.id,{...benefit,limitType:type,poolId:poolName?byName(poolName)?.id??null:null,maxCount:maxDays??benefit.maxCount});updated++;
    }
    for(const name of TIERS){const benefit=byName(name);if(benefit&&aid&&!request.dryRun){store.saveInsuranceBenefit(benefit.id,{...benefit,limitType:'day',poolId:aid.id});updated++}}
    out.push({contract:brief(contract),created,updated,missing});
  }
}else fail('Lệnh không hợp lệ: '+request.command);
}catch(error){console.log(JSON.stringify({error:error.message}));process.exit(1)}
store.close();
console.log(JSON.stringify(out));
"""


def run_node(command, **payload):
    request = json.dumps({"command": command, **payload}, ensure_ascii=False)
    result = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PAYLOAD={request}", CONTAINER, "node", "-"],
        input=NODE_RUNNER, capture_output=True, text=True, env=DOCKER_ENV,
    )
    lines = [line for line in result.stdout.splitlines() if line.startswith(("{", "["))]
    if lines:
        parsed = json.loads(lines[-1])
        if isinstance(parsed, dict) and "error" in parsed and result.returncode != 0:
            raise RuntimeError(parsed["error"])
        if result.returncode == 0:
            return parsed
    message = (result.stderr or result.stdout).strip().splitlines()
    raise RuntimeError(message[-1] if message else "docker exec thất bại")


def vnd(value):
    return f"{round(value):,}".replace(",", ".") + " đ"


def day(value):
    return f"{value[8:10]}/{value[5:7]}/{value[:4]}" if value else "—"


def print_limits(rows, indent="  "):
    for row in rows:
        parts = []
        if row.get("limit") is not None:
            parts.append(f"đã dùng {vnd(row['usedAmount'])} / hạn mức {vnd(row['limit'])}, còn {vnd(row['remaining'])}")
            if row.get("available") is not None and row["available"] < row["remaining"]:
                parts.append(f"thực tế còn dùng được {vnd(row['available'])} (vì hạn mức chung)")
        elif row.get("usedAmount"):
            parts.append(f"đã được duyệt {vnd(row['usedAmount'])}")
        if row.get("maxDays") is not None:
            parts.append(f"ngày {row['usedDays']}/{row['maxDays']} (còn {row['remainingDays']})")
        if parts:
            print(f"{indent}- {row['name']}: " + "; ".join(parts))


def cmd_contracts(args):
    for entry in run_node("contracts", kind=args.kind):
        c = entry["contract"]
        print(f"#{c['id']} {c['insured']} · {c['name']} · {day(c['startDate'])} → {day(c['endDate'])} ({c['status']})")
        for b in entry["benefits"]:
            limit = []
            if b["type"]:
                limit.append(b["type"])
            if b["amount"] is not None:
                limit.append(vnd(b["amount"]))
            if b["maxDays"] is not None:
                limit.append(f"tối đa {b['maxDays']} ngày")
            if b["poolId"]:
                limit.append(f"thuộc #{b['poolId']}")
            print(f"    #{b['id']} {b['name']}" + (f"  [{' · '.join(limit)}]" if limit else ""))


def cmd_limits(args):
    for entry in run_node("limits", kind=args.kind, contract=args.contract):
        c = entry["contract"]
        print(f"#{c['id']} {c['insured']} · {day(c['startDate'])} → {day(c['endDate'])}")
        print_limits(entry["rows"]) if entry["rows"] else print("  (chưa có quyền lợi nào khai báo hạn mức)")


def cmd_claims(args):
    rows = run_node("claims", kind=args.kind, contract=args.contract)
    if not rows:
        print("Chưa có hồ sơ bồi thường nào.")
    for r in rows:
        print(f"#{r['id']} {r['insured']} · khám {day(r['treatmentDate'])} · {r['facility'] or '—'} · yêu cầu {vnd(r['claimed'])} → duyệt {vnd(r['approved'])} ({STATUS_TEXT.get(r['status'], r['status'])})" + (f" · số hồ sơ {r['claimNo']}" if r["claimNo"] else ""))
        for line in r["lines"]:
            print(f"    {line['benefit']}: {vnd(line['amount'])}" + (f" · {line['days']} ngày" if line["days"] else ""))


def cmd_record(args):
    with open(args.file, encoding="utf-8") as handle:
        data = json.load(handle)
    entries = data if isinstance(data, list) else [data]
    results = run_node("record", kind=args.kind, entries=entries, dryRun=args.dry_run)
    worst = 0
    for result in results:
        c, claim = result["contract"], result["claim"]
        state = "CHƯA LƯU (chạy thử)" if not result["saved"] else ("ĐÃ CẬP NHẬT hồ sơ #%d" if result["updated"] else "ĐÃ LƯU hồ sơ #%d") % result["id"]
        print(f"{state} · hợp đồng #{c['id']} {c['insured']}")
        print(f"  Khám {day(claim['treatmentDate'])}" + (f" → {day(claim['endDate'])}" if claim["endDate"] else "") + f" · {claim['facility'] or '—'} · {claim['diagnosis'] or '—'}")
        print(f"  Yêu cầu {vnd(claim['claimed'])} → được duyệt {vnd(claim['approved'])} ({STATUS_TEXT.get(claim['status'], claim['status'])}); không được duyệt {vnd(max(0, claim['claimed'] - claim['approved']))}")
        for line in claim["lines"]:
            print(f"    phân bổ: quyền lợi #{line['benefitId']} {vnd(line['amount'])}" + (f" · {line['days']} ngày" if line["days"] else ""))
        for check in result["checks"]:
            print(f"  [{LEVEL_TEXT.get(check['level'], check['level'])}] {check['text']}")
            worst = max(worst, 2 if check["level"] == "danger" else 1 if check["level"] == "warn" else 0)
        print("  Hạn mức sau hồ sơ này:")
        print_limits(result["after"], "    ")
    return 2 if worst == 2 else 0


def cmd_setup(args):
    for entry in run_node("setup-limits", kind=args.kind, contract=args.contract, dryRun=args.dry_run):
        c = entry["contract"]
        print(f"#{c['id']} {c['insured']}: " + ("chạy thử, chưa lưu" if args.dry_run else f"đã gắn hạn mức cho {entry['updated']} quyền lợi, thêm {entry['created']} dòng hạn mức chung"))
        for name in entry["missing"]:
            print(f"    không có trong hợp đồng này (bỏ qua): {name}")


def cmd_delete(args):
    result = run_node("delete", id=args.id, dryRun=args.dry_run)
    print(("Đã xóa" if result["deleted"] else "Sẽ xóa (chạy thử)") + f" hồ sơ #{result['claim']['id']} khám {day(result['claim']['treatmentDate'])}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--kind", default="health", help="loại hợp đồng, mặc định health")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("contracts", help="hợp đồng và quyền lợi (số hiệu để phân bổ)").set_defaults(func=cmd_contracts)
    p = sub.add_parser("limits", help="hạn mức còn lại"); p.add_argument("--contract"); p.set_defaults(func=cmd_limits)
    p = sub.add_parser("claims", help="hồ sơ đã ghi"); p.add_argument("--contract"); p.set_defaults(func=cmd_claims)
    p = sub.add_parser("record", help="ghi hồ sơ từ file JSON"); p.add_argument("--file", required=True); p.add_argument("--dry-run", action="store_true"); p.set_defaults(func=cmd_record)
    p = sub.add_parser("setup-limits", help="gắn loại hạn mức và hạn mức chung cho quyền lợi (hợp đồng năm mới)"); p.add_argument("--contract"); p.add_argument("--dry-run", action="store_true"); p.set_defaults(func=cmd_setup)
    p = sub.add_parser("delete", help="xóa hồ sơ"); p.add_argument("--id", type=int, required=True); p.add_argument("--dry-run", action="store_true"); p.set_defaults(func=cmd_delete)
    args = parser.parse_args()
    try:
        sys.exit(args.func(args) or 0)
    except RuntimeError as error:
        print(f"Lỗi: {error}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
