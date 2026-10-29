// Hợp đồng bảo hiểm: lịch đóng phí và ân hạn, tổng phí/giá vốn theo từng hợp đồng (từ giao dịch Firefly đã gán), và dự báo thời gian còn bảo vệ
// của hợp đồng có tài khoản giá trị (liên kết chung, liên kết đơn vị): giá trị tài khoản bị trừ dần khoản khấu trừ hàng tháng
// (chi phí bảo hiểm rủi ro theo tuổi + phí quản lý hợp đồng) cho đến khi hết thì hợp đồng mất hiệu lực.
// Không gọi mạng và không đụng vào Firefly: nhận hợp đồng, giao dịch đã gán, sao kê giá trị rồi trả kết quả, nên dễ kiểm thử.
const {norm,num,day,addDays,dayDiff}=require('./invest');
const {addMonths}=require('./provision');

const KINDS=['life','health','other'],STATUSES=['active','lapsed','ended'],LINK_KINDS=['premium','topup','withdraw','fee','mirror'];
const PERIOD_MONTHS={year:12,half:6,quarter:3,month:1},PERIODS=[...Object.keys(PERIOD_MONTHS),'single','none'];
const DEFAULTS={reminderDays:[30,7,1],earlyPayDays:45,staleMonths:13,coverWarnYears:3,coverDangerYears:1,projectionMonths:720,costGrowth:0.08,maxAge:100};
const settings=config=>({...DEFAULTS,...(config.insurance||{})});
const fail=message=>Object.assign(new Error(message),{status:400});
const isDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))&&!Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const text=(value,max=200)=>String(value??'').trim().slice(0,max);
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const round2=value=>Math.round(value*100)/100;
const isFiniteNumber=value=>value!==''&&value!==null&&value!==undefined&&Number.isFinite(Number(value));

// Danh sách số nhập tay ("5, 5, 4.5") hoặc mảng; bảng chi phí theo tuổi nhập mỗi dòng "tuổi số-tiền-năm" hoặc mảng [tuổi, số tiền].
function numberList(value){
  const items=Array.isArray(value)?value:String(value??'').split(/[\s,;]+/).filter(Boolean);
  const list=items.map(Number);if(list.some(item=>!Number.isFinite(item)||item<0))throw fail('Danh sách lãi suất cam kết chỉ gồm số không âm, cách nhau bằng dấu phẩy.');
  return list;
}
function schedule(value){
  const rows=Array.isArray(value)?value:String(value??'').split(/\n+/).map(line=>line.trim()).filter(Boolean).map(line=>line.split(/[\s:;,]+/));
  const list=rows.map(row=>Array.isArray(row)?[Number(row[0]),Number(row[1])]:[Number(row.age),Number(row.cost)]);
  if(list.some(([age,cost])=>!Number.isInteger(age)||age<0||age>120||!Number.isFinite(cost)||cost<0))throw fail('Bảng chi phí rủi ro: mỗi dòng gồm tuổi (số nguyên) và số tiền cả năm, ví dụ “35 2543000”.');
  return list.sort((a,b)=>a[0]-b[0]);
}

