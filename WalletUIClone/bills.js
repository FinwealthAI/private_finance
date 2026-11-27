// Hóa đơn định kỳ tự ghi chép: cấu hình (tài khoản, loại thu/chi, hạng mục, số tiền) nằm trong ghi chú của hóa đơn,
// mỗi lần đã ghi được đánh dấu trong ghi chú của giao dịch để không ghi trùng.
const RULE_TAG='FINWEALTH_BILL',RUN_TAG='FINWEALTH_BILL_RUN';
const MONTH_STEPS={monthly:1,quarterly:3,'half-year':6,yearly:12};
const MAX_RUNS_PER_BILL=24,SUBCATEGORY_TAG_PREFIX='finwealth-subcategory:';
const pad=value=>String(value).padStart(2,'0');
const pattern=tag=>new RegExp(`\\[${tag}\\](\\{[^\\n]*\\})`);
function readMarker(notes,tag){const match=String(notes||'').match(pattern(tag));if(!match)return null;try{return JSON.parse(match[1])}catch{return null}}

function parseBillRule(notes){
  const rule=readMarker(notes,RULE_TAG);
  if(!rule||!['expense','income','invest'].includes(rule.direction)||!/^\d+$/.test(String(rule.accountId||'')))return null;
  // Chuyển vào tài khoản đầu tư: accountId là tài khoản nguồn, targetId là tài khoản đầu tư nhận tiền; không có hạng mục.
  if(rule.direction==='invest'&&!/^\d+$/.test(String(rule.targetId||'')))return null;
  const invest=rule.direction==='invest';
  return {auto:rule.auto!==false,direction:rule.direction,accountId:String(rule.accountId),...(invest?{targetId:String(rule.targetId)}:{}),category:invest?'':String(rule.category||''),subcategory:invest?'':String(rule.subcategory||''),amount:Number(rule.amount)>0?Math.round(Number(rule.amount)):0,since:/^\d{4}-\d{2}-\d{2}$/.test(rule.since||'')?rule.since:null};
}
const plainBillNotes=notes=>String(notes||'').replace(pattern(RULE_TAG),'').replace(/\n{2,}/g,'\n').trim();
const withBillRule=(notes,rule)=>[plainBillNotes(notes),rule?`[${RULE_TAG}]${JSON.stringify(rule)}`:''].filter(Boolean).join('\n');
const runNote=(bill,due)=>`[${RUN_TAG}]${JSON.stringify({bill:String(bill),due})}`;
function parseBillRun(notes){const run=readMarker(notes,RUN_TAG);return run&&run.bill&&/^\d{4}-\d{2}-\d{2}$/.test(run.due||'')?{bill:String(run.bill),due:run.due}:null}

