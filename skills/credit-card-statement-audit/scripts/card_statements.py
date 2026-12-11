#!/usr/bin/env python3
"""Đối chiếu sao kê thẻ tín dụng với sổ Firefly và cập nhật điểm thưởng trong Finwealth.

- `parse`: đọc PDF sao kê (có mật khẩu) bằng pdftotext trên máy này, in JSON. Mật khẩu lấy từ biến môi trường
  CARD_PDF_PASSWORD (không để trên dòng lệnh, không lưu ở đâu).
- `cards`: liệt kê thẻ tín dụng trong các hồ sơ và tình trạng thiết lập.
- `audit`: so từng dòng sao kê với giao dịch của thẻ trong sổ, đối chiếu dư nợ và điểm thưởng (chỉ đọc).
- `apply`: lưu sao kê thực tế + số điểm vào cấu hình thẻ; `--configure` điền ngày sao kê/hạn trả/hạn mức/lãi suất từ sao kê;
  `--add-fees` ghi các khoản phí có trên sao kê mà sổ còn thiếu.

Phần đối chiếu và ghi nằm trong app (WalletUIClone/card.js) và chạy bên trong container wallet_ui, nên màn hình
Tài khoản › Thẻ tín dụng và skill dùng chung một logic, không cần đăng nhập. Không bao giờ in token Firefly.
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys

CONTAINER = "wallet_ui"
# FINWEALTH_DOCKER_HOST (vd ssh://user@may-chu-tailscale) cho docker exec chạy trên máy chủ đang giữ dữ liệu
# mà không đổi DOCKER_HOST của cả shell; bỏ trống là docker trên máy này.
DOCKER_ENV = {**os.environ, "DOCKER_HOST": os.environ["FINWEALTH_DOCKER_HOST"]} if os.environ.get("FINWEALTH_DOCKER_HOST") else None
LEVEL_TEXT = {"danger": "GẤP", "warn": "CHÚ Ý", "info": "LƯU Ý", "ok": "KHỚP"}


# ===== Đọc PDF =====
def pdf_text(path, password):
    command = ["pdftotext", "-layout"] + (["-upw", password] if password else []) + [path, "-"]
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode != 0:
        sys.exit(f"Không mở được {os.path.basename(path)}: {result.stderr.strip() or 'pdftotext lỗi'} (sai mật khẩu? đặt CARD_PDF_PASSWORD)")
    return result.stdout


def number(text):
    return float(text.replace(",", ""))


def iso(value):
    return dt.datetime.strptime(value, "%d/%m/%Y").date().isoformat()


def find(pattern, text, convert=None):
    match = re.search(pattern, text)
    if not match:
        return None
    return convert(match.group(1)) if convert else match.group(1)


MONEY = r"(-?[\d,]+\.\d+)"
DATE = r"(\d{2}/\d{2}/\d{4})"
SKIP_CONTINUATION = ("Vietnam International Bank", "Phát sinh", "Dư nợ", "Thanh toán tối thiểu", "Số thẻ /", "(Card number", "Chương trình điểm", "Tổng điểm")


def parse_vib_monthly(text):
    """Sao kê giao dịch thẻ tín dụng VIB (Credit Card Monthly Statement)."""
    out = {
        "kind": "monthly", "bank": "VIB",
        "cardMask": find(r"Số thẻ chính \(Primary Card Number\)\s+([\d\*]+)", text),
        "accountNo": find(r"Số tài khoản thẻ \(Card Account Number\)\s+([A-Z]\d+)", text),
        "statementDate": find(r"Ngày sao kê \(Statement Date\)\s+" + DATE, text, iso),
        "dueDate": find(r"Ngày đến hạn thanh toán \(Payment Due Date\)\s+" + DATE, text, iso),
        "prevBalance": find(r"Dư nợ kỳ trước \(VND\) \(Previous Balance\)\s+" + MONEY, text, number),
        "totalDebit": find(r"Phát sinh nợ trong kỳ \(VND\) \(Total Debit Transaction\)\s+" + MONEY, text, number),
        "totalCredit": find(r"Phát sinh có trong kỳ \(VND\) \(Total Credit Transaction\)\s+" + MONEY, text, number),
        "minPayment": find(r"Thanh toán tối thiểu \(VND\) \(Minimum Payment Due\)\s+" + MONEY, text, number),
        "limit": find(r"Hạn mức tín dụng \(Credit Limit\)\s+" + MONEY, text, number),
        "extraLimit": find(r"Hạn mức tín dụng dự phòng \(Extra Limit\)\s+" + MONEY, text, number),
        "interestMonthly": find(r"(\d+(?:\.\d+)?)%/tháng", text, float),
        "paymentMethod": (find(r"Phương thức thanh toán \(Payment Method\)\s+(.+?)\s{2,}", text) or "").strip() or None,
        "autoDebitAccount": find(r"Số TK trích nợ \(Auto Debit Account\)\s+(\d+)", text),
    }
    out["last4"] = (out["cardMask"] or "")[-4:] or None
    end = re.search(r"Dư nợ cuối kỳ \(VND\) \(End Balance\)\s+" + MONEY + r"\s*(CR)?", text)
    if end:
        out["endBalance"] = -number(end.group(1)) if end.group(2) else number(end.group(1))
    out["points"] = {
        "carried": find(r"Tổng điểm thưởng tích lũy kỳ trước \(Point carried forward\)\s+" + MONEY, text, number),
        "earned": find(r"Tổng điểm thưởng tích lũy trong kỳ \(Point earned\)\s+" + MONEY, text, number),
        "debited": find(r"Tổng điểm thưởng đã ghi nợ trong kỳ \(Point debited\)\s+" + MONEY, text, number),
        "expired": find(r"Tổng điểm thưởng đã hết hạn trong kỳ \(Point expired\)\s+" + MONEY, text, number),
        "available": find(r"Tổng điểm thưởng còn lại cuối kỳ \(Total available Point\)\s+" + MONEY, text, number),
    }
    line_pattern = re.compile(r"^" + DATE + r"\s+" + DATE + r"\s+(.+?)\s{2,}(\d{4})-(.+?)\s{2,}" + MONEY + r"\s*$")
    transactions, last, inside = [], None, False
    for raw in text.splitlines():
        if "Chi tiết giao dịch (Transaction info)" in raw:
            inside = True
        if not inside:
            continue
        match = line_pattern.match(raw.strip())
        if match:
            date, post, description, mcc, mcc_text, amount = match.groups()
            last = {"date": iso(date), "postDate": iso(post), "description": description.strip(), "mcc": mcc, "mccText": mcc_text.strip(), "amount": number(amount)}
            transactions.append(last)
            continue
        stripped = raw.strip()
        # Diễn giải dài bị ngắt xuống các dòng thụt vào ngay sau dòng giao dịch; gặp dòng trống hoặc dòng khác thì kết thúc.
        if last is not None and stripped and len(raw) - len(raw.lstrip()) >= 20 and not stripped.startswith(SKIP_CONTINUATION) and not re.match(DATE, stripped):
            last["description"] += " " + stripped
        else:
            last = None
    out["transactions"] = transactions
    out["warnings"] = []
    debit = round(sum(item["amount"] for item in transactions if item["amount"] > 0), 2)
    credit = round(-sum(item["amount"] for item in transactions if item["amount"] < 0), 2)
    if out["totalDebit"] is not None and abs(debit - out["totalDebit"]) > 1:
        out["warnings"].append(f"Tổng các dòng ghi nợ đọc được {debit:,.0f} khác 'Phát sinh nợ trong kỳ' {out['totalDebit']:,.0f}: có thể thiếu dòng khi đọc PDF.")
    if out["totalCredit"] is not None and abs(credit - out["totalCredit"]) > 1:
        out["warnings"].append(f"Tổng các dòng ghi có đọc được {credit:,.0f} khác 'Phát sinh có trong kỳ' {out['totalCredit']:,.0f}.")
    if None not in (out["prevBalance"], out["totalDebit"], out["totalCredit"], out.get("endBalance")):
        if abs(out["prevBalance"] + out["totalDebit"] - out["totalCredit"] - out["endBalance"]) > 1:
            out["warnings"].append("Dư nợ kỳ trước + phát sinh nợ − phát sinh có không bằng dư nợ cuối kỳ: sao kê hoặc số đọc được không cân.")
    p = out["points"]
    if None not in (p["carried"], p["earned"], p["debited"], p["expired"], p["available"]) and abs(p["carried"] + p["earned"] - p["debited"] - p["expired"] - p["available"]) > 1:
        out["warnings"].append("Điểm kỳ trước + tích − đổi − hết hạn không bằng điểm còn lại: kiểm tra lại phần điểm.")
    for key in ("statementDate", "dueDate", "endBalance", "limit"):
        if out.get(key) is None:
            out["warnings"].append(f"Không đọc được {key} từ sao kê.")
    return out


def parse_vib_rewards(text):
    """Sao kê điểm thưởng thẻ tín dụng VIB (Reward Monthly Statement)."""
    out = {
        "kind": "rewards", "bank": "VIB",
        "cardMask": find(r"Số thẻ chính \(Primary Card Number\)\s+([\d\*]+)", text),
        "accountNo": find(r"Số tài khoản thẻ \(Card Account Number\)\s+([A-Z]\d+)", text),
        "statementDate": find(r"Ngày sao kê\s+\(Statement Date\)\s+" + DATE, text, iso),
        "carried": find(r"\(Point carried forward\)\s+" + MONEY, text, number),
        "earned": find(r"\(Point earned\)\s+" + MONEY, text, number),
        "debited": find(r"\(Point debited\)\s+" + MONEY, text, number),
        "expired": find(r"\(Point expired\)\s+" + MONEY, text, number),
        "available": find(r"\(Total available Point\)\s+" + MONEY, text, number),
        "expiring30": find(r"\(Point will expire within next 30 days\)\s+" + MONEY, text, number),
    }
    line_pattern = re.compile(r"^" + DATE + r"\s+" + DATE + r"\s+(.+?)\s{2,}" + MONEY + r"\s+" + MONEY + r"\s*$")
    lines, unparsed = [], []
    for raw in text.splitlines():
        match = line_pattern.match(raw.strip())
        if match:
            date, post, description, amount, points = match.groups()
            lines.append({"date": iso(date), "postDate": iso(post), "description": description.strip(), "amount": number(amount), "points": number(points)})
        elif re.match(DATE + r"\s+" + DATE, raw.strip()):
            unparsed.append(raw.strip())
    out["lines"], out["unparsed"], out["warnings"] = lines, unparsed, []
    if unparsed:
        out["warnings"].append(f"{len(unparsed)} dòng điểm không đọc được, xem 'unparsed'.")
    if out["earned"] is not None and lines and abs(sum(item["points"] for item in lines) - out["earned"]) > 1:
        out["warnings"].append(f"Tổng điểm các dòng {sum(item['points'] for item in lines):,.0f} khác điểm cộng trong kỳ {out['earned']:,.0f}.")
    if None not in (out["carried"], out["earned"], out["debited"], out["expired"], out["available"]) and abs(out["carried"] + out["earned"] - out["debited"] - out["expired"] - out["available"]) > 1:
        out["warnings"].append("Điểm kỳ trước + cộng − đổi − hết hạn không bằng điểm còn lại.")
    return out


def parse_pdf(path, password):
    text = pdf_text(path, password)
    if "Credit Card Monthly Statement" in text:
        return parse_vib_monthly(text)
    if "Reward Monthly Statement" in text:
        return parse_vib_rewards(text)
    sys.exit(f"Chưa có bộ đọc cho định dạng của {os.path.basename(path)}. Thêm hàm parse_* trong scripts/card_statements.py (xem SKILL.md).")


# ===== Chạy trong container =====
NODE_RUNNER = r"""
const fs=require('fs'),cardLib=require('/app/card.js');
const config=JSON.parse(fs.readFileSync('/app/health-config.json','utf8'));
const profiles=JSON.parse(fs.readFileSync(process.env.FIREFLY_PROFILES_FILE||'/data/profiles.json','utf8')).profiles;
const base=(process.env.FIREFLY_URL||'http://app:8080').replace(/\/$/,'');
const request=JSON.parse(process.env.PAYLOAD),today=request.today;
const call=async(profile,path,options={})=>{
  const response=await fetch(`${base}/api/v1${path}`,{...options,headers:{Accept:'application/vnd.api+json','Content-Type':'application/json',Authorization:`Bearer ${String(profile.token).replace(/^Bearer\s+/i,'')}`}});
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(`Firefly ${response.status}: ${body.message||JSON.stringify(body.errors||{}).slice(0,200)}`);
  return body;
};
const pages=async(profile,path)=>{const out=[];for(let page=1;;page++){const body=await call(profile,`${path}${path.includes('?')?'&':'?'}limit=200&page=${page}`);out.push(...body.data);if(page>=(body.meta?.pagination?.total_pages||1))break}return out};
const toAccount=item=>{const a=item.attributes;return {id:item.id,name:a.name,balance:Number(a.current_balance||0),active:a.active!==false,typeLabel:a.account_role||a.type,notes:a.notes||'',card:cardLib.parseCardMeta(a.notes),attributes:a}};
const toTxns=groups=>groups.flatMap(group=>(group.attributes.transactions||[]).map(t=>({id:group.id,type:t.type,date:t.date,amount:Number(t.amount),description:t.description,category:t.category_name,subcategory:null,sourceId:t.source_id,destinationId:t.destination_id,notes:t.notes||''})));
const diff=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/864e5);
const round=(value,digits)=>Math.round(value*10**digits)/10**digits;

