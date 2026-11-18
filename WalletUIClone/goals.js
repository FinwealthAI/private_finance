'use strict';
// Mục tiêu tài chính của một hồ sơ hoặc nhóm. Ba loại:
//   save     tiết kiệm đạt số tiền X trước ngày Y (mua nhà, xe, du lịch, học phí, quỹ khẩn cấp...). Tiền đã có = các khoản góp ghi tay + số dư các tài khoản gắn với mục tiêu.
//   debt     trả nợ xuống còn X (thường 0). Tiến độ = nợ lúc bắt đầu trừ nợ hiện tại của các khoản nợ gắn với mục tiêu.
//   networth tài sản ròng đạt X (độc lập tài chính). Tiến độ lấy thẳng từ tài sản ròng hiện tại.
//   lend     chuẩn bị đủ một khoản tiền để cho người khác vay/mượn trước một ngày (xoay vốn giúp người thân, bạn bè). Tiền đã chuẩn bị tính y hệt mục tiêu tiết kiệm; khi hoàn thành, ghi bút toán cho vay.
//   runway   số tháng sống được đạt X tháng (ví dụ quỹ khẩn cấp 6 tháng chi phí sinh hoạt). Số hiện tại lấy từ trang Sức khỏe theo nhóm tài sản chọn (tier). Mục tiêu và tiến độ tính bằng THÁNG;
//            số tiền cần góp mỗi tháng = số tháng còn thiếu × chi phí sinh hoạt trung bình mỗi tháng.
// Mô-đun thuần: không đọc Firefly hay SQLite. Dùng chung cho máy chủ (require) và trình duyệt (script.js đọc window.FinwealthGoals), để công thức chỉ nằm một chỗ. Nhận số liệu đã tính sẵn và trả về tiến độ, số tiền cần góp mỗi tháng, ngày dự kiến đạt và tình trạng so với kế hoạch.
// Cách tính theo thông lệ của Firefly III (heo đất: tiền còn thiếu chia cho số tháng còn lại), YNAB (cần góp mỗi tháng) và Monarch (số tiền góp kế hoạch, lãi kỳ vọng, ngày dự kiến đạt, trạng thái vượt/đúng/chậm tiến độ).
const DAY=86400000,MONTH_DAYS=30.4375;
const PACE_WINDOW_DAYS=90,PACE_MIN_DAYS=14,MAX_YEARS=50,ROUND_STEP=1000;
// Tiến độ so với đường kế hoạch thẳng từ lúc bắt đầu đến hạn, đo bằng "số tháng góp": nhanh hơn từ 1 tháng là vượt, chậm hơn từ 1 tháng là chậm.
const AHEAD_MONTHS=1,BEHIND_MONTHS=-1;
const MILESTONES=[25,50,75,100];
const MAX_AMOUNT=1e13;

const KINDS={
  save:{label:'Tiết kiệm / mua sắm',hint:'Dành đủ một số tiền trước một ngày. Tiền đã có tính từ các khoản góp bạn ghi và số dư các tài khoản gắn với mục tiêu.'},
  lend:{label:'Cho người khác vay / mượn',hint:'Chuẩn bị đủ một khoản để cho người khác vay/mượn trước một ngày. Tiền đã chuẩn bị tính từ các khoản góp bạn ghi và số dư tài khoản gắn kèm, như mục tiêu tiết kiệm. Đến hạn bấm Hoàn thành để ghi bút toán cho vay.'},
  debt:{label:'Trả nợ',hint:'Giảm dư nợ các khoản vay xuống một mức. Tiến độ tự tính từ dư nợ trong Firefly.'},
  networth:{label:'Tài sản ròng',hint:'Đạt một mức tài sản ròng (tài sản trừ nợ). Số hiện tại lấy tự động từ trang Sức khỏe.'},
  // Ngừng tạo mới từ 16/11/2026: số tháng sống được là báo cáo (Sức khỏe › Số tháng sống được, có mốc dài hạn), không góp thẳng vào được.
  // Giữ để mục tiêu cũ (đã lưu trữ) vẫn hiện đúng.
  runway:{label:'Số tháng sống được',retired:true,hint:'Không tạo mới: xem Báo cáo › Số tháng sống được và đặt mốc dài hạn ở đó.'}
};
// Nhóm tài sản tính số tháng sống được, đúng ba nhóm của trang Sức khỏe: nhóm 1 = thanh khoản + tiết kiệm, nhóm 2 = thêm đầu tư, nhóm 3 = toàn bộ tài sản ròng.
const TIERS={tier1:'Thanh khoản + tiết kiệm (quỹ khẩn cấp)',tier2:'Cả đầu tư (vàng, ngoại tệ, chứng khoán, bất động sản)',tier3:'Toàn bộ tài sản ròng'};
const MAX_MONTHS=600;
const COLORS=['blue','green','orange','purple','red','teal','pink','slate'];
const ICONS=['target','piggy-bank','handshake','house','car','plane','graduation-cap','heart','baby','gift','laptop','smartphone','briefcase','gem','shopping-bag','life-buoy','sunset','sprout','rocket','umbrella','stethoscope','hand-coins','landmark','trophy','flag','wallet','coins','banknote','bike','wrench'];
const DEFAULT_ICON={save:'target',lend:'handshake',debt:'hand-coins',networth:'landmark',runway:'life-buoy'},DEFAULT_COLOR={save:'blue',lend:'teal',debt:'orange',networth:'purple',runway:'red'};
// Hai loại tiền đã có đến từ khoản góp ghi tay và tài khoản gắn kèm (tiết kiệm/mua sắm và chuẩn bị cho vay) dùng chung cách tính.
const SAVING_KINDS=new Set(['save','lend']);
const isSaving=kind=>SAVING_KINDS.has(kind);
// Mẫu gợi ý khi tạo mục tiêu. months: quỹ khẩn cấp tính theo số tháng chi phí sinh hoạt (số tiền điền sẵn ở giao diện).
const PRESETS=[
  {key:'emergency',kind:'save',name:'Quỹ khẩn cấp',icon:'life-buoy',color:'red',months:6,hint:'Thường 3–6 tháng chi phí sinh hoạt, giữ ở nơi rút được ngay.'},
  {key:'home',kind:'save',name:'Mua nhà',icon:'house',color:'blue',hint:'Tiền đặt cọc hoặc trả trước.'},
  {key:'car',kind:'save',name:'Mua xe',icon:'car',color:'teal'},
  {key:'travel',kind:'save',name:'Du lịch',icon:'plane',color:'orange'},
  {key:'education',kind:'save',name:'Học phí cho con',icon:'graduation-cap',color:'purple'},
  {key:'wedding',kind:'save',name:'Cưới hỏi',icon:'heart',color:'pink'},
  {key:'gadget',kind:'save',name:'Mua sắm lớn',icon:'shopping-bag',color:'slate'},
  {key:'retire',kind:'save',name:'Hưu trí',icon:'sunset',color:'green'},
  {key:'lend',kind:'lend',name:'Cho người khác vay',icon:'handshake',color:'teal',hint:'Chuẩn bị số tiền định cho vay/mượn; đến hạn hoàn thành thì ghi bút toán cho vay.'},
  {key:'debt',kind:'debt',name:'Trả hết nợ',icon:'hand-coins',color:'orange'},
  {key:'networth',kind:'networth',name:'Tài sản ròng',icon:'landmark',color:'purple'}
];
// covered / short: chỉ cho mục tiêu KHÔNG góp đều (không có đường kế hoạch góp để so "vượt/chậm"): số đang có tự tăng theo lãi / tăng giá kỳ vọng có đủ khi tới hạn không.
const STATUS_LABELS={covered:'Tự đủ khi tới hạn',short:'Còn thiếu khi tới hạn',ahead:'Vượt tiến độ',on_track:'Đúng tiến độ',behind:'Chậm tiến độ',overdue:'Quá hạn',open:'Không đặt hạn',achieved:'Đã đạt mục tiêu',done:'Hoàn thành',paused:'Tạm dừng',archived:'Lưu trữ'};

const bad=message=>Object.assign(new Error(message),{status:400});
const num=value=>Number.isFinite(Number(value))?Number(value):0;
const sum=values=>values.reduce((total,value)=>total+num(value),0);
const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));
const roundUp=value=>value>0?Math.ceil(value/ROUND_STEP-1e-9)*ROUND_STEP:0;