// Chuẩn hóa dữ liệu hợp đồng người dùng gửi lên (camelCase); ném lỗi 400 nếu sai.
function contractInput(input){
  const kind=KINDS.includes(input.kind)?input.kind:'life',name=text(input.name,120),insured=text(input.insured,80);
  if(!name)throw fail('Tên hợp đồng không được để trống.');
  if(!insured)throw fail('Cần ghi người được bảo hiểm.');
  const profileId=text(input.profileId,80);if(!profileId)throw fail('Thiếu hồ sơ ghi sổ.');
  const date=(value,label)=>{const raw=text(value,10);if(raw&&!isDay(raw))throw fail(`${label} không hợp lệ.`);return raw||null};
  const money=(value,label)=>{if(!isFiniteNumber(value))return 0;const amount=Number(value);if(amount<0)throw fail(`${label} không được âm.`);return Math.round(amount)};
  const optional=(value,min,max,label)=>{if(!isFiniteNumber(value))return null;const amount=Number(value);if(amount<min||amount>max)throw fail(`${label} phải từ ${min} đến ${max}.`);return amount};
  const premiumPeriod=PERIODS.includes(input.premiumPeriod)?input.premiumPeriod:'year',startDate=date(input.startDate,'Ngày hiệu lực'),anchorDate=date(input.anchorDate,'Ngày đến hạn đóng phí')||startDate;
  if(PERIOD_MONTHS[premiumPeriod]&&!anchorDate)throw fail('Hợp đồng đóng phí định kỳ cần ngày hiệu lực hoặc ngày đến hạn đóng phí.');
  const birth=date(input.insuredBirth,'Ngày sinh người được bảo hiểm');
  return {
    profileId,kind,name,insurer:text(input.insurer,80),policyNo:text(input.policyNo,60),policyholder:text(input.policyholder,80),insured,insuredBirth:birth,beneficiary:text(input.beneficiary,200),
    startDate,endDate:date(input.endDate,'Ngày hết hạn'),status:STATUSES.includes(input.status)?input.status:'active',
    premiumAmount:money(input.premiumAmount,'Phí bảo hiểm'),premiumPeriod,anchorDate,graceDays:Math.round(optional(input.graceDays,0,365,'Số ngày ân hạn')??0),
    mandatoryYears:optional(input.mandatoryYears,0,99,'Số năm đóng phí bắt buộc'),sumAssured:money(input.sumAssured,'Số tiền bảo hiểm'),
    asset:input.asset===false||input.asset===0||input.asset==='0'?0:1,accountId:/^\d+$/.test(String(input.accountId||''))?String(input.accountId):'',openingCost:money(input.openingCost,'Số dư đầu kỳ'),
    assumedRate:optional(input.assumedRate,0,30,'Lãi suất giả định'),adminFeeMonth:money(input.adminFeeMonth,'Phí quản lý hợp đồng'),
    guarantee:numberList(input.guarantee),initialFees:numberList(input.initialFees).map(value=>Math.min(100,value)),costSchedule:schedule(input.costSchedule),benefits:text(input.benefits,4000),notes:text(input.notes,2000)
  };
}
const valueInput=input=>{
  if(!isDay(input.asOf))throw fail('Ngày sao kê không hợp lệ.');
  const amount=Number(input.value);if(!isFiniteNumber(input.value)||amount<0)throw fail('Giá trị tài khoản phải là số không âm.');
  const extra=(value,label)=>{if(!isFiniteNumber(value))return null;const number=Number(value);if(number<0)throw fail(`${label} không được âm.`);return Math.round(number)};
  return {asOf:String(input.asOf),value:Math.round(amount),chargesYear:extra(input.chargesYear,'Khoản khấu trừ trong năm'),creditedYear:extra(input.creditedYear,'Lãi ghi có trong năm'),note:text(input.note,200)};
};