async function listCards(){
  const found=[];
  for(const profile of profiles.filter(item=>!request.profile||item.id===request.profile)){
    const assets=(await pages(profile,'/accounts?type=asset')).map(toAccount);
    for(const account of assets.filter(item=>item.typeLabel==='ccAsset'))found.push({profile,account,assets});
  }
  return found;
}
async function locate(statement){
  const all=await listCards();
  let pick=request.card?all.filter(item=>String(item.account.id)===String(request.card)):all.filter(item=>item.account.card?.ref?.accountNo&&item.account.card.ref.accountNo===statement?.accountNo);
  if(!pick.length&&!request.card)pick=all.filter(item=>item.account.active);
  if(pick.length!==1)throw new Error(pick.length?`Có ${pick.length} thẻ phù hợp, hãy chỉ rõ --card ID: ${pick.map(item=>`${item.account.id} ${item.account.name} (hồ sơ ${item.profile.id})`).join('; ')}`:'Không tìm thấy thẻ tín dụng. Dùng lệnh cards để xem, rồi --profile/--card.');
  return pick[0];
}
// Điều khoản ghi trên chính sao kê: ngày chốt, hạn trả (số ngày sau chốt), hạn mức, lãi suất, tỷ lệ thanh toán tối thiểu.
const termsOf=(statement,floor=0)=>({statementDay:Number(statement.statementDate.slice(8,10)),dueOffset:diff(statement.statementDate,statement.dueDate),limit:statement.limit??undefined,apr:statement.interestMonthly?round(statement.interestMonthly*12,2):undefined,minPayPct:statement.endBalance>0&&statement.minPayment>0&&!(floor>0&&statement.minPayment<=floor+1)?round(statement.minPayment/statement.endBalance*100,1):undefined});
const toInput=meta=>({bank:meta.bank,limit:meta.limit,statementDay:meta.statementDay,dueDay:meta.dueDay,dueOffset:meta.dueOffset,minPayPct:meta.minPayPct,minPayFloor:meta.minPayFloor,limitGroup:meta.limitGroup,apr:meta.apr,payFromId:meta.payFromId,lateFeePct:meta.lateFee?.pct,lateFeeMin:meta.lateFee?.min,lateFeeMax:meta.lateFee?.max,annualFee:meta.annualFee,reward:meta.reward});
const defined=object=>Object.fromEntries(Object.entries(object).filter(([,value])=>value!==undefined&&value!==null));