// ----- Ngày -----
const isDay=value=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return false;
  const date=new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;
};
const toMs=day=>Date.parse(`${day}T00:00:00Z`);
const dayDiff=(from,to)=>Math.round((toMs(to)-toMs(from))/DAY);
const addDays=(day,days)=>new Date(toMs(day)+days*DAY).toISOString().slice(0,10);
function addMonths(day,months){
  const [year,month,date]=day.split('-').map(Number),total=year*12+(month-1)+months,y=Math.floor(total/12),m=total%12;
  const last=new Date(Date.UTC(y,m+1,0)).getUTCDate();
  return `${String(y).padStart(4,'0')}-${String(m+1).padStart(2,'0')}-${String(Math.min(date,last)).padStart(2,'0')}`;
}

// ----- Lạm phát: các mốc cấu hình CHUNG trong Cài đặt, mục tiêu chỉ chọn có tính hay không (mọi mục tiêu cùng một giả định) -----
// steps: [{from: năm, rate: %/năm}] tăng dần theo năm. Mỗi mốc áp dụng từ 1/1 của năm đó tới mốc kế tiếp; các năm trước mốc đầu dùng mức của mốc đầu.
const INFLATION_MAX_STEPS=20,INFLATION_MAX_RATE=30;
function cleanInflationSteps(raw){
  if(!Array.isArray(raw))throw bad('Danh sách mốc lạm phát không hợp lệ.');
  if(raw.length>INFLATION_MAX_STEPS)throw bad(`Tối đa ${INFLATION_MAX_STEPS} mốc lạm phát.`);
  const seen=new Set(),steps=[];
  for(const item of raw){
    const from=Math.round(Number(item?.from)),rate=Math.round(Number(item?.rate)*100)/100;
    if(!Number.isInteger(from)||from<2000||from>2100)throw bad('Năm của mốc lạm phát phải từ 2000 đến 2100.');
    if(!Number.isFinite(rate)||rate<0||rate>INFLATION_MAX_RATE)throw bad(`Lạm phát phải từ 0 đến ${INFLATION_MAX_RATE} %/năm.`);
    if(seen.has(from))throw bad(`Năm ${from} có hai mốc lạm phát.`);
    seen.add(from);steps.push({from,rate});
  }
  return steps.sort((a,b)=>a.from-b.from);
}
function inflationRateFor(steps,year){let rate=steps[0].rate;for(const step of steps)if(step.from<=year)rate=step.rate;return rate}
// Hệ số giá từ ngày `from` tới ngày `to`: ghép từng đoạn trong năm theo mức lạm phát của năm đó. Không có mốc thì 1.
function inflationFactor(steps,from,to){
  if(!steps?.length||!isDay(from)||!isDay(to)||to<=from)return 1;
  let factor=1,cursor=from;
  while(cursor<to){
    const year=Number(cursor.slice(0,4)),next=`${String(year+1).padStart(4,'0')}-01-01`,end=next<to?next:to;
    factor*=Math.pow(1+inflationRateFor(steps,year)/100,dayDiff(cursor,end)/365);cursor=end;
  }
  return factor;
}
// Mức bình quân %/năm tương đương của hệ số trên cả đoạn (để nói gọn "bình quân 4,2%/năm").
const averageInflation=(steps,from,to)=>{const days=isDay(from)&&isDay(to)?dayDiff(from,to):0;return days>0?Math.round((Math.pow(inflationFactor(steps,from,to),365/days)-1)*10000)/100:null};
// Số tiền mục tiêu tiết kiệm theo giá lúc đạt: số tiền người dùng nhập là giá ở ngày làm mốc (priceDate, mặc định ngày bắt đầu), nhân hệ số lạm phát theo các mốc tới hạn.
// Chỉ khi mục tiêu bật "Tính lạm phát" (goal.inflation). Các loại khác không điều chỉnh. Làm tròn đến nghìn đồng cho gọn.
function inflatedTarget(goal,steps){
  const base=num(goal.target);
  if(goal.kind!=='save'||!goal.inflation||!steps?.length||!isDay(goal.targetDate))return base;
  const from=isDay(goal.priceDate)?goal.priceDate:isDay(goal.startDate)?goal.startDate:null;
  if(!from||goal.targetDate<=from)return base;
  return Math.round(base*inflationFactor(steps,from,goal.targetDate)/ROUND_STEP)*ROUND_STEP;
}

// ----- Toán tài chính (góp cuối mỗi tháng, lãi kỳ vọng ghép theo tháng) -----
const monthlyRate=annualPercent=>Math.max(0,num(annualPercent))/100/12;
// Số tháng để đi từ current đến goal khi góp monthly mỗi tháng. Infinity nếu không bao giờ tới.
// signed=false (mục tiêu tiết kiệm): số dư âm coi như 0. signed=true (trả nợ, tài sản ròng, số tháng sống được): đại lượng có thể âm thật nên đi từ đúng giá trị âm đó.
function monthsToReach(current,goal,monthly,annualPercent=0,signed=false){
  if(current>=goal)return 0;
  const rate=monthlyRate(annualPercent),have=signed?current:Math.max(current,0),pay=Math.max(monthly,0);
  if(rate===0)return pay>0?(goal-have)/pay:Infinity;
  const top=goal*rate+pay,bottom=have*rate+pay;
  if(top<=0||bottom<=0)return Infinity;
  return Math.log(top/bottom)/Math.log(1+rate);
}
// Số tiền cần góp mỗi tháng để đủ goal sau `months` tháng (làm tròn lên số nguyên tháng, ít nhất 1).
function requiredMonthly(current,goal,months,annualPercent=0,signed=false){
  if(current>=goal)return 0;
  const count=Math.max(1,Math.ceil(months-1e-9)),rate=monthlyRate(annualPercent),have=signed?current:Math.max(current,0);
  if(rate===0)return (goal-have)/count;
  const growth=Math.pow(1+rate,count),need=goal-have*growth;
  return need<=0?0:need*rate/(growth-1);
}
function projection(current,goal,monthly,annualPercent,today,signed=false){
  const months=monthsToReach(current,goal,monthly,annualPercent,signed);
  if(!Number.isFinite(months)||months>MAX_YEARS*12)return {monthly,months:null,date:null};
  return {monthly,months,date:addDays(today,Math.round(months*MONTH_DAYS))};
}

// ----- Lịch sử tiến độ -----
const startOnScale=goal=>goal.kind==='debt'?0:num(goal.startValue);
// Chuỗi (ngày, giá trị) của đại lượng "đã có/đã trả". Mục tiêu chỉ gồm khoản góp ghi tay thì dựng đúng từ các khoản góp; còn lại dùng ảnh chụp mỗi ngày mở xem.
function buildSeries({goal,entries,snapshots,current,today}){
  const points=new Map();
  const manualOnly=isSaving(goal.kind)&&!(goal.links||[]).length;
  if(manualOnly){
    const sorted=[...entries].filter(entry=>isDay(entry.date)).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
    let running=0;
    for(const entry of sorted){running+=num(entry.amount);points.set(entry.date,running)}
    if(isDay(goal.startDate)){const before=sorted.filter(entry=>entry.date<=goal.startDate).reduce((total,entry)=>total+num(entry.amount),0);points.set(goal.startDate,before)}
  }else{
    for(const row of snapshots)if(isDay(row.day))points.set(row.day,num(row.amount));
    if(isDay(goal.startDate)&&!points.has(goal.startDate))points.set(goal.startDate,startOnScale(goal));
  }
  points.set(today,current);
  return [...points.entries()].filter(([day])=>day<=today).sort((a,b)=>a[0]<b[0]?-1:1).map(([day,value])=>({day,value}));
}
function valueAt(series,day){let value=series[0].value;for(const point of series){if(point.day<=day)value=point.value;else break}return value}
// Đà thực tế mỗi tháng trong tối đa 90 ngày gần nhất; null nếu chưa đủ 14 ngày dữ liệu.
function paceOf(series,current,today){
  if(series.length<2)return null;
  const start=addDays(today,-PACE_WINDOW_DAYS),from=series[0].day>start?series[0].day:start,days=dayDiff(from,today);
  if(days<PACE_MIN_DAYS)return null;
  return (current-valueAt(series,from))/(days/MONTH_DAYS);
}