// ===== Bảng quyền lợi =====
const BENEFIT_CATEGORIES=['death','accident','critical','medical','investment','bonus','support','other'];
// Người được bảo hiểm dưới 4 tuổi bảo hiểm (tính tại ngày kỷ niệm năm hợp đồng gần nhất) chỉ được chi trả theo tỷ lệ này.
const CHILD_FACTORS=[0.2,0.4,0.6,0.8];
function benefitInput(input){
  const name=text(input.name,200);if(!name)throw fail('Tên quyền lợi không được để trống.');
  const date=(value,label)=>{const raw=text(value,10);if(raw&&!isDay(raw))throw fail(`${label} không hợp lệ.`);return raw||null};
  const amount=isFiniteNumber(input.amount)?Math.round(Number(input.amount)):null;if(amount!==null&&amount<0)throw fail('Số tiền quyền lợi không được âm.');
  const count=(value,label)=>{if(!isFiniteNumber(value))return null;const number=Number(value);if(!Number.isInteger(number)||number<0||number>999)throw fail(`${label} phải là số nguyên từ 0 đến 999.`);return number};
  const maxCount=count(input.maxCount,'Số lần tối đa'),usedCount=count(input.usedCount,'Số lần đã dùng')??0;
  if(maxCount!==null&&usedCount>maxCount)throw fail('Số lần đã dùng không được vượt số lần tối đa.');
  const flag=value=>value===true||value===1||value==='1'||value==='true';
  return {product:text(input.product,120),insured:text(input.insured,80),insuredBirth:date(input.insuredBirth,'Ngày sinh'),category:BENEFIT_CATEGORIES.includes(input.category)?input.category:'other',name,amount,basis:text(input.basis,400),conditions:text(input.conditions,1200),waitingDays:count(input.waitingDays,'Thời gian chờ'),endDate:date(input.endDate,'Ngày hết hiệu lực quyền lợi'),maxCount,usedCount,childAdjust:flag(input.childAdjust),headline:flag(input.headline),sort:Number.isFinite(Number(input.sort))?Number(input.sort):0,notes:text(input.notes,1200)};
}
// Hệ số chi trả cho trẻ em tại thời điểm `today`, kèm ngày hệ số tăng lên lần kế tiếp.
function childFactor(birth,startDate,today){
  if(!birth||!startDate)return {factor:1,age:null,nextDate:null,nextFactor:null};
  let years=0;for(let year=1;year<200;year++){if(addMonths(startDate,12*year)>today)break;years=year}
  const age=Math.max(0,ageAt(birth,addMonths(startDate,12*years)));
  if(age>=CHILD_FACTORS.length)return {factor:1,age,nextDate:null,nextFactor:null};
  // Mỗi ngày kỷ niệm năm hợp đồng tuổi bảo hiểm tăng đúng một, nên hệ số đổi ở ngày kỷ niệm kế tiếp.
  return {factor:CHILD_FACTORS[age],age,nextDate:addMonths(startDate,12*(years+1)),nextFactor:age+1>=CHILD_FACTORS.length?1:CHILD_FACTORS[age+1]};
}
function describeBenefit(benefit,contract,today){
  const birth=benefit.insuredBirth||(benefit.insured===contract.insured?contract.insuredBirth:null),child=benefit.childAdjust?childFactor(birth,contract.startDate,today):null;
  const amountNow=benefit.amount===null||benefit.amount===undefined?null:Math.round(benefit.amount*(child?child.factor:1));
  const waitEnd=benefit.waitingDays&&contract.startDate?addDays(contract.startDate,benefit.waitingDays):null;
  const remaining=benefit.maxCount===null||benefit.maxCount===undefined?null:benefit.maxCount-num(benefit.usedCount);
  const status=benefit.endDate&&benefit.endDate<today?'expired':contract.status!=='active'?'inactive':waitEnd&&waitEnd>today?'waiting':remaining!==null&&remaining<=0?'exhausted':'active';
  return {...benefit,insured:benefit.insured||contract.insured,amountNow,child,waitEnd,remaining,status};
}
// Tổng hợp mức bảo vệ theo người: cộng các quyền lợi đánh dấu "chính" của hợp đồng đang hiệu lực, theo nhóm quyền lợi.
function coverage(items){
  const people=new Map();
  for(const item of items){
    if(item.status!=='active')continue;
    for(const benefit of item.benefits){
      if(!benefit.headline||benefit.amountNow===null||['expired','inactive'].includes(benefit.status))continue;
      if(!people.has(benefit.insured))people.set(benefit.insured,{insured:benefit.insured,totals:{},waiting:0,contracts:new Set()});
      const entry=people.get(benefit.insured);entry.totals[benefit.category]=(entry.totals[benefit.category]||0)+benefit.amountNow;entry.contracts.add(item.name);
      if(benefit.status==='waiting')entry.waiting+=1;
    }
  }
  return [...people.values()].map(entry=>({...entry,contracts:[...entry.contracts]}));
}

function ageAt(birth,date){
  if(!birth||!date)return null;
  const [by,bm,bd]=birth.split('-').map(Number),[y,m,d]=date.split('-').map(Number);
  return y-by-((m<bm||(m===bm&&d<bd))?1:0);
}
const monthsBetween=(from,to)=>{const [fy,fm,fd]=from.split('-').map(Number),[ty,tm,td]=to.split('-').map(Number);return (ty-fy)*12+(tm-fm)-(td<fd?1:0)};

