'use strict';
// Báo cáo "Tự do tài chính" dạng số liệu (không vẽ), cho cố vấn và MCP (công cụ get_financial_freedom).
// Cùng phép tính với trang Báo cáo › Tự do tài chính (script.js: runwayReportContext, runwayScenario, runwayTimelineData), dùng chung các hàm của goals.js,
// nhưng chỉ theo KẾ HOẠCH ĐÃ LƯU (không có bản nháp đang sửa trên giao diện). Không gọi mạng: người gọi đưa sẵn dữ liệu đã đọc qua API.
const GOALS=require('./goals');

const TIERS=['tier1','tier2','tier3'];
const round=value=>Number.isFinite(Number(value))?Math.round(Number(value)):null;
const months1=value=>value===null||value===undefined||!Number.isFinite(Number(value))?null:Math.round(Number(value)*10)/10;
function monthPlus(today,offset){const [year,month]=String(today).slice(0,7).split('-').map(Number),index=year*12+month-1+Math.floor(offset);return `${Math.floor(index/12)}-${String(index%12+1).padStart(2,'0')}`}
const monthsFromToday=(today,month)=>{const [ty,tm]=String(today).slice(0,7).split('-').map(Number),[y,m]=String(month).slice(0,7).split('-').map(Number);return (y-ty)*12+(m-tm)};

// Mục tiêu tiết kiệm đang theo đuổi, cùng dạng với runwayGoalList của giao diện.
function goalList(data){
  return (data?.goals||[]).filter(goal=>goal.kind==='save'&&['active','paused'].includes(goal.status)).map(goal=>({id:Number(goal.id),name:goal.name,remaining:Math.max(Number(goal.view?.remaining)||0,0),
    owner:goal.owner?.name||goal.owner?.label||'',deadline:goal.targetDate?String(goal.targetDate).slice(0,7):null,
    monthly:goal.contribution?.mode==='auto'?Number(goal.contribution.amount)||0:Number(goal.monthlyPlan)||0,
    links:(goal.links||[]).map(link=>({group:link.group,counted:Number(link.counted)||0,missing:Boolean(link.missing),name:link.name}))}));
}
// Tham số ?stop= của /api/health/runway-scenario cho kế hoạch về hưu đã lưu (tháng ngừng đóng BHXH riêng của từng người).
function scenarioQuery(plan,today){
  const retire=plan?.retire;if(!retire?.month)return null;
  const who=GOALS.retirePeople({people:plan.pension?.people||[],retire,today});
  const stop=who.persons.filter(person=>person.mode!=='common').map(person=>`${person.id}:${person.mode==='none'?'none':person.stop}`).join(',');
  return {retire:retire.month,...(stop?{stop}:{})};
}