// ----- Đánh giá một mục tiêu -----
// goal: bản ghi đã chuẩn hóa (kind, target, startValue, startDate, targetDate, monthlyPlan, annualRate, status, links).
// input: {entries:[{date,amount}], linked (tổng tiền các tài khoản gắn, loại save), debt (dư nợ hiện tại, loại debt), netWorth (loại networth), snapshots:[{day,amount}], inflationSteps (mốc lạm phát trong Cài đặt)}
function evaluate(goal,input,today){
  const entries=input.entries||[],kind=goal.kind;
  const runway=kind==='runway',living=runway?Math.max(num(input.livingCost),0):0,toMoney=units=>runway?(living>0?Math.round(units*living):null):units;
  let current,goalAmount,debt=null;
  if(runway){current=num(input.runwayMonths);goalAmount=num(goal.target)}
  else if(kind==='debt'){debt=Math.max(num(input.debt),0);goalAmount=Math.max(num(goal.startValue)-num(goal.target),0);current=num(goal.startValue)-debt}
  else if(kind==='networth'){current=num(input.netWorth);goalAmount=num(goal.target)}
  else{current=sum(entries.map(entry=>entry.amount))+num(input.linked);goalAmount=inflatedTarget(goal,input.inflationSteps)}
  const priceFrom=isDay(goal.priceDate)?goal.priceDate:goal.startDate;
  const inflationInfo=kind==='save'&&goal.inflation&&goalAmount>num(goal.target)?{rate:averageInflation(input.inflationSteps,priceFrom,goal.targetDate),priceDate:priceFrom,baseAmount:num(goal.target),extra:goalAmount-num(goal.target)}:null;
  // Tiền đang có là tiền HÔM NAY; số tiền mục tiêu đã nhân lạm phát là tiền LÚC TỚI HẠN. Các số hiện tại (còn thiếu, %, mốc 25/50/75%) so với mục tiêu theo GIÁ HÔM NAY
  // (presentTarget); goalAmount (tiền lúc tới hạn) chỉ dùng cho phép tính tương lai: cần góp mỗi tháng, dự kiến đạt, nếu không góp thêm, đã đạt hay chưa.
  const presentTarget=inflationInfo?num(goal.target):goalAmount;
  const remaining=Math.max(presentTarget-current,0),achieved=goalAmount>0&&current>=goalAmount;
  const percentRaw=presentTarget>0?current/presentTarget*100:0,percent=clamp(percentRaw,0,100);
  const series=buildSeries({goal,entries,snapshots:input.snapshots||[],current,today});
  const rate=kind==='debt'||runway?0:num(goal.annualRate);
  const hasDate=isDay(goal.targetDate),daysLeft=hasDate?dayDiff(today,goal.targetDate):null,monthsLeft=hasDate?Math.max(daysLeft,0)/MONTH_DAYS:null;
  const scale=startOnScale(goal),regular=contributesMonthly(goal);
  // Đường kế hoạch thẳng từ lúc bắt đầu đến hạn: số tiền lẽ ra phải có hôm nay, và chênh lệch tính bằng "số tháng góp".
  // Chỉ mục tiêu GÓP ĐỀU mới có đường này: mục tiêu góp khi phát sinh / chờ tài sản tăng giá không đi theo đường thẳng nào, so "vượt/chậm" với nó là vô nghĩa.
  let expected=null,lead=null,elapsedPercent=null;
  if(regular&&hasDate&&isDay(goal.startDate)){
    const total=dayDiff(goal.startDate,goal.targetDate);
    if(total>0){
      const elapsed=clamp(dayDiff(goal.startDate,today),0,total),span=goalAmount-scale,step=span>0?span/(total/MONTH_DAYS):0;
      expected=scale+span*elapsed/total;elapsedPercent=elapsed/total*100;
      lead=step>0?(current-expected)/step:0;
    }
  }
  // Mục tiêu số tháng: đơn vị bên trong là THÁNG sống; số tiền góp (kế hoạch, cần góp) đổi qua chi phí sinh hoạt mỗi tháng.
  const signed=!isSaving(kind),requiredUnits=!achieved&&hasDate&&daysLeft>0?requiredMonthly(current,goalAmount,monthsLeft,rate,signed):null;
  const required=requiredUnits===null?null:runway?(living>0?roundUp(requiredUnits*living):null):roundUp(requiredUnits);
  const planUnits=num(goal.monthlyPlan)>0?(runway?(living>0?num(goal.monthlyPlan)/living:null):num(goal.monthlyPlan)):null;
  const plan=planUnits!==null&&!achieved?projection(current,goalAmount,planUnits,rate,today,signed):null;
  // Nếu không góp thêm: số đang có tự lớn theo lãi / tăng giá kỳ vọng (goal.annualRate) tới hạn, và còn thiếu bao nhiêu. Đây là con số chính của mục tiêu
  // KHÔNG góp đều (góp khi có phát sinh, chờ tài sản tăng giá); trả nợ và số tháng sống được không có lãi nên chỉ là phần còn thiếu hôm nay.
  let idle=null;
  if(!achieved&&hasDate&&daysLeft>0){
    const months=Math.max(1,Math.ceil(monthsLeft-1e-9)),base=signed?current:Math.max(current,0),atDeadline=rate>0?base*Math.pow(1+monthlyRate(rate),months):base;
    idle={atDeadline,shortfall:Math.max(goalAmount-atDeadline,0),rate:rate||0};
  }
  // Mục tiêu không góp đều có lãi / tăng giá kỳ vọng: đường giá trị nếu chỉ chờ tăng giá, từ hôm nay tới hạn (để vẽ thay cho đường kế hoạch góp).
  let growth=null;
  if(!regular&&idle&&rate>0){
    const months=Math.max(1,Math.ceil(monthsLeft-1e-9)),steps=Math.min(24,months),base=signed?current:Math.max(current,0);
    growth=Array.from({length:steps+1},(_,index)=>{const month=months*index/steps;return {day:index===steps?goal.targetDate:addDays(today,Math.round(month*MONTH_DAYS)),value:base*Math.pow(1+monthlyRate(rate),month)}});
  }
  const pace=paceOf(series,current,today);
  // Đà thực tế đã gồm lãi và biến động giá nên dự báo theo đà không cộng thêm lãi kỳ vọng nữa.
  const byPace=!achieved&&pace!==null&&pace>0?projection(current,goalAmount,pace,0,today,signed):null;
  // Mục tiêu không góp đều mà chưa đủ dữ liệu đà: dự báo theo lãi / tăng giá kỳ vọng, không góp thêm.
  const byGrowth=!regular&&!achieved&&rate>0?projection(current,goalAmount,0,rate,today,signed):null;
  const projected=plan&&plan.date?{...plan,basis:'plan'}:byPace&&byPace.date?{...byPace,basis:'pace'}:byGrowth&&byGrowth.date?{...byGrowth,basis:'growth',rate}:null;
  if(projected)projected.monthlyMoney=toMoney(projected.monthly);
  // Cùng quy ước làm tròn lên số tháng với requiredMonthly: góp đúng số cần góp thì không bị báo muộn vài ngày.
  if(projected&&hasDate){projected.lateDays=dayDiff(goal.targetDate,projected.date);projected.onTime=daysLeft>0&&projected.months<=Math.max(1,Math.ceil(monthsLeft-1e-9))}
  let status;
  if(goal.status==='archived')status='archived';
  else if(goal.status==='done')status='done';
  else if(achieved)status='achieved';
  else if(goal.status==='paused')status='paused';
  else if(hasDate&&daysLeft<0)status='overdue';
  else if(!regular&&hasDate)status=idle&&idle.shortfall<=0.5?'covered':'short';
  else if(hasDate&&lead!==null)status=lead>=AHEAD_MONTHS?'ahead':lead>BEHIND_MONTHS?'on_track':'behind';
  else status='open';
  const reached=MILESTONES.filter(point=>percentRaw>=point),next=MILESTONES.find(point=>percentRaw<point)||null;
  return {
    kind,current,goalAmount,presentTarget,remaining,percent,percentRaw,achieved,status,statusLabel:STATUS_LABELS[status],debt,inflation:inflationInfo,
    unit:runway?'months':'money',livingCost:runway?living:undefined,tier:runway?goal.tier:undefined,requiredUnits,
    daysLeft,monthsLeft,requiredMonthly:required,regular,idle,growth,plan:plan&&{...plan},pace,paceMoney:pace===null?null:toMoney(pace),projected,
    planGap:required!==null&&num(goal.monthlyPlan)>0?required-num(goal.monthlyPlan):null,
    expected,lead,elapsedPercent,gap:expected===null?null:current-expected,
    milestones:{reached,next},series,
    ideal:regular&&hasDate&&isDay(goal.startDate)&&dayDiff(goal.startDate,goal.targetDate)>0?[{day:goal.startDate,value:scale},{day:goal.targetDate,value:goalAmount}]:null
  };
}