// Ngày đến hạn đóng phí từ ngày neo, mỗi kỳ cộng từ chính ngày neo để tháng ngắn không làm lệch các kỳ sau.
function dueDates(contract,until){
  const months=PERIOD_MONTHS[contract.premiumPeriod],anchor=contract.anchorDate||contract.startDate;
  if(!months||!anchor)return [];
  const dues=[];
  for(let step=0;step<2400;step++){const date=addMonths(anchor,step*months);if(date>until||(contract.endDate&&date>contract.endDate))break;dues.push(date)}
  return dues;
}
// Kỳ phí bắt buộc: toàn bộ thời hạn nếu không khai số năm bắt buộc, nếu có thì chỉ các kỳ trước mốc đó (sau đó đóng linh hoạt, không ai nhắc).
const mandatoryUntil=contract=>contract.mandatoryYears===null||contract.mandatoryYears===undefined||!contract.startDate?null:addMonths(contract.startDate,12*Number(contract.mandatoryYears));
const enforced=(contract,due)=>{const end=mandatoryUntil(contract);return end===null||due<end};
// Mỗi lần đóng phí chỉ khớp một kỳ: kỳ đến hạn D được khớp bởi lần đóng trong [D − earlyPayDays, D + ân hạn].
function matchDues(dues,payments,cfg,grace){
  const used=new Set(),matched=new Map();
  for(const due of dues){
    const from=addDays(due,-cfg.earlyPayDays),to=addDays(due,grace),hit=payments.find(payment=>!used.has(payment.id)&&payment.date>=from&&payment.date<=to);
    if(hit){used.add(hit.id);matched.set(due,hit)}
  }
  return matched;
}

// Chi phí bảo hiểm rủi ro cả năm theo tuổi từ bảng minh họa; ngoài bảng thì giữ mức gần nhất, quá tuổi cuối tăng 12%/năm.
function tableCost(table,age){
  if(!table.length||age===null)return null;
  if(age<=table[0][0])return table[0][1];
  const last=table[table.length-1];if(age>=last[0])return last[1]*1.12**(age-last[0]);
  // Giữa hai mốc tuổi trong bảng minh họa thì nội suy theo tỷ lệ nhân (bảng thưa như 52, 57, 62, 67 không bị bậc thang).
  let lower=table[0],upper=table[table.length-1];for(const row of table){if(row[0]<=age)lower=row;if(row[0]>=age){upper=row;break}}
  if(lower[0]===upper[0]||lower[1]<=0||upper[1]<=0)return lower[1];
  return lower[1]*(upper[1]/lower[1])**((age-lower[0])/(upper[0]-lower[0]));
}
// Chiết khấu giá trị hợp đồng đến hết hiệu lực: mỗi tháng cộng lãi, trừ chi phí rủi ro (1/12 mức cả năm theo tuổi) và phí quản lý; đóng thêm vào mỗi lần tròn 12 tháng.
// Có sao kê ghi "khấu trừ trong năm" thì bảng chi phí được nhân hệ số để khớp mức thực tế; không có bảng thì lấy khoản khấu trừ đó tăng dần theo costGrowth.
function project(contract,statement,options={}){
  if(!statement||!Number.isFinite(num(statement.value)))return null;
  const cfg=options.settings||DEFAULTS,admin=num(contract.adminFeeMonth)*12,table=contract.costSchedule||[],start=statement.asOf,birth=contract.insuredBirth;
  const startAge=ageAt(birth,start),base=table.length&&startAge!==null?tableCost(table,startAge):null;
  let scale=1,source='bảng minh họa';
  if(base&&num(statement.chargesYear)>0){scale=clamp((num(statement.chargesYear)-admin)/base,0.3,3);source='sao kê (hiệu chỉnh bảng minh họa)'}
  const usable=Boolean(base)||num(statement.chargesYear)>0;
  if(!usable)return {asOf:start,startValue:num(statement.value),scenarios:[],calibration:null,error:'Cần bảng chi phí rủi ro theo tuổi hoặc khoản khấu trừ trong năm của sao kê để dự báo.'};
  if(!base)source='sao kê (tăng dần theo giả định)';
  const yearlyCost=(age,months)=>base?scale*tableCost(table,age):Math.max(0,num(statement.chargesYear)-admin)*(1+cfg.costGrowth)**(months/12);
  // Phí bắt buộc sắp đóng (đã trừ phí ban đầu) cộng vào tài khoản đúng ngày đến hạn; dùng khi hợp đồng còn trong giai đoạn đóng phí bắt buộc.
  const scheduled=[...(options.scheduled||[])].filter(item=>item&&item.date&&num(item.amount)>0).sort((a,b)=>a.date.localeCompare(b.date));
  const topup=Math.max(0,num(options.topupYear)),assumed=isFiniteNumber(options.rate)?Number(options.rate):(contract.assumedRate??3);
  const guarantee=contract.guarantee||[];
  // Lãi cam kết tối thiểu theo năm hợp đồng của từng tháng dự báo (năm cuối của danh sách lặp lại); hợp đồng không cam kết thì kịch bản thấp là 0%.
  const rateOf={low:months=>{const year=Math.floor(monthsBetween(contract.startDate||start,addMonths(start,months))/12)+1;return guarantee.length?guarantee[clamp(year-1,0,guarantee.length-1)]:0},assumed:()=>assumed};
  const scenario=(key,label)=>{
    // Khoản đóng thêm mỗi năm được nộp ngay từ hôm nay rồi lặp lại mỗi 12 tháng.
    let value=num(statement.value)+topup,lapse=null,lastsToEnd=false,pointer=0;const rows=[],horizon=cfg.projectionMonths;
    for(let step=1;step<=horizon;step++){
      const date=addMonths(start,step),age=ageAt(birth,date);
      if((contract.endDate&&date>contract.endDate)||(age!==null&&age>=cfg.maxAge)){lastsToEnd=true;break}
      const rate=rateOf[key](step),cost=(yearlyCost(age,step)+admin)/12;
      while(pointer<scheduled.length&&scheduled[pointer].date<=date){value+=num(scheduled[pointer].amount);pointer++}
      value+=value*rate/100/12-cost+(step%12===0?topup:0);
      if(step%12===0)rows.push({date,age,value:Math.max(0,Math.round(value)),annualCost:Math.round(yearlyCost(age,step)+admin),rate});
      if(value<=0){lapse={date,months:step,years:step/12,age};if(step%12!==0)rows.push({date,age,value:0,annualCost:Math.round(yearlyCost(age,step)+admin),rate});break}
    }
    if(!lapse&&!lastsToEnd)lastsToEnd=true;
    return {key,label,rate:key==='assumed'?assumed:null,lapse,lastsToEnd,rows};
  };
  return {asOf:start,startValue:num(statement.value),topupYear:topup,scheduledCount:scheduled.length,calibration:{scale:round2(scale),source},scenarios:[scenario('low',guarantee.length?'Lãi cam kết tối thiểu':'Không sinh lãi (0%)'),scenario('assumed',`Lãi giả định ${assumed}%/năm`)],error:null};
}