async function run(){
  if(request.command==='cards'){
    return (await listCards()).map(({profile,account})=>({profile:profile.id,id:account.id,name:account.name,balance:account.balance,active:account.active,configured:Boolean(account.card),accountNo:account.card?.ref?.accountNo||null,statementDay:account.card?.statementDay||null}));
  }
  if(request.command==='fix'){
    // Sửa số tiền/ngày/diễn giải của MỘT giao dịch đang gắn với thẻ (chỉ chạy sau khi người dùng xác nhận). In giá trị cũ để hoàn tác.
    const {profile,account}=await locate(null);
    if(!/^\d+$/.test(String(request.txn)))throw new Error('Mã giao dịch không hợp lệ.');
    const group=(await call(profile,`/transactions/${request.txn}`)).data,journal=group.attributes.transactions[0];
    if(String(journal.source_id)!==String(account.id)&&String(journal.destination_id)!==String(account.id))throw new Error(`Giao dịch ${request.txn} không thuộc thẻ ${account.name}.`);
    const before={amount:Number(journal.amount),date:journal.date.slice(0,10),description:journal.description};
    const change={transaction_journal_id:journal.transaction_journal_id};
    if(request.amount!=null)change.amount=String(Math.round(request.amount));
    if(request.date)change.date=request.date;
    if(request.description)change.description=request.description;
    const after={amount:change.amount!==undefined?Number(change.amount):before.amount,date:change.date||before.date,description:change.description||before.description};
    if(!request.dryRun)await call(profile,`/transactions/${request.txn}`,{method:'PUT',body:JSON.stringify({apply_rules:false,fire_webhooks:false,transactions:[change]})});
    return {txn:request.txn,card:account.name,before,after,applied:!request.dryRun};
  }
  const statement=request.statement;
  const preset=request.preset?config.cardPresets.find(item=>item.key===request.preset):null;
  if(request.preset&&!preset)throw new Error(`Không có mẫu thẻ ${request.preset}. Mẫu có sẵn: ${(config.cardPresets||[]).map(item=>item.key).join(', ')||'(không)'}`);
  let located;
  if(request.createCard){
    // Thẻ mới: dựng bản xem trước; chỉ tạo tài khoản thật khi không --dry-run (bên dưới).
    if(request.command!=='apply')throw new Error('--create-card chỉ dùng với apply.');
    const profile=profiles.find(item=>item.id===(request.profile||'primary'));
    if(!profile)throw new Error('Không tìm thấy hồ sơ.');
    const assets=(await pages(profile,'/accounts?type=asset')).map(toAccount);
    if(assets.some(item=>item.name.trim().toLowerCase()===request.createCard.trim().toLowerCase()))throw new Error(`Đã có tài khoản tên "${request.createCard}".`);
    located={profile,assets,account:{id:'(mới)',name:request.createCard,balance:0,active:true,typeLabel:'ccAsset',notes:'',card:null,attributes:{}}};
  }else located=await locate(statement);
  const {profile,assets}=located;let {account}=located;
  const isNew=account.id==='(mới)';
  const txns=isNew?[]:toTxns(await pages(profile,`/accounts/${account.id}/transactions?start=2000-01-01&end=${today}`));
  let existing=account.card;
  const found=termsOf(statement,existing?.minPayFloor||preset?.meta.minPayFloor||0);
  // Hạn trả theo số ngày đã biết (ví dụ 25) giữ nguyên nếu cho đúng ngày trên sao kê, kể cả khi ngân hàng dời hạn từ Chủ nhật sang thứ Hai.
  const knownOffset=preset?.meta.dueOffset||existing?.dueOffset;
  if(knownOffset&&cardLib.dueDate({dueOffset:knownOffset},statement.statementDate)===statement.dueDate)found.dueOffset=knownOffset;
  const payFrom=request.payFrom?assets.find(item=>item.active&&item.typeLabel!=='ccAsset'&&(String(item.id)===String(request.payFrom)||item.name.trim().toLowerCase()===String(request.payFrom).trim().toLowerCase())):null;
  if(request.payFrom&&!payFrom)throw new Error(`Không tìm thấy tài khoản trả thẻ "${request.payFrom}".`);
  // Cấu hình đề xuất: thẻ đã có thì chỉ cập nhật phần điều khoản ghi trên sao kê; thẻ mới thì lấy mẫu + điều khoản trên sao kê.
  let proposed,changes=[];
  if(existing){
    proposed=cardLib.cardMetaInput({...toInput(existing),...defined(found),dueDay:'',...(request.limitGroup?{limitGroup:request.limitGroup}:{}),...(request.resetReward&&preset?.meta.reward?{reward:preset.meta.reward}:{}),...(payFrom?{payFromId:String(payFrom.id)}:{})},existing);
    if(request.resetReward&&!preset)throw new Error('--reset-reward cần --preset.');
    for(const key of ['statementDay','dueOffset','limit','apr','minPayPct'])if(found[key]!==undefined&&(existing[key]??null)!==found[key])changes.push({field:key,from:existing[key]??null,to:found[key]});
    if(existing.dueDay&&!existing.dueOffset)changes.push({field:'dueDay',from:existing.dueDay,to:`${found.dueOffset} ngày sau ngày chốt`});
    if(request.limitGroup&&existing.limitGroup!==request.limitGroup)changes.push({field:'limitGroup',from:existing.limitGroup??null,to:request.limitGroup});
  }else{
    const pm=preset?.meta||{},hint=isNew?null:cardLib.buildCard(account,txns,today,config).feeHint,fee=pm.annualFee?{...pm.annualFee}:null;
    if(fee&&hint){fee.month=Number(hint.date.slice(5,7));fee.day=Number(hint.date.slice(8,10))}
    proposed=cardLib.cardMetaInput({bank:pm.bank||statement.bank,...defined(found),minPayFloor:pm.minPayFloor,limitGroup:request.limitGroup,payFromId:payFrom?String(payFrom.id):undefined,lateFeePct:pm.lateFee?.pct,lateFeeMin:pm.lateFee?.min,lateFeeMax:pm.lateFee?.max,annualFee:fee&&fee.month?fee:undefined,reward:pm.reward},null);
    changes=Object.entries({...found,minPayFloor:pm.minPayFloor,limitGroup:request.limitGroup}).filter(([,value])=>value!==undefined).map(([field,value])=>({field,from:null,to:value}));
  }
  const withRef=meta=>({...meta,ref:{accountNo:statement.accountNo,last4:statement.last4}});
  const auditMeta=request.configure||!existing?proposed:existing;
  const audit=cardLib.auditStatement(statement,{...account,card:auditMeta},txns,config);
  const result={card:{profile:profile.id,id:account.id,name:account.name,configured:Boolean(existing),balance:account.balance},terms:found,changes,presetUsed:preset?.key||null,payFrom:payFrom?{id:payFrom.id,name:payFrom.name,balance:payFrom.balance}:null,audit};
  if(request.command==='audit')return result;
  if(request.command==='align'){
    // Đưa các khoản ĐÃ GHÉP về đúng số tiền trên sao kê và ngày thanh toán về ngày ngân hàng ghi nhận. Không thêm/xóa giao dịch, không đổi ngày chi tiêu.
    const skip=new Set((request.skip||[]).map(String)),changes=[];
    for(const line of [...audit.spend,...audit.fees])if(line.status==='amountDiff'&&!skip.has(String(line.ledger.id)))changes.push({txn:line.ledger.id,description:line.ledger.description,reason:line.description,before:{amount:line.ledger.amount,date:line.ledger.date},after:{amount:line.amount}});
    for(const line of audit.payments)if(line.ledger&&line.driftDays&&!skip.has(String(line.ledger.id)))changes.push({txn:line.ledger.id,description:line.ledger.description,reason:`thanh toán ${line.description.slice(0,30)}`,before:{amount:line.ledger.amount,date:line.ledger.date},after:{date:line.postDate||line.date}});
    if(!request.dryRun)for(const change of changes){
      const journal=(await call(profile,`/transactions/${change.txn}`)).data.attributes.transactions[0];
      if(String(journal.source_id)!==String(account.id)&&String(journal.destination_id)!==String(account.id))throw new Error(`Giao dịch ${change.txn} không thuộc thẻ.`);
      const edit={transaction_journal_id:journal.transaction_journal_id};
      if(change.after.amount!==undefined)edit.amount=String(Math.round(change.after.amount));
      if(change.after.date)edit.date=change.after.date;
      await call(profile,`/transactions/${change.txn}`,{method:'PUT',body:JSON.stringify({apply_rules:false,fire_webhooks:false,transactions:[edit]})});
    }
    return {...result,changes,applied:!request.dryRun};
  }
  if(request.command!=='apply')throw new Error('Lệnh không hợp lệ: '+request.command);
  // apply
  if(!existing&&!request.configure&&!request.createCard)throw new Error('Thẻ chưa được thiết lập: chạy lại với --configure (kèm --preset nếu có mẫu) để điền từ sao kê.');
  let meta=withRef(request.configure||request.limitGroup||!existing?proposed:existing);
  meta=cardLib.setStatement(meta,{close:statement.statementDate,amount:statement.endBalance,minDue:statement.minPayment},today);
  const anchors=[];
  if(statement.points?.available!=null)anchors.push({date:statement.statementDate,value:statement.points.available});
  if(request.rewards?.available!=null)anchors.push({date:request.rewards.statementDate,value:request.rewards.available,expiring:request.rewards.expiring30});
  anchors.sort((a,b)=>a.date.localeCompare(b.date));
  for(const anchor of anchors)meta=cardLib.setPoints(meta,anchor,today);
  const feesToAdd=request.addFees&&!request.importLines?audit.fees.filter(line=>line.status==='missing'):[];
  // Nhập các dòng chi tiêu và phí của sao kê vào sổ (chỉ cho thẻ chưa có giao dịch); thanh toán không nhập, gắn bằng --payment-txn.
  const stripVerb=text=>text.replace(/^mua hàng\s*\/\s*/i,'').trim(),isFeeLine=line=>/^(phí|lãi|phạt)(\s|$)/i.test(stripVerb(line.description));
  const stamp=`sao kê ${statement.statementDate.slice(5,7)}/${statement.statementDate.slice(0,4)}`;
  const lineBodies=request.importLines?statement.transactions.filter(line=>line.amount>0).map(line=>{
    const fee=isFeeLine(line),kind=/thường niên/i.test(line.description)?'annualFee':/phạt|chậm|lãi/i.test(line.description)?'penalty':'otherFee';
    return {fee,line,body:{type:'withdrawal',date:line.date,amount:String(line.amount),description:`${stripVerb(line.description)} (${stamp})`.slice(0,255),category_name:fee?config.cardFeeCategory:(request.category||undefined),destination_name:'chi tiêu khác',notes:fee?cardLib.withMarker('',cardLib.ENTRY_TAG,{kind}):''}};
  }):[];
  if(request.importLines&&txns.length)throw new Error('Thẻ đã có giao dịch trong sổ: --import-lines chỉ dùng cho thẻ mới.');
  let repoint=null;
  if(request.paymentTxn){
    const group=(await call(profile,`/transactions/${request.paymentTxn}`)).data,journal=group.attributes.transactions[0],holder=assets.find(item=>String(item.id)===String(journal.destination_id));
    if(journal.type!=='transfer'||!holder||holder.typeLabel!=='ccAsset')throw new Error('--payment-txn phải là một khoản chuyển khoản đang trả vào một thẻ tín dụng.');
    repoint={txn:request.paymentTxn,amount:Number(journal.amount),date:journal.date.slice(0,10),description:journal.description,from:holder.name,journal:journal.transaction_journal_id};
  }
  const plan={statement:{close:statement.statementDate,amount:statement.endBalance,minDue:statement.minPayment},points:anchors,fees:feesToAdd.map(line=>({description:line.description,postDate:line.date||line.postDate,amount:line.amount})),configure:Boolean(request.configure),meta:request.configure||isNew?meta:undefined,create:isNew?{name:request.createCard,profile:profile.id}:null,lines:lineBodies.map(item=>({description:item.body.description,date:item.body.date,amount:Number(item.body.amount),category:item.body.category_name||null})),repoint:repoint?{txn:repoint.txn,amount:repoint.amount,date:repoint.date,description:repoint.description,from:repoint.from,to:account.name}:null};
  if(request.dryRun)return {...result,plan,applied:false};
  if(isNew){
    const created=await call(profile,'/accounts',{method:'POST',body:JSON.stringify({name:request.createCard,type:'asset',account_role:'ccAsset',credit_card_type:'monthlyFull',monthly_payment_date:statement.dueDate,currency_code:'VND',active:true,include_net_worth:true,notes:cardLib.withMarker('',cardLib.CARD_TAG,meta)})});
    account=toAccount((await call(profile,`/accounts/${created.data.id}`)).data);
  }
  const attributes=account.attributes;
  await call(profile,`/accounts/${account.id}`,{method:'PUT',body:JSON.stringify({name:attributes.name,type:attributes.type,active:attributes.active!==false,account_role:'ccAsset',credit_card_type:attributes.credit_card_type||'monthlyFull',monthly_payment_date:statement.dueDate,currency_code:attributes.currency_code||'VND',include_net_worth:attributes.include_net_worth!==false,notes:cardLib.withMarker(account.notes,cardLib.CARD_TAG,meta)})});
  const posted=[];
  for(const line of feesToAdd){
    const kind=/thường niên/i.test(line.description)?'annualFee':/phạt|chậm|lãi/i.test(line.description)?'penalty':'otherFee';
    const body={error_if_duplicate_hash:false,apply_rules:false,fire_webhooks:false,transactions:[{type:'withdrawal',date:line.date||line.postDate,amount:String(line.amount),description:`${line.description} (sao kê ${statement.statementDate.slice(5,7)}/${statement.statementDate.slice(0,4)})`.slice(0,255),category_name:config.cardFeeCategory,source_id:String(account.id),destination_name:'chi tiêu khác',notes:cardLib.withMarker('',cardLib.ENTRY_TAG,{kind}),tags:['finwealth-source:ai']}]};
    posted.push((await call(profile,'/transactions',{method:'POST',body:JSON.stringify(body)})).data?.id);
  }
  const imported=[];
  for(const item of lineBodies)imported.push((await call(profile,'/transactions',{method:'POST',body:JSON.stringify({error_if_duplicate_hash:false,apply_rules:false,fire_webhooks:false,transactions:[{...item.body,source_id:String(account.id),tags:[...(item.body.tags||[]),'finwealth-source:ai']}]})})).data?.id);
  if(repoint)await call(profile,`/transactions/${repoint.txn}`,{method:'PUT',body:JSON.stringify({apply_rules:false,fire_webhooks:false,transactions:[{transaction_journal_id:repoint.journal,destination_id:String(account.id)}]})});
  // Đọc lại sổ sau khi ghi để báo kết quả đối chiếu mới.
  const after=toTxns(await pages(profile,`/accounts/${account.id}/transactions?start=2000-01-01&end=${today}`));
  const fresh=toAccount((await call(profile,`/accounts/${account.id}`)).data);
  return {...result,plan,applied:true,postedFees:posted,imported,audit:cardLib.auditStatement(statement,fresh,after,config),card:{...result.card,id:account.id,name:account.name,configured:true,balance:fresh.balance}};
}
run().then(out=>console.log(JSON.stringify(out)),error=>{console.error('ERROR: '+error.message);process.exit(1)});
"""


def run_node(command, **payload):
    request = json.dumps({"command": command, "today": dt.date.today().isoformat(), **payload}, ensure_ascii=False)
    result = subprocess.run(["docker", "exec", "-i", "-e", f"PAYLOAD={request}", CONTAINER, "node", "-"], input=NODE_RUNNER, capture_output=True, text=True, env=DOCKER_ENV)
    if result.returncode != 0:
        message = (result.stderr or result.stdout).strip().splitlines()
        raise SystemExit(message[-1] if message else "docker exec thất bại (container wallet_ui có đang chạy không?)")
    lines = [line for line in result.stdout.splitlines() if line.startswith(("{", "["))]
    if not lines:
        raise SystemExit("Không đọc được kết quả từ container: " + result.stdout[-300:])
    return json.loads(lines[-1])


# ===== In kết quả =====
def vnd(value):
    return f"{round(value):,}".replace(",", ".") + " đ"


def vn(day):
    return dt.date.fromisoformat(day).strftime("%d/%m/%Y") if day else "—"


def print_audit(result, statement):
    card, audit = result["card"], result["audit"]
    print(f"Thẻ: {card['name']} (id {card['id']}, hồ sơ {card['profile']}) · {'đã thiết lập' if card['configured'] else 'CHƯA thiết lập'}")
    print(f"Sao kê {vn(audit['close'])}: kỳ {vn(audit['periodStart'])} – {vn(audit['close'])}, hạn trả {vn(statement['dueDate'])}, dư nợ cuối kỳ {vnd(statement['endBalance'])}, tối thiểu {vnd(statement['minPayment'])}")
    if result["changes"]:
        print("\nĐiều khoản trên sao kê" + (" khác cấu hình hiện có:" if card["configured"] else " (sẽ điền khi --configure):"))
        for item in result["changes"]:
            print(f"   {item['field']}: {item['from']} → {item['to']}")
    totals = audit["totals"]
    print(f"\nDư nợ cuối ngày chốt: sao kê {vnd(totals['statementEnd'])} · sổ {vnd(totals['ledgerDebt'])} · chênh {vnd(totals['diff'])}")
    print(f"   Dòng sao kê thiếu trong sổ {vnd(totals['missing'])} · khoản chỉ có trong sổ {vnd(totals['extra'])} · lệch số tiền các dòng đã ghép {vnd(totals['amountDiff'])}")
    mark = {"ok": "✓", "amountDiff": "≠", "missing": "✗"}
    print("\nChi tiêu (✓ khớp, ≠ lệch số tiền, ✗ thiếu trong sổ):")
    for line in audit["spend"] + audit["fees"]:
        ledger = f" ← sổ {vn(line['ledger']['date'])} {vnd(line['ledger']['amount'])} \"{line['ledger']['description']}\"" if line["ledger"] else ""
        print(f"   {mark[line['status']]} {vn(line['postDate'] or line['date'])} {vnd(line['amount']):>14}  {line['description'][:44]}{ledger}")
    for line in audit["payments"]:
        ledger = f" ← sổ {vn(line['ledger']['date'])}" if line["ledger"] else ""
        print(f"   {mark[line['status']]} Thanh toán {vn(line['postDate'] or line['date'])} {vnd(line['amount'])}{ledger}")
    for row in audit["extras"]:
        kind = "chuyển ra khỏi thẻ" if row.get("type") == "transfer" else "chi"
        note = "  (có thể thuộc kỳ trước)" if row.get("maybePrevious") else ""
        print(f"   ? Chỉ có trong sổ ({kind}): {vn(row['date'])} {vnd(row['amount'])} \"{row['description']}\" [{row['category'] or 'không hạng mục'}]{note}")
    points = audit["points"]
    if points["reported"] is not None:
        print(f"\nĐiểm tích kỳ này: sao kê {points['reported']:,.0f} · quy tắc của thẻ {points['expected']:,} · lệch {points['diff']:,}")
        for item in points["perLine"]:
            print(f"   {item['expected']:>8,} điểm  {vnd(item['amount']):>14}  MCC {item['mcc'] or '—'}  {item['description'][:40]}")
        for item in points["pointLines"]:
            if item["expected"] is not None:
                print(f"   (sao kê điểm) {item['description'][:36]}: ngân hàng {item['points']:,.0f}, quy tắc {item['expected']:,}")
    print("\nKết luận:")
    for item in audit["findings"]:
        print(f"   [{LEVEL_TEXT[item['level']]}] {item['text']}")


def load_statement(args):
    statement = json.load(open(args.statement, encoding="utf8"))
    if statement.get("kind") != "monthly":
        sys.exit("--statement phải là sao kê giao dịch (kind=monthly).")
    rewards = json.load(open(args.points, encoding="utf8")) if args.points else None
    if rewards:
        statement["pointLines"] = [{"description": item["description"], "amount": item["amount"], "points": item["points"]} for item in rewards["lines"]]
    for source in (statement, rewards or {}):
        for warning in source.get("warnings", []):
            print(f"CẢNH BÁO khi đọc: {warning}", file=sys.stderr)
    if statement.get("warnings") and not args.force:
        sys.exit("Sao kê đọc ra không cân; dừng lại. Kiểm tra PDF (hoặc dùng --force nếu đã xác nhận số đọc đúng).")
    return statement, rewards


def common_payload(args, statement, rewards):
    return dict(statement=statement, rewards={"statementDate": rewards["statementDate"], "available": rewards["available"], "expiring30": rewards.get("expiring30")} if rewards else None,
                profile=args.profile, card=args.card, preset=args.preset, payFrom=args.pay_from)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    p_parse = sub.add_parser("parse", help="đọc PDF sao kê ra JSON")
    p_parse.add_argument("file")
    p_parse.add_argument("--out", help="ghi JSON ra file thay vì in")
    sub.add_parser("cards", help="liệt kê thẻ tín dụng").add_argument("--profile")
    p_fix = sub.add_parser("fix", help="sửa số tiền/ngày/diễn giải một giao dịch của thẻ (sau khi người dùng xác nhận)")
    p_fix.add_argument("--txn", required=True, help="mã giao dịch Firefly")
    p_fix.add_argument("--amount", type=float)
    p_fix.add_argument("--date", help="YYYY-MM-DD")
    p_fix.add_argument("--description")
    p_fix.add_argument("--profile", default="primary")
    p_fix.add_argument("--card")
    p_fix.add_argument("--dry-run", action="store_true")
    for name, text in (("audit", "đối chiếu sao kê với sổ (chỉ đọc)"), ("apply", "lưu sao kê và số điểm vào thẻ"), ("align", "sửa số tiền các khoản đã ghép và ngày thanh toán cho đúng sao kê")):
        p = sub.add_parser(name, help=text)
        p.add_argument("--statement", required=True, help="JSON từ lệnh parse của sao kê giao dịch")
        p.add_argument("--points", help="JSON từ lệnh parse của sao kê điểm thưởng (không bắt buộc)")
        p.add_argument("--profile", default="primary", help="id hồ sơ chứa thẻ (mặc định primary = Tài khoản cá nhân)")
        p.add_argument("--card", help="id tài khoản thẻ trong Firefly (bỏ trống nếu đã nhận ra theo số tài khoản thẻ)")
        p.add_argument("--preset", help="mẫu thẻ trong health-config.json (cardPresets), dùng khi thẻ chưa thiết lập")
        p.add_argument("--pay-from", help="tài khoản thường trả thẻ (tên hoặc id)")
        p.add_argument("--force", action="store_true", help="bỏ qua cảnh báo đọc PDF không cân")
        p.add_argument("--configure", action="store_true", help="điền/cập nhật ngày chốt, hạn trả, hạn mức, lãi suất, % tối thiểu từ sao kê (audit: xem trước kết quả)")
        p.add_argument("--limit-group", help="tên nhóm các thẻ dùng chung hạn mức")
        p.add_argument("--reset-reward", action="store_true", help="thay quy tắc điểm của thẻ bằng quy tắc của --preset (ghi đè chỉnh sửa tay)")
        if name == "align":
            p.add_argument("--skip", help="mã giao dịch bỏ qua, cách nhau bằng dấu phẩy")
            p.add_argument("--dry-run", action="store_true", help="chỉ in danh sách sửa, không ghi")
        if name == "apply":
            p.add_argument("--create-card", metavar="TÊN", help="tạo thẻ tín dụng mới (tài khoản ccAsset) từ sao kê + --preset")
            p.add_argument("--import-lines", action="store_true", help="nhập các dòng chi tiêu/phí của sao kê vào sổ (chỉ cho thẻ mới chưa có giao dịch)")
            p.add_argument("--category", help="hạng mục cho các dòng chi tiêu khi --import-lines")
            p.add_argument("--payment-txn", help="mã khoản chuyển khoản trả thẻ đang ghi nhầm vào thẻ khác, chuyển về thẻ này")
            p.add_argument("--add-fees", action="store_true", help="ghi các khoản phí trên sao kê mà sổ còn thiếu")
            p.add_argument("--dry-run", action="store_true", help="chỉ in kế hoạch, không ghi")
    args = parser.parse_args()

    if args.command == "parse":
        data = parse_pdf(args.file, os.environ.get("CARD_PDF_PASSWORD"))
        text = json.dumps(data, ensure_ascii=False, indent=2)
        if args.out:
            open(args.out, "w", encoding="utf8").write(text)
            print(f"Đã ghi {args.out}: {data['kind']} {data.get('statementDate')}, {len(data.get('transactions', data.get('lines', [])))} dòng, {len(data['warnings'])} cảnh báo")
            for warning in data["warnings"]:
                print("  CẢNH BÁO:", warning)
        else:
            print(text)
        return
    if args.command == "cards":
        for item in run_node("cards", profile=args.profile):
            print(f"{item['profile']:<12} id {item['id']:<5} {item['name']:<24} {vnd(item['balance']):>16}  {'đã thiết lập, chốt ngày ' + str(item['statementDay']) if item['configured'] else 'chưa thiết lập'}{'' if item['active'] else ' (đã tắt)'}")
        return

    if args.command == "fix":
        result = run_node("fix", txn=args.txn, amount=args.amount, date=args.date, description=args.description, profile=args.profile, card=args.card, dryRun=args.dry_run)
        before, after = result["before"], result["after"]
        print(("ĐÃ SỬA" if result["applied"] else "XEM TRƯỚC (chưa sửa)") + f" giao dịch {result['txn']} của {result['card']}:")
        print(f"   trước: {vn(before['date'])} {vnd(before['amount'])} \"{before['description']}\"")
        print(f"   sau:   {vn(after['date'])} {vnd(after['amount'])} \"{after['description']}\"")
        return

    statement, rewards = load_statement(args)
    payload = common_payload(args, statement, rewards)
    if args.command == "align":
        skip = [item.strip() for item in (args.skip or "").split(",") if item.strip()]
        result = run_node("align", configure=args.configure, resetReward=args.reset_reward, skip=skip, dryRun=args.dry_run, **payload)
        print(("ĐÃ SỬA" if result["applied"] else "XEM TRƯỚC (chưa sửa)") + f" {len(result['changes'])} giao dịch của {result['card']['name']}:")
        for change in result["changes"]:
            before, after = change["before"], change["after"]
            parts = []
            if "amount" in after:
                parts.append(f"số tiền {vnd(before['amount'])} → {vnd(after['amount'])}")
            if "date" in after:
                parts.append(f"ngày {vn(before['date'])} → {vn(after['date'])}")
            print(f"   #{change['txn']} \"{change['description']}\": " + ", ".join(parts) + f"  [theo sao kê: {change['reason'][:40]}]")
        if result["applied"]:
            again = run_node("audit", configure=args.configure, resetReward=args.reset_reward, **payload)
            totals = again["audit"]["totals"]
            print(f"\nSau khi sửa: dư nợ cuối ngày chốt theo sổ {vnd(totals['ledgerDebt'])}, sao kê {vnd(totals['statementEnd'])}, chênh {vnd(totals['diff'])}")
        return
    if args.command == "audit":
        result = run_node("audit", configure=args.configure, resetReward=args.reset_reward, limitGroup=args.limit_group, **payload)
    else:
        result = run_node("apply", configure=args.configure, resetReward=args.reset_reward, addFees=args.add_fees, dryRun=args.dry_run, limitGroup=args.limit_group, createCard=args.create_card, importLines=args.import_lines, category=args.category, paymentTxn=args.payment_txn, **payload)
    print_audit(result, statement)
    if args.command == "apply":
        plan = result["plan"]
        print("\n" + ("KẾ HOẠCH (chưa ghi, --dry-run):" if not result["applied"] else "ĐÃ GHI:"))
        print(f"   Sao kê {vn(plan['statement']['close'])}: dư nợ {vnd(plan['statement']['amount'])}, tối thiểu {vnd(plan['statement']['minDue'])}")
        for anchor in plan["points"]:
            print(f"   Điểm tại {vn(anchor['date'])}: {anchor['value']:,.0f}" + (f" (sắp hết hạn 30 ngày: {anchor['expiring']:,.0f})" if anchor.get("expiring") else ""))
        if plan.get("create"):
            print(f"   Tạo thẻ mới \"{plan['create']['name']}\" (hồ sơ {plan['create']['profile']})")
        if plan["configure"]:
            print("   Thiết lập thẻ theo sao kê" + (f" + mẫu {result['presetUsed']}" if result["presetUsed"] else ""))
        for line in plan.get("lines", []):
            print(f"   Ghi chi {vn(line['date'])} {vnd(line['amount']):>12}  {line['description']}" + (f"  [{line['category']}]" if line["category"] else ""))
        if plan.get("repoint"):
            move = plan["repoint"]
            print(f"   Chuyển khoản trả #{move['txn']} {vnd(move['amount'])} ({vn(move['date'])}, \"{move['description']}\") từ thẻ \"{move['from']}\" sang \"{move['to']}\"")
        for fee in plan["fees"]:
            print(f"   Ghi phí {fee['description']} {vnd(fee['amount'])} ngày {vn(fee['postDate'])}")
        if result["applied"]:
            print("   Màn hình app có thể mất tới ~2 phút để hiện số mới (bộ nhớ đệm); bấm làm mới ở tab Thẻ tín dụng.")
    if any(item["level"] in ("warn", "danger") for item in result["audit"]["findings"]):
        sys.exit(2)


if __name__ == "__main__":
    main()