// ----- Tài khoản gắn với mục tiêu -----
const linkKey=link=>`${link.profileId}:${link.accountId}`;
// accounts: Map "hồ sơ:id" -> {id,name,balance,active,profileLabel,group}. Loại debt tính dư nợ (số dư âm), loại save tính phần tiền dương.
// Chế độ 'all' lấy toàn bộ số dư; 'amount' chỉ lấy tối đa số tiền đã chia cho mục tiêu này (một tài khoản có thể phục vụ nhiều mục tiêu).
function resolveLinks(links,accounts,kind){
  const rows=(links||[]).map(link=>{
    const account=accounts.get(linkKey(link)),missing=!account,balance=account?num(account.balance):0;
    const held=kind==='debt'?Math.max(-balance,0):Math.max(balance,0);
    const mode=kind==='debt'?'all':link.mode;
    const counted=missing?0:mode==='all'?held:Math.min(num(link.amount),held);
    return {...link,mode,key:linkKey(link),name:account?account.name:'(không còn tìm thấy)',profileLabel:account?.profileLabel||'',group:account?.group||'',balance,held,counted,missing,inactive:Boolean(account&&account.active===false),short:mode==='amount'&&!missing&&held<num(link.amount),market:account?.market||null,book:account?.book??null,saving:account?.saving||null};
  });
  return {rows,total:sum(rows.map(row=>row.counted))};
}
// Tài khoản bị chia vượt số dư giữa các mục tiêu đang theo đuổi. items: [{goal:{id,name,kind,status},rows}]
function allocationReport(items){
  const byKey=new Map();
  for(const {goal,rows} of items){
    if(!isSaving(goal.kind)||goal.status!=='active')continue;
    for(const row of rows){
      if(row.missing)continue;
      const entry=byKey.get(row.key)||{key:row.key,name:row.name,profileLabel:row.profileLabel,balance:row.held,allocated:0,goals:[]};
      const amount=row.mode==='all'?row.held:num(row.amount);
      entry.allocated+=amount;entry.goals.push({id:goal.id,name:goal.name,mode:row.mode,amount});byKey.set(row.key,entry);
    }
  }
  return [...byKey.values()].filter(entry=>entry.goals.length>1&&entry.allocated>entry.balance+0.5).map(entry=>({...entry,over:entry.allocated-entry.balance}));
}
// Số đã chia cho mục tiêu của từng tài khoản (trừ mục tiêu đang sửa), để biết còn trống bao nhiêu khi gắn thêm.
function allocatedByAccount(items,excludeId=null){
  const map=new Map();
  for(const {goal,rows} of items){
    if(!isSaving(goal.kind)||goal.status!=='active'||goal.id===excludeId)continue;
    for(const row of rows)if(!row.missing)map.set(row.key,(map.get(row.key)||0)+(row.mode==='all'?row.held:num(row.amount)));
  }
  return map;
}

// ----- Tổng hợp -----
// rows: [{goal, view}] với view = kết quả evaluate. capacity: khả năng tiết kiệm trung bình mỗi tháng (null nếu chưa biết).
// "Cần góp mỗi tháng" chỉ cộng mục tiêu GÓP ĐỀU (đặt mức góp mỗi tháng hoặc góp tự động): mục tiêu góp khi có phát sinh / chờ tài sản tăng giá không có khoản góp tháng nào
// để so với khả năng tiết kiệm, chỉ được đếm ở adhocCount (cùng quy tắc với Kế hoạch tháng này).
function summarize(rows,capacity=null){
  const following=rows.filter(row=>['active','paused'].includes(row.goal.status)),active=rows.filter(row=>row.goal.status==='active');
  const byStatus={};for(const row of following)byStatus[row.view.status]=(byStatus[row.view.status]||0)+1;
  const dated=active.filter(row=>row.view.requiredMonthly!==null&&!row.view.achieved),needing=dated.filter(row=>contributesMonthly(row.goal));
  const required=sum(needing.map(row=>row.view.requiredMonthly)),planned=sum(active.filter(row=>!row.view.achieved).map(row=>row.goal.monthlyPlan));
  const saving=active.filter(row=>isSaving(row.goal.kind));
  return {
    following:following.length,done:rows.filter(row=>row.goal.status==='done').length,archived:rows.filter(row=>row.goal.status==='archived').length,
    achievedPending:following.filter(row=>row.view.status==='achieved').length,byStatus,
    saveCurrent:sum(saving.map(row=>Math.min(row.view.current,row.view.goalAmount))),saveTarget:sum(saving.map(row=>row.view.goalAmount)),
    requiredMonthly:required,requiredCount:needing.length,adhocCount:dated.length-needing.length,plannedMonthly:planned,capacity,
    capacityGap:capacity===null||!needing.length?null:capacity-required
  };
}
// Khả năng tiết kiệm trung bình mỗi tháng từ dòng tiền của trang Sức khỏe (thu trừ chi, không tính khoản chi được miễn trong tỷ lệ tiết kiệm).
function savingCapacity(flow,currentMonth){
  const rows=(flow?.rows||[]).filter(row=>row.month<String(currentMonth||'9999-99')).slice(-Math.max(1,Number(flow.window)||3));
  if(!rows.length)return null;
  return sum(rows.map(row=>num(row.income)-num(row.expense)+num(row.exemptExpense)))/rows.length;
}