// payments: giao dịch đã gán, đã ghép với giao dịch Firefly {id,linkId,date,amount,kind,description,sourceId,destinationId,found}.
function describe(contract,{today,payments=[],statements=[],benefits=[],settings:cfg=DEFAULTS}){
  const live=payments.filter(item=>item.found&&item.kind!=='mirror'),grace=num(contract.graceDays);
  const premiums=live.filter(item=>['premium','topup'].includes(item.kind)).sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));
  const paid=premiums.reduce((total,item)=>total+num(item.amount),0),yearAgo=addDays(today,-365);
  const accountId=String(contract.accountId||''),delta=item=>accountId?(String(item.destinationId)===accountId?num(item.amount):0)-(String(item.sourceId)===accountId?num(item.amount):0):0;
  const booked=num(contract.openingCost)+live.reduce((total,item)=>total+delta(item),0);
  const last12=premiums.filter(item=>item.date>yearAgo&&item.date<=today).reduce((total,item)=>total+num(item.amount),0);
  const active=contract.status==='active';
  const dues=active||contract.status==='lapsed'?dueDates(contract,addMonths(today,13)):[],matched=matchDues(dues,premiums,cfg,grace);
  const rows=dues.map(date=>({date,enforced:enforced(contract,date),payment:matched.get(date)||null}));
  const pending=active?rows.find(row=>row.enforced&&!row.payment&&addDays(row.date,grace)>=today):null;
  const missed=rows.filter(row=>row.enforced&&!row.payment&&addDays(row.date,grace)<today).map(row=>row.date);
  const planned=active?rows.filter(row=>row.enforced&&!row.payment&&row.date>=addDays(today,-grace)&&row.date<=addDays(today,365)).length*num(contract.premiumAmount):0;
  const flexibleFrom=mandatoryUntil(contract),isLife=contract.kind==='life',phase=!active?'inactive':!PERIOD_MONTHS[contract.premiumPeriod]?'none':isLife&&flexibleFrom&&today>=flexibleFrom?'flexible':isLife&&flexibleFrom?'mandatory':isLife?'regular':'renewal';
  const due=pending?{date:pending.date,daysLeft:dayDiff(today,pending.date),state:pending.date<today?'grace':dayDiff(today,pending.date)<=cfg.reminderDays[0]?'soon':'upcoming',lapseIn:dayDiff(today,addDays(pending.date,grace))}:null;
  const sorted=[...statements].sort((a,b)=>b.asOf.localeCompare(a.asOf)),latest=sorted[0]||null;
  // Trong giai đoạn bắt buộc, dự báo giả định bạn đóng đủ các kỳ phí còn lại (phí ban đầu trừ trước khi vào tài khoản); kỳ đã nộp sau ngày sao kê nhưng chưa vào sao kê cũng được cộng.
  const initialFee=date=>{const year=Math.floor(monthsBetween(contract.startDate||date,date)/12);const list=contract.initialFees||[];return list.length?clamp(num(list[Math.min(year,list.length-1)]),0,100)/100:0};
  const scheduled=phase==='mandatory'&&latest?[...rows.filter(row=>row.enforced&&!row.payment&&row.date>latest.asOf).map(row=>({date:row.date,amount:num(contract.premiumAmount)*(1-initialFee(row.date))})),...premiums.filter(item=>item.date>=latest.asOf).map(item=>({date:item.date,amount:num(item.amount)*(1-initialFee(item.date))}))]:[];
  const projection=isLife&&active&&latest?project(contract,latest,{settings:cfg,scheduled}):null,assumed=projection?.scenarios?.find(item=>item.key==='assumed')||null;
  const cover=assumed?{years:assumed.lapse?assumed.lapse.years:null,lapseDate:assumed.lapse?assumed.lapse.date:null,toEnd:assumed.lastsToEnd&&!assumed.lapse}:null;
  const stale=latest?monthsBetween(latest.asOf,today)>=cfg.staleMonths:false;
  // Tiền: đã đóng, rút về, chi phí công ty đã trừ (= đã đóng − rút − số dư hiện tại), phần đã ghi chi phí trong Firefly và độ lệch sổ.
  const withdrawn=live.filter(item=>item.kind==='withdraw').reduce((total,item)=>total+num(item.amount),0),recordedFees=live.filter(item=>item.kind==='fee').reduce((total,item)=>total+num(item.amount),0);
  const expensed=premiums.filter(item=>item.type==='withdrawal').reduce((total,item)=>total+num(item.amount),0)+recordedFees;
  // Chi phí công ty đã trừ chỉ tính trên tiền đóng và rút trước ngày sao kê: khoản nộp từ ngày sao kê trở đi chưa nằm trong số dư.
  const before=list=>list.filter(item=>!latest||item.date<latest.asOf).reduce((total,item)=>total+num(item.amount),0);
  const paidAtStatement=before(premiums),withdrawnAtStatement=before(live.filter(item=>item.kind==='withdraw'));
  const years=latest&&contract.startDate?Math.max(0,monthsBetween(contract.startDate,latest.asOf))/12:null,fees=latest?Math.max(0,paidAtStatement-withdrawnAtStatement-num(latest.value)):null;
  const money={withdrawn,recordedFees,expensed,years,paidAtStatement,paidAfterStatement:paid-paidAtStatement,fees,feeShare:fees!==null&&paidAtStatement>0?fees/paidAtStatement:null,feePerYear:fees!==null&&years>=0.5?fees/years:null,bookGap:expensed+booked+withdrawn-paid};
  const attention=[],add=(level,code,message)=>attention.push({contractId:contract.id,level,code,text:message});
  if(due?.state==='grace')add('danger','grace',`Đã quá hạn đóng phí ${due.date}, còn ${due.lapseIn} ngày ân hạn trước khi hợp đồng mất hiệu lực.`);
  else if(due?.state==='soon')add(due.daysLeft<=cfg.reminderDays[1]?'danger':'warn','due',`Đến hạn ${phase==='renewal'?'tái tục':'đóng phí'} ${due.date} (còn ${due.daysLeft} ngày).`);
  if(missed.length&&active)add('info','missed',`${missed.length} kỳ phí bắt buộc chưa có giao dịch đóng phí được gán (gần nhất ${missed[missed.length-1]}).`);
  if(isLife&&active&&contract.asset&&!latest)add('info','nostatement','Chưa có giá trị tài khoản theo sao kê nên chưa dự báo được thời gian còn bảo vệ.');
  if(stale)add('info','stale',`Sao kê giá trị cuối cùng đã ${monthsBetween(latest.asOf,today)} tháng (${latest.asOf}), nên cập nhật.`);
  if(cover&&cover.years!==null){
    if(cover.years<cfg.coverDangerYears)add('danger','cover',`Theo dự báo, giá trị tài khoản chỉ đủ khấu trừ khoảng ${Math.max(0,Math.round(cover.years*12))} tháng nữa (đến ${cover.lapseDate}). Cần đóng thêm hoặc xem lại hợp đồng.`);
    else if(cover.years<cfg.coverWarnYears)add('warn','cover',`Theo dự báo, hợp đồng còn bảo vệ khoảng ${(Math.round(cover.years*10)/10).toLocaleString('vi-VN')} năm (đến ${cover.lapseDate}).`);
  }
  return {
    ...money,...contract,phase,projectionAssumesPremiums:scheduled.length>0,policyYear:contract.startDate?Math.max(1,Math.floor(monthsBetween(contract.startDate,today)/12)+1):null,mandatoryUntil:flexibleFrom,
    paid,booked,last12,planned12:planned,payments:[...payments].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))),schedule:rows.filter(row=>row.date<=addMonths(today,13)).slice(-12),due,missed,
    latestValue:latest,statements:sorted,valueGap:latest&&contract.asset?num(latest.value)-booked:null,projection,cover,stale,attention,
    benefits:benefits.map(benefit=>describeBenefit(benefit,contract,today)),coInsured:[...new Set(benefits.map(benefit=>benefit.insured).filter(name=>name&&name!==contract.insured))]
  };
}