// health: /api/health (kèm runwayPlan); goals: /api/goals (chỉ cần khi có kịch bản về hưu); scenarioPeople: people của /api/health/runway-scenario.
// level: mức tự do tài chính để tính kịch bản (mặc định mức của mốc dài hạn, không có thì Độc lập); tier: nhóm tài sản (mặc định của mốc, không có thì tier3).
function freedomReport({health,goals=null,scenarioPeople=null,level=null,tier=null}){
  const runway=health?.runway||{},plan=health?.runwayPlan||{},today=health?.asOf;
  const base=Number(runway.livingCost)||0,categories=runway.categories||[],wantDefaults=plan.lifestyleDefaults?.wants||[],lifestyle=plan.lifestyle||{classes:{},freedom:[],absolute:[]};
  const target=plan.target||null,levelKey=GOALS.LIFESTYLE_LEVELS.some(item=>item.key===level)?level:(target?.level||GOALS.LIFESTYLE_DEFAULT);
  const tierKey=TIERS.includes(tier)?tier:(TIERS.includes(target?.tier)?target.tier:'tier3');
  const costs=GOALS.lifestyleCosts({categories,lifestyle,wantDefaults,total:base}),classOf=name=>GOALS.livingClassOf(name,lifestyle.classes,wantDefaults);
  const now=runway.now||{},levelInfo=costs.levels.find(item=>item.key===levelKey),living=base>0?levelInfo.cost:0,assets=Number(now[tierKey])||0;
  const levels=costs.levels.map(item=>({key:item.key,label:item.label,cost:base>0?round(item.cost):null,extra:round(item.extra),
    months:Object.fromEntries(TIERS.map(key=>[key,base>0&&item.cost>0?months1((Number(now[key])||0)/item.cost):null]))}));
  // Chi phí thay đổi theo thời gian (giống giao diện): mỗi dòng trừ chi TB của hạng mục (hết hẳn) hoặc một phần (giảm %), nhân hệ số của hạng mục trong mức đang tính.
  const amountOf=name=>categories.find(item=>item.name===name)?.amount||0;
  const changes=(plan.costChanges||[]).map(item=>{const month=GOALS.resolveCostAt(item.at,plan.children||[]),amount=amountOf(item.category),weight=GOALS.lifestyleWeight(levelKey,classOf(item.category));
    return {category:item.category,mode:item.mode||'all',pct:item.pct??null,month,offset:month?Math.max(monthsFromToday(today,month),0):null,less:(item.mode==='pct'?amount*(Number(item.pct)||0)/100:amount)*weight}});
  const active=changes.filter(item=>item.offset!==null&&item.less>0.5),costDeltas=active.map(item=>({at:item.offset,delta:-item.less})),costSteps=GOALS.costStepsFrom(living,costDeltas);
  const out={
    asOf:today,currency:'VND',
    livingCost:{perMonth:round(base),regular:round(runway.regular),bigOneOff:round(runway.big),months:runway.divisor||runway.window,bigThreshold:round(runway.threshold),
      bigItems:(runway.bigItems||[]).slice(0,10).map(item=>({date:item.date,description:String(item.description||'').slice(0,80),category:item.category,member:item.member||undefined,amount:round(item.amount),reason:item.reason})),
      note:'Chi phí sinh hoạt = chi thường xuyên bình quân + chi lớn một lần bình quân (tổng chia số tháng), hạng mục con đã gộp về hạng mục cha.'},
    byCategory:categories.map(item=>({name:item.name,perMonth:round(item.amount),class:classOf(item.name)})),
    needWant:{need:round(costs.need),want:round(costs.want)},
    dreams:{freedom:(lifestyle.freedom||[]).map(item=>({name:item.name,amount:round(item.amount),per:item.per||'month'})),absolute:(lifestyle.absolute||[]).map(item=>({name:item.name,amount:round(item.amount),per:item.per||'month'}))},
    levels,assets:Object.fromEntries(TIERS.map(key=>[key,round(now[key])])),
    selected:{level:levelKey,label:levelInfo.label,tier:tierKey,costPerMonth:round(living),monthsCovered:living>0?months1(assets/living):null},
    longTarget:target?{months:target.months,tier:target.tier,level:target.level||GOALS.LIFESTYLE_DEFAULT,reachedPct:living>0&&target.months>0?Math.round(Math.min(assets/living/target.months,1)*1000)/10:null}:null,
    costChanges:active.map(item=>({category:item.category,from:item.month,lessPerMonth:round(item.less)})),
    children:(plan.children||[]).map(item=>({name:item.name,birth:item.birth})),
    pensionIfFullContribution:(plan.pension?.people||[]).map(person=>({person:person.label,monthly:round(person.monthly),from:person.startDate,eligibleNow:person.eligibleNow})),
    warnings:[
      ...(runway.memberWarnings||[]).map(item=>`Hồ sơ ${item.member} có rất ít giao dịch chi trong ${item.months} tháng gần đây (${round(item.recent)}/tháng, trước đó ${round(item.previous)}/tháng): có thể chưa nhập đủ, chi phí sinh hoạt có thể đang thấp hơn thực tế.`),
      ...((()=>{const unknown=categories.find(item=>item.name==='(Chưa phân loại)');return unknown&&base>0&&unknown.amount/base>0.05?[`${Math.round(unknown.amount/base*100)}% chi sinh hoạt chưa có hạng mục (đang tính là thiết yếu).`]:[]})())
    ]
  };
  const retire=plan.retire;
  if(!retire?.month||!(living>0)){out.retirement=retire?.month?{month:retire.month,note:'Chưa có chi phí sinh hoạt để tính kịch bản.'}:null;return out}
  // Kịch bản về hưu đã lưu: giống runwayScenario + kết quả của runwayTimelineData.
  const who=GOALS.retirePeople({people:plan.pension?.people||[],retire,today}),startAt=who.startAt;
  const goalPlan=GOALS.retireGoalPlan({goals:goals?goalList(goals):[],roles:retire.goalRoles||[],tier:tierKey,startAt,today});
  const rise=(retire.costRise||[]).reduce((total,item)=>total+(Number(item.monthly)||0),0);
  const passive=(retire.passiveIncome||[]).filter(item=>Number(item.monthly)>0).map(item=>({label:item.name||'Thu nhập thụ động',monthly:Number(item.monthly),startIn:startAt,passive:true}));
  const pensions=[...(scenarioPeople||[]).filter(person=>person.monthly>0).map(person=>({label:person.label,monthly:person.monthly,startIn:person.startIn,startDate:person.startDate})),...passive,...who.incomes];
  const scenarioSteps=GOALS.costStepsFrom(living,[...costDeltas,{at:startAt,delta:rise}]),startAssets=assets-goalPlan.spend+goalPlan.lump,realRate=Number(retire.realRate)||0;
  const targetMonths=Number(target?.months)||0,horizon=Math.min(720,Math.max(24,Math.ceil(targetMonths),startAt+600));
  const run=GOALS.drawdown({assets:startAssets,livingCost:living,pensions,horizon,costSteps:scenarioSteps,startAt,realRate,contributions:goalPlan.contributions});
  const end=targetMonths>startAt?targetMonths:horizon;
  out.retirement={
    month:retire.month,startMonth:monthPlus(today,startAt),realRatePct:Math.round(realRate*1000)/10,
    people:who.persons.map(person=>({person:person.label,stops:person.stop,mode:person.mode==='none'?'làm tới tuổi hưu':person.mode==='own'?'tháng riêng':'cùng tháng chung'})),
    extraCostPerMonth:(retire.costRise||[]).map(item=>({name:item.name,monthly:round(item.monthly)})),
    passiveIncome:(retire.passiveIncome||[]).map(item=>({name:item.name,monthly:round(item.monthly)})),
    pensionsWhenStopping:(scenarioPeople||[]).map(person=>({person:person.label,monthly:round(person.monthly),from:person.startDate,eligible:person.eligibleNow!==false,reason:person.reason||undefined})),
    goals:goalPlan.rows.filter(row=>row.role).map(row=>({goal:row.name,role:row.role==='live'?'dùng để sống':'chi cho mục tiêu',current:round(row.current),future:round(row.future)})),
    assetsAtStart:round(startAssets),
    result:run.forever?{enough:true,note:'Lương hưu và thu nhập lo hết chi phí: không hết tiền.'}
      :run.emptyAt===null?{enough:true,note:`Không hết tiền trong ${Math.round(horizon/12)} năm tính.`,leftAtEnd:round(GOALS.balanceAt(run.points,end))}
      :{enough:targetMonths>0?run.emptyAt>=targetMonths:false,emptyMonth:monthPlus(today,run.emptyAt),emptyInYears:Math.round(run.emptyAt/12*10)/10,
        ...(targetMonths>startAt?{neededAtStartForTarget:round(GOALS.drawdownNeeded({livingCost:living,pensions,costSteps:scenarioSteps,startAt,endAt:targetMonths,realRate}))}:{})},
    note:'Giá hôm nay; trước tháng nghỉ thu nhập lo chi phí và tài sản giữ nguyên; từ lúc người đầu tiên nghỉ rút dần tài sản, sinh lời thực realRatePct/năm. Theo kế hoạch đã lưu ở báo cáo Tự do tài chính.'
  };
  return out;
}

module.exports={freedomReport,scenarioQuery,goalList};