// ----- Kiểm tra dữ liệu nhập -----
function cleanLinks(raw,kind){
  if(kind==='networth'||kind==='runway')return [];
  if(!Array.isArray(raw))return [];
  if(raw.length>20)throw bad('Gắn tối đa 20 tài khoản cho một mục tiêu.');
  const seen=new Set(),links=[];
  for(const item of raw){
    const link={profileId:String(item?.profileId||'').slice(0,64),accountId:String(item?.accountId||''),mode:item?.mode==='amount'?'amount':'all',amount:0};
    if(!link.profileId||!/^\d{1,12}$/.test(link.accountId))throw bad('Tài khoản gắn với mục tiêu không hợp lệ.');
    if(kind==='debt')link.mode='all';
    if(link.mode==='amount'){link.amount=Math.round(Number(item.amount));if(!(link.amount>0)||link.amount>MAX_AMOUNT)throw bad('Số tiền chia từ tài khoản phải lớn hơn 0.')}
    if(seen.has(linkKey(link)))continue;
    seen.add(linkKey(link));links.push(link);
  }
  return links;
}
// Khi sửa mục tiêu: tài khoản mới gắn (phải kiểm với Firefly) và tài khoản bị bỏ. Tài khoản đã gắn từ trước không kiểm lại: nếu nay đã bị xóa trong Firefly
// thì vẫn được giữ (hiện "Không còn", tính 0), để đổi trạng thái hay sửa tên mục tiêu không bị chặn vì nó.
function linkChanges(before,after){
  const keys=links=>new Set((links||[]).map(linkKey)),had=keys(before),has=keys(after);
  return {added:(after||[]).filter(link=>!had.has(linkKey(link))),removed:(before||[]).filter(link=>!has.has(linkKey(link)))};
}
// Mốc "lúc bắt đầu" khi sửa mục tiêu, nếu người dùng không tự sửa mốc: đi theo thứ được đo để tiến độ đã có không nhảy.
//   Trả nợ thêm/bỏ khoản nợ theo dõi: cộng dư nợ hiện tại của khoản thêm, trừ dư nợ hiện tại của khoản bỏ (nếu không, thêm một khoản nợ làm tiến độ âm).
//   Số tháng sống được đổi nhóm tài sản: dời mốc bằng chênh lệch số tháng giữa hai nhóm hôm nay (runwayNow = health.runway.now).
function rebasedStart({existing,data,startKept,added=[],removed=[],accounts=new Map(),runwayNow=null}){
  if(!startKept)return data.startValue;
  if(data.kind==='debt'&&(added.length||removed.length)){
    const debtOf=links=>resolveLinks(links,accounts,'debt').total;
    return Math.round(num(existing.startValue)+debtOf(added)-debtOf(removed));
  }
  const fromTier=existing.tier||'tier1';
  if(data.kind==='runway'&&data.tier!==fromTier&&runwayNow){
    const from=runwayNow[`${fromTier}Months`],to=runwayNow[`${data.tier}Months`];
    if(Number.isFinite(from)&&Number.isFinite(to))return Math.round((num(existing.startValue)+to-from)*100)/100;
  }
  return data.startValue;
}
// Người được chia sẻ sửa mục tiêu: chỉ gắn/bỏ được tài khoản trong các hồ sơ của CHÍNH họ (editorProfileIds); tài khoản người khác đã gắn giữ nguyên dù họ gửi gì lên.
function mergeSharedLinks({existing,submitted,editorProfileIds}){
  const mine=new Set(editorProfileIds),out=[],seen=new Set();
  for(const link of [...(existing||[]).filter(link=>!mine.has(link.profileId)),...(submitted||[]).filter(link=>mine.has(link.profileId))]){const key=linkKey(link);if(!seen.has(key)){seen.add(key);out.push(link)}}
  return out;
}
// Số tháng (mục tiêu số tháng sống được): cho phép số lẻ, làm tròn 0,1 tháng.
const monthsField=(value,label)=>{
  const months=Math.round(Number(value)*10)/10;
  if(!Number.isFinite(months)||months<=0||months>MAX_MONTHS)throw bad(`${label} phải từ 0,1 đến ${MAX_MONTHS} tháng.`);
  return months;
};
const amountField=(value,label,{min=0,allowZero=false}={})=>{
  const amount=Math.round(Number(value));
  if(!Number.isFinite(amount)||amount<min||(!allowZero&&amount<=0)||amount>MAX_AMOUNT)throw bad(`${label} không hợp lệ.`);
  return amount;
};
// Chuẩn hóa dữ liệu tạo/sửa. existing = bản ghi hiện có khi sửa (không đổi được loại mục tiêu). startValue do máy chủ tính khi tạo (số đang có), người dùng chỉ ghi đè khi sửa.
function clean(input,{existing=null,today,inflationSteps=[]}){
  const source={...(existing||{}),...input},kind=existing?existing.kind:String(source.kind||'save');
  if(!KINDS[kind])throw bad('Loại mục tiêu không hợp lệ.');
  if(existing&&input.kind&&input.kind!==existing.kind)throw bad('Không đổi được loại của mục tiêu đã tạo. Hãy tạo mục tiêu mới.');
  const name=String(source.name||'').replace(/\s+/g,' ').trim();
  if(!name||name.length>80)throw bad('Tên mục tiêu cần từ 1 đến 80 ký tự.');
  const startDate=source.startDate?String(source.startDate):today;
  if(!isDay(startDate)||startDate<'2000-01-01')throw bad('Ngày bắt đầu không hợp lệ.');
  const targetDate=source.targetDate?String(source.targetDate):null;
  if(targetDate!==null){
    if(!isDay(targetDate))throw bad('Hạn hoàn thành không hợp lệ.');
    if(targetDate<=startDate)throw bad('Hạn hoàn thành phải sau ngày bắt đầu.');
    if(targetDate>addMonths(startDate,MAX_YEARS*12))throw bad(`Hạn hoàn thành tối đa ${MAX_YEARS} năm kể từ ngày bắt đầu.`);
  }
  const runway=kind==='runway';
  const target=runway?monthsField(source.target,'Số tháng mục tiêu'):amountField(source.target,kind==='debt'?'Mức nợ cần đạt':'Số tiền mục tiêu',{allowZero:kind==='debt'});
  const noStart=source.startValue===undefined||source.startValue===null||source.startValue==='';
  // Tài sản ròng và số tháng sống được có thể âm thật lúc bắt đầu (nợ nhiều hơn tài sản, thanh khoản đã trừ dư nợ thẻ), nên giữ nguyên số âm; các loại khác không âm.
  const signedStart=runway||kind==='networth';
  const startValue=noStart?0:signedStart?(runway?Math.round(Number(source.startValue)*100)/100:Math.round(Number(source.startValue))):amountField(source.startValue,'Giá trị lúc bắt đầu',{allowZero:true});
  if(!Number.isFinite(startValue)||Math.abs(startValue)>MAX_AMOUNT)throw bad('Giá trị lúc bắt đầu không hợp lệ.');
  const tier=runway?String(source.tier||'tier1'):null;
  if(runway&&!TIERS[tier])throw bad('Nhóm tài sản tính số tháng sống được không hợp lệ.');
  if(kind==='debt'&&existing&&!(startValue>target))throw bad('Dư nợ lúc bắt đầu phải lớn hơn mức nợ cần đạt.');
  const planRaw=source.monthlyPlan===''||source.monthlyPlan===undefined||source.monthlyPlan===null?0:Number(source.monthlyPlan);
  if(!Number.isFinite(planRaw)||planRaw<0||planRaw>1e11)throw bad('Số tiền góp mỗi tháng không hợp lệ.');
  const rateRaw=source.annualRate===''||source.annualRate===undefined||source.annualRate===null?0:Number(source.annualRate);
  if(!Number.isFinite(rateRaw)||rateRaw<0||rateRaw>30)throw bad('Lãi kỳ vọng phải từ 0 đến 30 %/năm.');
  // Tính lạm phát: bật/tắt (mức lạm phát là các mốc chung trong Cài đặt). Bản ghi cũ lưu một mức %/năm riêng: số dương nghĩa là đang bật.
  const wanted=source.inflation===true||source.inflation==='true'||source.inflation==='1'||Number(source.inflation)>0;
  const inflation=kind==='save'&&wanted?1:null;
  if(inflation&&targetDate===null)throw bad('Đặt hạn hoàn thành để tính lạm phát.');
  // Chỉ chặn lúc BẬT mới: mục tiêu đã bật mà sau đó Cài đặt bị xóa hết mốc vẫn sửa/đổi trạng thái được (khi đó tạm không nhân lạm phát).
  if(inflation&&!existing?.inflation&&!inflationSteps?.length)throw bad('Chưa đặt mốc lạm phát: vào Cài đặt › Lạm phát để đặt trước.');
  // Mốc giá: số tiền mục tiêu tính theo giá hôm nay mỗi khi bạn đổi số tiền hoặc bật/tắt lạm phát; sửa các thứ khác thì giữ mốc cũ.
  const sameBasis=existing&&existing.priceDate&&isDay(existing.priceDate)&&Number(existing.target)===target&&Boolean(existing.inflation)===Boolean(inflation);
  const priceDate=inflation?(sameBasis?existing.priceDate:today):null;
  // So với số tiền mục tiêu theo giá lúc đạt (đã nhân lạm phát), cùng cách tính tiến độ: có sẵn bằng giá hôm nay nhưng chưa đủ khi tới hạn thì vẫn là mục tiêu hợp lệ.
  if(kind!=='debt'&&existing&&startValue>=inflatedTarget({kind,target,inflation,priceDate,startDate,targetDate},inflationSteps))throw bad('Giá trị lúc bắt đầu phải nhỏ hơn mục tiêu.');
  const priority=Math.round(Number(source.priority)||2);
  if(![1,2,3].includes(priority))throw bad('Mức ưu tiên không hợp lệ.');
  const status=existing?String(source.status||existing.status):'active';
  if(!['active','paused','done','archived'].includes(status))throw bad('Trạng thái không hợp lệ.');
  const note=String(source.note||'').trim();
  if(note.length>500)throw bad('Ghi chú tối đa 500 ký tự.');
  return {
    kind,name,target,startValue,startDate,targetDate,
    tier,inflation,priceDate,monthlyPlan:planRaw>0?Math.round(planRaw):null,annualRate:kind==='debt'||runway||!(rateRaw>0)?null:Math.round(rateRaw*100)/100,
    priority,icon:ICONS.includes(source.icon)?source.icon:DEFAULT_ICON[kind],color:COLORS.includes(source.color)?source.color:DEFAULT_COLOR[kind],
    note,links:cleanLinks(source.links,kind),status
  };
}
function cleanEntry(input,{today,manualTotal,contributors=null}){
  const amount=Math.round(Number(input.amount));
  if(!Number.isFinite(amount)||amount===0||Math.abs(amount)>MAX_AMOUNT)throw bad('Số tiền góp không hợp lệ.');
  const date=input.date?String(input.date):today;
  if(!isDay(date)||date<'2000-01-01'||date>today)throw bad('Ngày góp không hợp lệ (không được ở tương lai).');
  if(manualTotal+amount<0)throw bad('Số tiền rút vượt quá số đã góp ghi tay cho mục tiêu này.');
  const note=String(input.note||'').trim().slice(0,200);
  // Người góp: chỉ có nghĩa ở mục tiêu của nhóm (id một thành viên); ở hồ sơ thường bỏ qua.
  const wanted=String(input.contributor||'').slice(0,64),contributor=contributors&&wanted?wanted:'';
  if(contributor&&!contributors.includes(contributor))throw bad('Người góp không thuộc nhóm này.');
  return {date,amount,note,contributor};
}
// ----- Góp tự động hằng tháng -----
// Chỉ mục tiêu tiết kiệm/cho vay. Ngày góp 1-28 (tránh tháng ngắn). Trả về cấu hình đã chuẩn hóa; tài khoản được máy chủ kiểm tra thêm với Firefly.
// Ngày góp 1–31: tháng không có ngày đó (31/11, 30/02) thì góp vào ngày cuối tháng, tháng sau lại đúng ngày đã chọn.
const CONTRIBUTION_MAX_DAY=31;
const daysInMonth=(year,month)=>new Date(Date.UTC(year,month,0)).getUTCDate();
const dayOf=(year,month,day)=>`${year}-${String(month).padStart(2,'0')}-${String(Math.min(day,daysInMonth(year,month))).padStart(2,'0')}`;
function cleanContribution(input){
  const mode=input?.mode==='auto'?'auto':'manual';
  if(mode==='manual')return {mode};
  const amount=Math.round(Number(input.amount)),day=Math.round(Number(input.day));
  const profileId=String(input.profileId||'').slice(0,64),sourceId=String(input.sourceId||''),targetId=String(input.targetId||'');
  if(!profileId||!/^\d{1,12}$/.test(sourceId)||!/^\d{1,12}$/.test(targetId))throw bad('Chọn tài khoản nguồn và tài khoản nhận tiền.');
  if(sourceId===targetId)throw bad('Tài khoản nguồn và tài khoản nhận phải khác nhau.');
  if(!Number.isFinite(amount)||amount<=0||amount>MAX_AMOUNT)throw bad('Số tiền góp mỗi tháng phải lớn hơn 0.');
  if(!Number.isFinite(day)||day<1||day>CONTRIBUTION_MAX_DAY)throw bad(`Ngày góp mỗi tháng từ 1 đến ${CONTRIBUTION_MAX_DAY}.`);
  return {mode,profileId,sourceId,targetId,amount,day};
}
// Ngày góp kế tiếp (từ hôm nay, kể cả hôm nay) cho ngày `day` của tháng.
function contributionNext(day,today){
  const [year,month,current]=today.split('-').map(Number);
  if(current<=Math.min(day,daysInMonth(year,month)))return dayOf(year,month,day);
  return month===12?dayOf(year+1,1,day):dayOf(year,month+1,day);
}
// Ngày bắt đầu của hóa đơn góp tự động: bills.js lặp theo ngày-trong-tháng của ngày bắt đầu (co lại ở tháng ngắn), nên ngày bắt đầu phải mang đúng `day`.
// Kỳ đầu rơi vào tháng ngắn (ngày 31 mà kỳ đầu là 30/11) thì lùi về tháng gần nhất có ngày đó; các kỳ trước `since` (hôm nay) không bao giờ được ghi.
function contributionAnchor(day,today){
  let [year,month]=contributionNext(day,today).split('-').map(Number);
  while(daysInMonth(year,month)<day){month-=1;if(month===0){month=12;year-=1}}
  return dayOf(year,month,day);
}