const LEVEL_ORDER={danger:0,warn:1,info:2};
function summarize(items){
  const counted=items.filter(item=>item.status==='active');
  const attention=items.flatMap(item=>item.attention).sort((a,b)=>LEVEL_ORDER[a.level]-LEVEL_ORDER[b.level]);
  return {
    planned12:counted.reduce((total,item)=>total+item.planned12,0),last12:items.reduce((total,item)=>total+item.last12,0),
    paid:items.reduce((total,item)=>total+item.paid,0),value:counted.filter(item=>item.latestValue).reduce((total,item)=>total+num(item.latestValue.value),0),
    fees:counted.filter(item=>item.fees!==null).reduce((total,item)=>total+item.fees,0),withStatement:counted.filter(item=>item.latestValue).length,
    activeCount:counted.length,attention
  };
}
// Báo cáo chi phí bảo hiểm: tiền đã đóng, số dư và chi phí công ty đã trừ theo hợp đồng, theo người và theo năm; kèm đối chiếu với cách ghi sổ trong Firefly.
function report(items){
  const rows=items.map(item=>({id:item.id,name:item.name,insured:item.insured,coInsured:item.coInsured,kind:item.kind,status:item.status,startDate:item.startDate,sumAssured:item.sumAssured,paid:item.paid,paidAtStatement:item.paidAtStatement,paidAfterStatement:item.paidAfterStatement,withdrawn:item.withdrawn,value:item.latestValue?num(item.latestValue.value):null,valueDate:item.latestValue?.asOf||null,fees:item.fees,feeShare:item.feeShare,feePerYear:item.feePerYear,years:item.years,expensed:item.expensed,booked:item.booked,bookGap:item.bookGap,recordedFees:item.recordedFees,coverYears:item.cover?item.cover.years:undefined,lapseDate:item.cover?.lapseDate||null,paymentCount:item.payments.filter(payment=>payment.found&&['premium','topup'].includes(payment.kind)).length}));
  const people=new Map(),years=new Map();
  for(const row of rows){
    if(!people.has(row.insured))people.set(row.insured,{insured:row.insured,paid:0,value:0,fees:0,withStatement:0,count:0});
    const entry=people.get(row.insured);entry.paid+=row.paid;entry.count+=1;if(row.value!==null){entry.value+=row.value;entry.fees+=row.fees||0;entry.withStatement+=1;entry.paidAtStatement=(entry.paidAtStatement||0)+row.paidAtStatement}
  }
  for(const item of items)for(const payment of item.payments){
    if(!payment.found||!['premium','topup'].includes(payment.kind)||!payment.date)continue;
    const year=payment.date.slice(0,4);if(!years.has(year))years.set(year,{year,total:0,byPerson:{}});
    const entry=years.get(year);entry.total+=num(payment.amount);entry.byPerson[item.insured]=(entry.byPerson[item.insured]||0)+num(payment.amount);
  }
  const withStatement=rows.filter(row=>row.value!==null&&row.status==='active');
  return {
    totals:{paid:rows.reduce((total,row)=>total+row.paid,0),value:withStatement.reduce((total,row)=>total+row.value,0),fees:withStatement.reduce((total,row)=>total+row.fees,0),paidWithStatement:withStatement.reduce((total,row)=>total+row.paidAtStatement,0)},
    contracts:rows,people:[...people.values()],years:[...years.values()].sort((a,b)=>a.year.localeCompare(b.year))
  };
}
// Đối chiếu số dư tài khoản Firefly với tổng giá vốn ghi sổ của các hợp đồng dùng tài khoản đó.
function reconcile(items,accountsOf){
  const groups=new Map();
  for(const item of items){
    if(!item.accountId)continue;
    const key=`${item.profileId}:${item.accountId}`;if(!groups.has(key))groups.set(key,{profileId:item.profileId,accountId:item.accountId,booked:0,contracts:[]});
    const group=groups.get(key);group.booked+=item.booked;group.contracts.push(item.id);
  }
  return [...groups.values()].map(group=>{const account=accountsOf(group.profileId).find(entry=>String(entry.id)===group.accountId);const balance=account?num(account.balance):null;return {...group,name:account?.name||null,balance,diff:balance===null?null:Math.round(balance-group.booked)}});
}