function addMonths(first,months){
  const [year,month,dayOfMonth]=first.split('-').map(Number),total=year*12+(month-1)+months,targetYear=Math.floor(total/12),targetMonth=total%12+1;
  const lastDay=new Date(Date.UTC(targetYear,targetMonth,0)).getUTCDate();
  return `${targetYear}-${pad(targetMonth)}-${pad(Math.min(dayOfMonth,lastDay))}`;
}
function addDays(first,days){const date=new Date(`${first}T00:00:00Z`);date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10)}
// Các ngày đến hạn trong [since, until]: kỳ thứ k cách ngày đầu k × (bỏ qua + 1) chu kỳ; ngày cuối tháng được co lại cho tháng ngắn.
function dueDates({first,freq,skip=0,since=null,until}){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(first||'')||!until)return [];
  const step=Math.max(1,Number(skip||0)+1),found=[];
  for(let index=0;index<2000;index++){
    const due=freq==='weekly'?addDays(first,7*step*index):addMonths(first,(MONTH_STEPS[freq]||1)*step*index);
    if(due>until)break;
    if(!since||due>=since)found.push(due);
  }
  return found;
}
// Kỳ đến hạn kế tiếp từ ngày `from` (kể cả ngày đó); rỗng nếu hóa đơn đã quá ngày kết thúc. Firefly chỉ trả "kỳ tới" khi nó nằm trong tháng đang xem.
function nextDue({first,freq,skip=0,from,endDate=null}){
  const horizon=addMonths(from,12*(Math.max(1,Number(skip||0)+1))+1);
  return dueDates({first,freq,skip,since:from,until:endDate&&endDate<horizon?endDate:horizon})[0]||'';
}
// Các kỳ đến hạn chưa được ghi (so với dấu trong giao dịch), theo từng hóa đơn đang theo dõi có bật tự động.
function plannedRuns({bills,transactions,today}){
  const done=new Set();
  for(const item of transactions){const run=parseBillRun(item.notes);if(run)done.add(`${run.bill}:${run.due}`)}
  const planned=[];
  for(const bill of bills){
    const rule=bill.rule;
    if(!bill.active||!rule?.auto||!rule.since)continue;
    const amount=rule.amount||Math.round((Number(bill.amountMin)+Number(bill.amountMax))/2);
    if(!(amount>0))continue;
    for(const due of dueDates({first:bill.date,freq:bill.repeatFreq,skip:bill.skip,since:rule.since,until:today}).slice(-MAX_RUNS_PER_BILL)){
      if(!done.has(`${bill.id}:${due}`))planned.push({billId:String(bill.id),name:bill.name,due,amount,rule});
    }
  }
  return planned.sort((a,b)=>a.due.localeCompare(b.due)||a.billId.localeCompare(b.billId,undefined,{numeric:true}));
}
// Firefly không đánh dấu "đã trả" cho giao dịch chuyển khoản, nên với hóa đơn đầu tư lấy các kỳ đã ghi từ dấu trong ghi chú giao dịch.
// date là ngày của giao dịch (ghi tay trước hạn thì sớm hơn kỳ), due là kỳ mà giao dịch đó trả.
function paidRuns(billId,transactions,start,end){
  const found=[];
  for(const item of transactions){const run=parseBillRun(item.notes);if(run&&run.bill===String(billId)&&run.due>=start&&run.due<=end)found.push({date:/^\d{4}-\d{2}-\d{2}/.test(String(item.date||''))?String(item.date).slice(0,10):run.due,due:run.due,transactionId:item.id||null,journalId:item.journalId||null})}
  return found.sort((a,b)=>a.date.localeCompare(b.date));
}
// Giao dịch tương ứng với một kỳ: chi thì rút từ tài khoản (gắn hóa đơn để Firefly đánh dấu đã trả), thu thì nạp vào tài khoản,
// đầu tư thì chuyển khoản sang tài khoản đầu tư (giống nút "Nạp tiền"; Firefly chỉ gắn hóa đơn cho giao dịch chi nên không có bill_id).
function runTransaction(run,expenseAccountName='chi tiêu khác',incomeAccountName='Thu nhập khác'){
  if(run.rule.direction==='invest')return {type:'transfer',date:run.due,amount:String(run.amount),description:run.name.slice(0,255),notes:runNote(run.billId,run.due),source_id:run.rule.accountId,destination_id:run.rule.targetId};
  const base={date:run.due,amount:String(run.amount),description:run.name.slice(0,255),notes:runNote(run.billId,run.due),...(run.rule.category?{category_name:run.rule.category}:{}),...(run.rule.category&&run.rule.subcategory?{tags:[`${SUBCATEGORY_TAG_PREFIX}${run.rule.subcategory}`]}:{})};
  return run.rule.direction==='income'
    ?{...base,type:'deposit',source_name:incomeAccountName,destination_id:run.rule.accountId}
    :{...base,type:'withdrawal',source_id:run.rule.accountId,destination_name:expenseAccountName,bill_id:run.billId};
}

module.exports={RULE_TAG,RUN_TAG,parseBillRule,plainBillNotes,withBillRule,parseBillRun,addDays,dueDates,nextDue,plannedRuns,runTransaction,paidRuns};