// Mục tiêu cần nhắc xử lý: đang theo đuổi (không tạm dừng/lưu trữ/hoàn thành), có hạn, và hạn còn không quá `days` ngày kể từ hôm nay HOẶC đã quá hạn mà chưa xử lý.
// rows: [{goal, view}]. Xếp theo hạn gần nhất (quá hạn lên đầu).
function dueSoon(rows,today,days=5){
  return rows.filter(({goal})=>goal.status==='active'&&isDay(goal.targetDate)&&dayDiff(today,goal.targetDate)<=days)
    .sort((a,b)=>String(a.goal.targetDate).localeCompare(String(b.goal.targetDate))||a.goal.name.localeCompare(b.goal.name,'vi'));
}
// ----- Tiền thực tế vào tài khoản gắn, theo tháng -----
// Để mục tiêu góp đều mà người dùng TỰ chuyển (không bật tự động) vẫn thấy tháng nào đã góp. Chỉ tài khoản gắn toàn bộ số dư (phần chia một phần không biết tiền vào là của mục tiêu nào);
// bỏ tiền chuyển qua lại giữa hai tài khoản cùng gắn với mục tiêu (không phải góp mới). transactionsByAccount: Map linkKey → giao dịch của tài khoản đó.
function monthlyInflows({links,transactionsByAccount,today,months=3}){
  const keys=Array.from({length:months},(_,index)=>addMonths(`${today.slice(0,7)}-01`,index-months+1).slice(0,7));
  const rows=new Map(keys.map(month=>[month,{month,amount:0,count:0,lastDate:null}]));
  const counted=(links||[]).filter(link=>link.mode==='all'&&!link.missing),own=new Set(counted.map(link=>linkKey(link)));
  for(const link of counted){
    for(const item of transactionsByAccount.get(linkKey(link))||[]){
      if(String(item.destinationId)!==String(link.accountId)||own.has(linkKey({profileId:link.profileId,accountId:item.sourceId})))continue;
      const day=String(item.date||'').slice(0,10),row=rows.get(day.slice(0,7));if(!row||!(num(item.amount)>0))continue;
      row.amount+=num(item.amount);row.count++;if(!row.lastDate||day>row.lastDate)row.lastDate=day;
    }
  }
  return keys.map(month=>rows.get(month));
}
// ----- Tạm tính: số tháng sống được nếu đóng đủ BHXH (chỉ để hoạch định, KHÔNG vào tiến độ / tình trạng / số dư) -----
// Số dư hiện có (nhóm tài sản của mục tiêu) chi dần từng tháng; mỗi tháng chi = chi phí sinh hoạt − lương hưu của những người đã tới tháng hưởng (không âm).
// Mọi số theo giá hôm nay. Không tính lãi, thu nhập, tăng giá hay tăng lương ngoài các mốc lương đóng đã nhập (lương hưu do social.js tính từ các mốc đó).
// pensions: [{monthly, startIn}] — startIn: số tháng từ nay tới tháng bắt đầu hưởng (0 nếu đang hưởng). targetMonths: số tháng của mục tiêu.
// Trả: months (sống được bao nhiêu tháng; Infinity nếu lương hưu đủ trang trải trước khi hết tiền), needed / neededWithout (cần có để đủ targetMonths,
// có / không tính BHXH), coveredFrom (tháng thứ mấy kể từ nay thì lương hưu đủ trang trải chi phí, null nếu không bao giờ).
// ----- Báo cáo số tháng sống được: kế hoạch theo hồ sơ/nhóm (app_settings.runway_targets[scopeId]) -----
// target: mốc dài hạn {months, tier}; costDrop: mốc giảm chi phí {from: 'YYYY-MM', categories: [hạng mục sinh hoạt sẽ không còn]};
// retire: kịch bản về hưu {month: 'YYYY-MM', realRate: 0 | 0.02 | 0.04, goalIds: [mục tiêu cộng phần còn thiếu như thể đã đạt],
//   excludeGoalIds: [mục tiêu mà tài sản gắn với nó sẽ dùng cho việc khác (vd. mua nhà), không tính là tiền để sống],
//   costRise: [{name, monthly}] chi phí mới phát sinh từ tháng nghỉ (vd. bảo hiểm sức khỏe tự mua khi mất bảo hiểm của công ty),
//   passiveIncome: [{name, monthly}] thu nhập thụ động bắt đầu từ tháng nghỉ (vd. cho thuê nhà; KHÔNG gồm lãi/cổ tức của tài sản đã có, phần đó nằm trong realRate),
//   contribute: true = trước khi nghỉ vẫn góp hằng tháng cho các mục tiêu goalIds (tới khi đủ) thay vì cộng phần còn thiếu một lần}.
// Bản lưu cũ chỉ có {months, tier} (mốc dài hạn): normalizeRunwayPlan đọc được cả hai dạng.
const MONTH_RE=/^\d{4}-(0[1-9]|1[0-2])$/,RUNWAY_REAL_RATES=[0,0.02,0.04];
// Mốc dài hạn: số tháng + nhóm tài sản tính số tháng. Trống hoặc 0 = bỏ mốc (null).
function cleanRunwayTarget(input={}){
  const raw=input.months;
  if(raw===null||raw===undefined||raw===''||Number(raw)===0)return null;
  const months=monthsField(raw,'Mốc số tháng'),tier=String(input.tier||'tier3');
  if(!TIERS[tier])throw bad('Nhóm tài sản tính số tháng sống được không hợp lệ.');
  return {months,tier};
}
function cleanCostDrop(input){
  if(input===null||input===undefined||input==='')return null;
  const from=String(input.from||'');
  if(!MONTH_RE.test(from))throw bad('Tháng bắt đầu giảm chi phí không hợp lệ.');
  const categories=[...new Set((Array.isArray(input.categories)?input.categories:[]).map(item=>String(item??'').trim().slice(0,120)).filter(Boolean))].slice(0,60);
  return {from,categories};
}
function cleanRetire(input){
  if(input===null||input===undefined||input==='')return null;
  const month=String(input.month||'');
  if(!MONTH_RE.test(month))throw bad('Tháng nghỉ làm không hợp lệ.');
  const realRate=Number(input.realRate)||0;
  if(!RUNWAY_REAL_RATES.includes(realRate))throw bad('Lãi thực sau lạm phát chỉ chọn 0%, 2% hoặc 4%/năm.');
  const ids=list=>[...new Set((Array.isArray(list)?list:[]).map(Number).filter(id=>Number.isInteger(id)&&id>0))].slice(0,30);
  const goalIds=ids(input.goalIds),excludeGoalIds=ids(input.excludeGoalIds).filter(id=>!goalIds.includes(id));
  const items=(list,label)=>(Array.isArray(list)?list:[]).slice(0,10).map((item,index)=>{
    const monthly=Math.round(Number(item?.monthly));
    if(!Number.isFinite(monthly)||monthly<=0||monthly>1e10)throw bad(`${label} thứ ${index+1}: số tiền mỗi tháng không hợp lệ.`);
    return {name:String(item?.name??'').trim().slice(0,80)||`${label} ${index+1}`,monthly};
  });
  return {month,realRate,goalIds,excludeGoalIds,costRise:items(input.costRise,'Chi phí phát sinh'),passiveIncome:items(input.passiveIncome,'Thu nhập thụ động'),contribute:input.contribute===true};
}
function normalizeRunwayPlan(raw){
  if(!raw||typeof raw!=='object')return {target:null,costDrop:null,retire:null};
  const target=raw.target!==undefined?raw.target:(num(raw.months)>0?{months:num(raw.months),tier:raw.tier||'tier3'}:null);
  return {target:target||null,costDrop:raw.costDrop||null,retire:raw.retire||null};
}
// Cập nhật một phần: trường nào có trong input thì thay (months/tier → mốc dài hạn, costDrop, retire), còn lại giữ như cũ.
function cleanRunwayPlan(input={},existing=null){
  const plan=normalizeRunwayPlan(existing);
  if('months' in input||'tier' in input)plan.target=cleanRunwayTarget(input);
  if('costDrop' in input)plan.costDrop=cleanCostDrop(input.costDrop);
  if('retire' in input)plan.retire=cleanRetire(input.retire);
  return plan;
}