// Giao dịch có vẻ là phí bảo hiểm mà chưa gán hợp đồng nào: theo hạng mục nhóm bảo hiểm, tài khoản bảo hiểm, hoặc từ khóa trong diễn giải. Bỏ qua thu nhập và giao dịch vay/nợ.
const WORDS=/bảo hiểm|bao hiem|\baia\b|manulife|prudential|dai-?ichi|bảo việt|fwd|generali|chubb|hanwha|hanwa|shinhan/iu;
function candidates(transactions,linked,{config,accounts}){
  const insuranceCategories=new Set((config.categoryGroupDefaults?.insurance||[]).map(norm)),debtCategories=new Set((config.debtCategories||[]).map(norm));
  const insuranceAccounts=new Set(accounts.filter(item=>WORDS.test(item.name)).map(item=>String(item.id)));
  const result=[];
  for(const item of transactions){
    if(!['withdrawal','transfer'].includes(item.type)||linked.has(String(item.id))||debtCategories.has(norm(item.category)))continue;
    const toAccount=insuranceAccounts.has(String(item.destinationId)),fromAccount=insuranceAccounts.has(String(item.sourceId));
    if(!(insuranceCategories.has(norm(item.category))||toAccount||fromAccount||WORDS.test(item.description||'')))continue;
    const suggest=toAccount?'premium':fromAccount?(item.type==='withdrawal'?'fee':'withdraw'):'premium';
    result.push({id:String(item.id),date:day(item.date),amount:num(item.amount),type:item.type,description:item.description||'',category:item.category||'',sourceName:item.sourceName||'',destinationName:item.destinationName||'',suggest});
  }
  return result.sort((a,b)=>b.date.localeCompare(a.date));
}

module.exports={report,KINDS,STATUSES,LINK_KINDS,PERIODS,DEFAULTS,BENEFIT_CATEGORIES,CHILD_FACTORS,settings,contractInput,valueInput,benefitInput,childFactor,describeBenefit,coverage,ageAt,monthsBetween,dueDates,mandatoryUntil,matchDues,project,describe,summarize,reconcile,candidates};