// ----- Chi dần số dư (dòng thời gian, tạm tính BHXH, kịch bản về hưu) -----
// Giá hôm nay; tháng 0 = tháng này. Chi phí sinh hoạt đổi theo các mốc costSteps [{at, cost}] (vd. về già không còn chi phí con cái);
// lương hưu của mỗi người trừ vào chi phí từ tháng hưởng (startIn). Phần còn lại mới phải rút từ số dư (không âm).
const cleanCostSteps=steps=>(steps||[]).filter(step=>Number.isFinite(Number(step?.at))&&Number(step.at)>=0&&Number.isFinite(Number(step.cost))).map(step=>({at:Math.round(Number(step.at)),cost:Math.max(Number(step.cost),0)})).sort((a,b)=>a.at-b.at);
const pensionStreams=pensions=>(pensions||[]).filter(item=>num(item.monthly)>0).map(item=>({at:Math.max(0,Math.round(num(item.startIn))),monthly:num(item.monthly)}));
function costAt(livingCost,steps,month){let cost=num(livingCost);for(const step of steps)if(month>=step.at)cost=step.cost;return cost}
function burnFunction({livingCost,pensions=[],costSteps=[]}){
  const steps=cleanCostSteps(costSteps),streams=pensionStreams(pensions);
  return month=>Math.max(costAt(livingCost,steps,month)-sum(streams.filter(item=>item.at<=month).map(item=>item.monthly)),0);
}
// Không lãi, chi từ hôm nay: số tháng sống được, số cần có để đủ targetMonths (có / không tính lương hưu), tháng lương hưu bắt đầu lo hết chi phí.
// Chi phí chỉ giảm theo thời gian (mốc giảm chi phí, lương hưu cộng dần) nên phần phải rút không tăng lại.
function runwayWithPensions({assets,livingCost,pensions=[],targetMonths=0,costSteps=[]}){
  const cost=num(livingCost);
  if(!(cost>0))return null;
  const steps=cleanCostSteps(costSteps),streams=pensionStreams(pensions),burn=burnFunction({livingCost,pensions,costSteps:steps}),bare=burnFunction({livingCost,costSteps:steps});
  const bounds=[...new Set([0,...streams.map(item=>item.at),...steps.map(step=>step.at)])].sort((a,b)=>a-b);
  const segments=fn=>bounds.map((from,index)=>({from,to:index+1<bounds.length?bounds[index+1]:Infinity,burn:fn(from)}));
  const withPension=segments(burn),coveredFrom=withPension.find(segment=>segment.burn<=0)?.from??null;
  let months;
  if(num(assets)<=0)months=num(assets)/cost;
  else{
    let left=num(assets);
    for(const segment of withPension){
      if(segment.burn<=0){months=Infinity;break}
      const span=segment.to-segment.from;
      if(left<segment.burn*span){months=segment.from+left/segment.burn;break}
      left-=segment.burn*span;
    }
  }
  const target=Math.max(num(targetMonths),0);
  const total=list=>{let need=0;for(const segment of list){const to=Math.min(segment.to,target);if(to<=segment.from)break;need+=segment.burn*(to-segment.from)}return need};
  return {months,needed:total(withPension),neededWithout:total(segments(bare)),coveredFrom};
}
// Đường số dư theo tháng. Trước startAt (còn đi làm) số dư giữ nguyên; từ startAt mỗi tháng sinh lời thực realRate/năm (sau lạm phát) rồi trừ phần phải rút.
// Mặc định (startAt 0, realRate 0) cùng giả định với runwayWithPensions. Dừng khi về 0 hoặc tới horizon tháng.
// Trả points [{month, balance}] (điểm về 0 có month lẻ), emptyAt (tháng thứ mấy hết tiền, null nếu không hết trong horizon), forever (lương hưu đã lo hết chi phí).
// contributions: [{monthly, cap}] góp thêm mỗi tháng TRƯỚC startAt (còn đi làm), mỗi khoản dừng khi đã góp đủ cap; trả thêm contributed (tổng đã góp).
function drawdown({assets,livingCost,pensions=[],horizon,costSteps=[],startAt=0,realRate=0,contributions=[]}){
  const burn=burnFunction({livingCost,pensions,costSteps}),start=Math.max(0,Math.round(num(startAt))),growth=num(realRate)>0?Math.pow(1+num(realRate),1/12)-1:0;
  const streams=(contributions||[]).filter(item=>num(item.monthly)>0).map(item=>({monthly:num(item.monthly),left:item.cap===undefined||item.cap===null?Infinity:Math.max(num(item.cap),0)}));
  let balance=num(assets),contributed=0;
  const points=[{month:0,balance}],end=Math.max(1,Math.round(num(horizon)));
  if(balance<=0&&!streams.length)return {points,emptyAt:start,forever:false,contributed};
  for(let month=0;month<end;month++){
    if(month<start){for(const item of streams){const add=Math.min(item.monthly,item.left);item.left-=add;balance+=add;contributed+=add}points.push({month:month+1,balance});continue}
    if(balance<=0&&burn(month)>0){points.push({month,balance:0});return {points,emptyAt:month,forever:false,contributed}}
    const need=burn(month),grown=balance*(1+growth);
    if(need>0&&grown-need<=0){const at=month+grown/need;points.push({month:at,balance:0});return {points,emptyAt:at,forever:false,contributed}}
    balance=grown-need;points.push({month:month+1,balance});
  }
  return {points,emptyAt:null,forever:burn(end)<=0,contributed};
}
// Số cần có ở tháng startAt để chi đủ tới tháng endAt (cùng cách tính với drawdown: sinh lời trước, rút sau).
function drawdownNeeded({livingCost,pensions=[],costSteps=[],startAt=0,endAt,realRate=0}){
  const burn=burnFunction({livingCost,pensions,costSteps}),start=Math.max(0,Math.round(num(startAt))),growth=num(realRate)>0?Math.pow(1+num(realRate),1/12)-1:0;
  let need=0;
  for(let month=start;month<Math.round(num(endAt));month++)need+=burn(month)/Math.pow(1+growth,month-start+1);
  return need;
}
// Chi phí tăng thêm `delta` từ tháng `at` (vd. chi phí mới khi nghỉ làm), ghép với các mốc sẵn có: trả lại mốc tuyệt đối [{at, cost}].
function addCostFrom(livingCost,costSteps,at,delta){
  const steps=cleanCostSteps(costSteps),from=Math.max(0,Math.round(num(at)));
  if(!(num(delta)>0))return steps;
  const bounds=[...new Set([...steps.map(step=>step.at),from])].sort((a,b)=>a-b);
  return bounds.map(month=>({at:month,cost:costAt(livingCost,steps,month)+(month>=from?num(delta):0)}));
}
// Nhóm tài khoản thuộc từng nhóm tài sản của báo cáo Số tháng sống được (cùng cách chia với health.js).
const RUNWAY_TIER_GROUPS={tier1:['cash','earmarked','card','savings'],tier2:['cash','earmarked','card','savings','securities','realEstate','gold','forex']};
const inRunwayTier=(group,tier)=>tier==='tier3'||(RUNWAY_TIER_GROUPS[tier]||[]).includes(group);
// Phần tài sản (trong nhóm tier) đang gắn với một mục tiêu: các tài khoản gắn còn tồn tại, theo số tính vào mục tiêu (counted).
function goalAssetsInTier(links,tier){return sum((links||[]).filter(link=>!link.missing&&inRunwayTier(link.group,tier)).map(link=>Math.max(num(link.counted),0)))}
// Số dư của một đường tại tháng bất kỳ (nội suy giữa hai điểm; sau khi hết tiền là 0).
function balanceAt(points,month){
  if(!points.length)return 0;
  if(month<=points[0].month)return points[0].balance;
  for(let index=1;index<points.length;index++){const a=points[index-1],b=points[index];if(month<=b.month)return a.balance+(b.balance-a.balance)*(month-a.month)/(b.month-a.month||1)}
  return points.at(-1).balance<=0?0:points.at(-1).balance;
}

// ----- Tháng này cần góp: việc cần làm, không phải dự báo -----
// Góp đều = đặt mức góp mỗi tháng hoặc bật góp tự động; mục tiêu góp khi có phát sinh / chờ tài sản tăng giá không có khoản góp tháng nào (chỉ được đếm ở `adhoc`).
const contributesMonthly=goal=>num(goal.monthlyPlan)>0||goal.contribution?.mode==='auto';
// rows: [{goal, view, owner?, paid}] — paid: tiền đã vào tài khoản gắn + khoản góp tay trong tháng này (máy chủ tính). Số cần góp tháng này là mức NGƯỜI DÙNG ĐẶT
// (hoặc mức tự động), không phải mức tối thiểu để kịp hạn: đủ/thiếu khi tới hạn là chuyện tương lai, nằm ở trang chi tiết.
// state: done (đã góp đủ) · partial (đã góp một phần) · todo (chưa góp) · scheduled (góp tự động, chưa tới ngày chạy trong tháng).
// capacity: số để dành được trung bình mỗi tháng; chỉ dùng để cảnh báo khi tổng góp đều vượt nó (overCapacity).
function monthPlan(rows,today,capacity=null){
  const live=rows.filter(({goal,view})=>goal.status==='active'&&!view.achieved),day=Number(String(today).slice(8,10));
  const order={todo:0,partial:1,scheduled:2,done:3};
  const items=live.filter(({goal})=>contributesMonthly(goal)).map(({goal,owner,paid})=>{
    const auto=goal.contribution?.mode==='auto'?goal.contribution:null,amount=auto?num(auto.amount):num(goal.monthlyPlan),got=Math.max(num(paid),0),left=Math.max(amount-got,0);
    const state=left<=0.5?'done':auto&&num(auto.day)>=day?'scheduled':got>0.5?'partial':'todo';
    return {id:goal.id,name:goal.name,kind:goal.kind,icon:goal.icon,color:goal.color,owner:owner||null,amount,paid:got,left,state,autoDay:auto?num(auto.day):null};
  }).sort((a,b)=>order[a.state]-order[b.state]||b.left-a.left||a.name.localeCompare(b.name,'vi'));
  const total=sum(items.map(item=>item.amount)),cap=capacity===null||capacity===undefined||!Number.isFinite(Number(capacity))?null:Math.max(Math.round(Number(capacity)),0);
  return {month:String(today).slice(0,7),rows:items,total,paid:sum(items.map(item=>Math.min(item.paid,item.amount))),
    toDo:sum(items.filter(item=>['todo','partial'].includes(item.state)).map(item=>item.left)),scheduled:sum(items.filter(item=>item.state==='scheduled').map(item=>item.left)),
    capacity:cap,overCapacity:cap!==null&&total>cap+0.5,adhoc:live.filter(({goal})=>!contributesMonthly(goal)).length};
}

// ----- Ai góp bao nhiêu (mục tiêu của nhóm) -----
// parts: [{label, amount, source:'link'|'manual'}]; label rỗng = chưa rõ nguồn. Gộp theo nhãn người; phần trăm tính trên tổng phần dương.
function contributions(parts){
  const byLabel=new Map();
  for(const part of parts){
    const label=String(part.label||''),entry=byLabel.get(label)||{label,linked:0,manual:0};
    if(part.source==='manual')entry.manual+=num(part.amount);else entry.linked+=num(part.amount);
    byLabel.set(label,entry);
  }
  const rows=[...byLabel.values()].map(entry=>({...entry,amount:entry.linked+entry.manual})).filter(entry=>Math.abs(entry.amount)>=0.5);
  if(!rows.length)return null;
  const total=sum(rows.filter(entry=>entry.amount>0).map(entry=>entry.amount));
  for(const entry of rows)entry.percent=total>0&&entry.amount>0?entry.amount/total*100:0;
  rows.sort((a,b)=>(a.label===''?1:0)-(b.label===''?1:0)||b.amount-a.amount);
  return {total,rows};
}

// ----- Sổ tiết kiệm có kỳ hạn so với hạn mục tiêu -----
const DEPOSIT_TERMS=[1,3,6,9,12,24],NEAR_GAP_DAYS=30,IDLE_GAP_DAYS=45;
// Kỳ hạn dài nhất (trong các kỳ hạn app cho nhập) mà gửi từ `from` vẫn đáo hạn không muộn hơn hạn mục tiêu.
function suggestTerm(from,targetDate){
  let best=null;
  for(const months of DEPOSIT_TERMS){const date=addMonths(from,months);if(date<=targetDate)best={months,date,daysBefore:dayDiff(date,targetDate)}}
  return best;
}
// links: dòng đã resolveLinks (có `saving` = {maturityDate,...} nếu là sổ tiết kiệm chưa tất toán). Chỉ xét mục tiêu tiết kiệm/cho vay đang theo đuổi có hạn.
// notes: matured (đã đáo hạn chưa tất toán), after (đáo hạn sau hạn mục tiêu), early (đáo hạn sớm hơn hạn nhiều ngày, gợi ý tái tục), fit (khớp hạn).
// suggestion: kỳ hạn gửi mới hôm nay để đáo hạn đúng trước hạn mục tiêu, khi mục tiêu còn thiếu tiền và còn ít nhất một tháng.
function savingsAdvice({goal,view,links,today}){
  const out={notes:[],suggestion:null};
  if(!isSaving(goal.kind)||goal.status!=='active'||!isDay(goal.targetDate)||view.achieved||view.daysLeft<=0)return out;
  for(const link of links||[]){
    const saving=link.saving;
    if(!saving||link.missing||!(link.counted>0)||!isDay(saving.maturityDate))continue;
    const maturity=saving.maturityDate,gap=dayDiff(maturity,goal.targetDate);
    const base={account:link.name,accountId:link.accountId,profileId:link.profileId,maturityDate:maturity,amount:link.counted,gapDays:gap};
    if(maturity<today)out.notes.push({...base,code:'matured',level:'warn'});
    else if(gap<0)out.notes.push({...base,code:'after',level:'warn'});
    else if(gap>IDLE_GAP_DAYS)out.notes.push({...base,code:'early',level:'info',renew:suggestTerm(maturity,goal.targetDate)});
    else out.notes.push({...base,code:'fit',level:'ok'});
  }
  if(view.remaining>0&&view.daysLeft>=28)out.suggestion=suggestTerm(today,goal.targetDate);
  return out;
}

// Thứ tự hiển thị: đang theo đuổi trước, rồi ưu tiên cao, hạn gần, tên.
function sortRows(rows){
  const rank={active:0,paused:1,done:2,archived:3};
  return [...rows].sort((a,b)=>(rank[a.goal.status]-rank[b.goal.status])||(a.goal.priority-b.goal.priority)||String(a.goal.targetDate||'9999').localeCompare(String(b.goal.targetDate||'9999'))||a.goal.name.localeCompare(b.goal.name,'vi'));
}

const api={addCostFrom,goalAssetsInTier,inRunwayTier,RUNWAY_TIER_GROUPS,contributionAnchor,cleanRunwayTarget,cleanCostDrop,cleanRetire,normalizeRunwayPlan,cleanRunwayPlan,drawdownNeeded,drawdown,balanceAt,runwayWithPensions,monthlyInflows,cleanInflationSteps,inflationFactor,averageInflation,KINDS,TIERS,isSaving,COLORS,ICONS,PRESETS,STATUS_LABELS,MILESTONES,MONTH_DAYS,isDay,dayDiff,addDays,addMonths,monthsToReach,requiredMonthly,projection,buildSeries,paceOf,evaluate,linkKey,resolveLinks,allocationReport,allocatedByAccount,dueSoon,summarize,inflatedTarget,cleanContribution,contributionNext,CONTRIBUTION_MAX_DAY,monthPlan,contributesMonthly,mergeSharedLinks,contributions,suggestTerm,savingsAdvice,savingCapacity,clean,cleanEntry,sortRows,roundUp,linkChanges,rebasedStart};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else globalThis.FinwealthGoals=api;
