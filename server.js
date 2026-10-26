const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {AsyncLocalStorage} = require('async_hooks');

const port = Number(process.env.PORT || 8080);
const fireflyUrl = (process.env.FIREFLY_URL || 'http://app:8080').replace(/\/$/, '');
const tokenFile = process.env.FIREFLY_TOKEN_FILE;
const defaultToken = (process.env.FIREFLY_TOKEN || (tokenFile && fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8') : '')).trim().replace(/^Bearer\s+/i, '');
const profilesFile = process.env.FIREFLY_PROFILES_FILE || path.join(__dirname,'profiles.json');
const root = __dirname;
const categoryTaxonomyFile=path.join(__dirname,'category-taxonomy.json');
const categoryTaxonomy=JSON.parse(fs.readFileSync(categoryTaxonomyFile,'utf8'));
const taxonomyByParent=new Map((categoryTaxonomy.categories||[]).map(item=>[item.name,new Set((item.children||[]).map(child=>child.name))]));
const SUBCATEGORY_TAG_PREFIX='finwealth-subcategory:';
const DEBT_UI_TYPES=['lend','borrow','collect','repay'];
const DEBT_UI_TAGS=new Set(DEBT_UI_TYPES.map(item=>`wallet-ui:${item}`));
const isDebtMovement=item=>(item.tags||[]).some(tag=>DEBT_UI_TAGS.has(String(tag)));
const requestContext=new AsyncLocalStorage(),categoryCaches=new Map(),categoryTypeCaches=new Map(),debtReportCaches=new Map(),dataCaches=new Map(),inflightRequests=new Map();
function readProfiles(){try{const parsed=JSON.parse(fs.readFileSync(profilesFile,'utf8'));return Array.isArray(parsed.profiles)?parsed.profiles.filter(item=>item&&item.id&&item.name&&item.token):[]}catch{return []}}
let profiles=readProfiles();
function saveProfiles(){fs.writeFileSync(profilesFile,JSON.stringify({profiles},null,2),{mode:0o600})}
if(!profiles.length&&defaultToken){profiles=[{id:'primary',name:'Tài khoản chính',token:defaultToken}];try{saveProfiles()}catch(error){console.error(`Không lưu được hồ sơ mặc định: ${error.message}`)}}
const profileKey=()=>requestContext.getStore()?.profileId||'primary';
function clearProfileCaches(selectedKey=profileKey()){
  categoryCaches.delete(selectedKey);
  for(const cacheKey of debtReportCaches.keys())if(cacheKey.startsWith(`${selectedKey}:`))debtReportCaches.delete(cacheKey);
  for(const cacheKey of dataCaches.keys())if(cacheKey.startsWith(`${selectedKey}:`))dataCaches.delete(cacheKey);
  for(const cacheKey of inflightRequests.keys())if(cacheKey.startsWith(`${selectedKey}:`))inflightRequests.delete(cacheKey);
}

function json(res, status, body) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(body));
}
async function fireflyWithToken(endpoint, selectedToken, options = {}) {
  if (!selectedToken) throw Object.assign(new Error('Hồ sơ chưa có token Firefly.'), {status:503});
  const response = await fetch(`${fireflyUrl}/api/v1${endpoint}`, {
    ...options,
    headers:{Accept:'application/vnd.api+json',Authorization:`Bearer ${selectedToken}`,'Content-Type':'application/json',...(options.headers||{})}
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const details = body.errors ? Object.values(body.errors).flat().join(' ') : body.message;
    throw Object.assign(new Error(details || `Firefly HTTP ${response.status}`), {status:response.status});
  }
  return body;
}
async function firefly(endpoint, options = {}) {return fireflyWithToken(endpoint,requestContext.getStore()?.token||defaultToken,options)}
async function allPages(endpoint, limit=100) {
  const first = await firefly(`${endpoint}${endpoint.includes('?')?'&':'?'}limit=${limit}`);
  let data = first.data || [], next = first.links?.next;
  while (next) {
    const url = new URL(next); const page = await firefly(`${url.pathname.replace('/api/v1','')}${url.search}`);
    data = data.concat(page.data || []); next = page.links?.next;
  }
  return data;
}
async function cached(key,ttl,loader){
  const scopedKey=`${profileKey()}:${key}`,now=Date.now(),current=dataCaches.get(scopedKey);
  if(current&&current.expires>now)return current.data;
  if(inflightRequests.has(scopedKey))return inflightRequests.get(scopedKey);
  const promise=Promise.resolve().then(loader).then(data=>{dataCaches.set(scopedKey,{data,expires:Date.now()+ttl});return data}).finally(()=>inflightRequests.delete(scopedKey));
  inflightRequests.set(scopedKey,promise);
  return promise;
}
const account = item => {const attributes=item.attributes,match=String(attributes.notes||'').match(/\[FINWEALTH_SAVING\](\{.*\})/s);let savingMeta=null;try{if(match)savingMeta=JSON.parse(match[1])}catch{}return {id:item.id,name:attributes.name,balance:Number(attributes.current_balance||0),active:attributes.active!==false,includeNetWorth:attributes.include_net_worth!==false,type:attributes.type,typeLabel:attributes.account_role||attributes.type,liabilityDirection:attributes.liability_direction,interest:attributes.interest,interestPeriod:attributes.interest_period,savingMeta}};
function cookieValue(req,name){const match=String(req.headers.cookie||'').split(';').map(item=>item.trim()).find(item=>item.startsWith(`${name}=`));return match?decodeURIComponent(match.slice(name.length+1)):null}
function selectedProfile(req){const id=cookieValue(req,'finwealth_profile');return profiles.find(item=>item.id===id)||profiles[0]||null}
function selectProfileCookie(res,id){res.setHeader('Set-Cookie',`finwealth_profile=${encodeURIComponent(id)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`)}
async function readJsonBody(req){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>20000)throw Object.assign(new Error('Dữ liệu quá lớn.'),{status:413})}return JSON.parse(raw||'{}')}
function transactionSubcategory(transaction){
  const tag=(transaction.tags||[]).map(String).find(item=>item.startsWith(SUBCATEGORY_TAG_PREFIX));
  if(tag)return tag.slice(SUBCATEGORY_TAG_PREFIX.length).trim();
  const match=String(transaction.notes||'').match(/(?:^|\n)Hạng mục con:\s*(.+?)(?:\n|$)/);
  return match?match[1].trim():'';
}
const transaction = (group,t) => ({id:group.id,journalId:t.transaction_journal_id,type:t.type,date:t.date,amount:Number(t.amount),description:t.description,category:t.category_name,subcategory:transactionSubcategory(t),sourceId:t.source_id,destinationId:t.destination_id,sourceName:t.source_name,destinationName:t.destination_name,tags:t.tags||[],budgetId:t.budget_id||null,budgetName:t.budget_name||null,billId:t.bill_id||null,billName:t.bill_name||null,notes:t.notes||''});
// "Hôm nay" theo giờ Việt Nam; toISOString() là UTC nên trước 7h sáng sẽ bị lùi một ngày.
const appTimeZone=process.env.TZ||'Asia/Ho_Chi_Minh',localDateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:appTimeZone,year:'numeric',month:'2-digit',day:'2-digit'});
const todayLocal=()=>localDateFormat.format(new Date());
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'');
const validMonth=value=>/^\d{4}-\d{2}$/.test(value||'');
function monthEnd(month){const date=new Date(`${month}-01T00:00:00Z`);date.setUTCMonth(date.getUTCMonth()+1);date.setUTCDate(0);return date.toISOString().slice(0,10)}
function shiftMonth(month,offset){const date=new Date(`${month}-01T00:00:00Z`);date.setUTCMonth(date.getUTCMonth()+offset);return date.toISOString().slice(0,7)}
function monthWindow(endMonth,count){const months=[];for(let offset=count-1;offset>=0;offset--)months.push(shiftMonth(endMonth,-offset));return {months,start:`${months[0]}-01`,end:monthEnd(months.at(-1))}}
function inRange(item,start,end){const date=String(item.date||'').slice(0,10);return date>=start&&date<=end}
async function getAccounts(requested){
  const type=requested==='liabilities'?'liabilities':'asset';
  const data=await cached(`accounts:${type}`,30_000,async()=>(await allPages(`/accounts?type=${type}`)).map(account));
  return requested==='savings'?data.filter(item=>item.typeLabel==='savingAsset'):data;
}
// Loại thu/chi của hạng mục buộc Firefly cộng dồn toàn bộ lịch sử (~5s), nên giữ lâu và làm mới ngầm.
// Không xóa khi ghi giao dịch: lượt dùng 12 tháng gần nhất đã bù cho hạng mục vừa được dùng lần đầu.
const CATEGORY_TYPES_TTL=12*3600_000;
function categoryTypes(){
  const key=profileKey(),entry=categoryTypeCaches.get(key)||{};categoryTypeCaches.set(key,entry);
  if(!entry.promise&&!(entry.expires>Date.now())){
    entry.promise=allPages(`/categories?start=1970-01-01&end=${todayLocal()}`).then(items=>{entry.data=new Map(items.map(item=>{const attributes=item.attributes||{};return [String(item.id),[...(attributes.spent?.length?['expense']:[]),...(attributes.earned?.length?['income']:[])]]}));entry.expires=Date.now()+CATEGORY_TYPES_TTL;return entry.data}).finally(()=>{entry.promise=null});
  }
  if(entry.data){entry.promise?.catch(error=>console.error(`Không làm mới được loại hạng mục: ${error.message}`));return Promise.resolve(entry.data)}
  return entry.promise;
}
async function getTransactions(start,end,accountId=null){
  const safeAccount=/^\d+$/.test(String(accountId||''))?String(accountId):'',base=safeAccount?`/accounts/${safeAccount}/transactions`:'/transactions';
  return cached(`transactions:${safeAccount||'all'}:${start}:${end}`,45_000,async()=>{
    const groups=await allPages(`${base}?start=${start}&end=${end}`,1000);
    return groups.flatMap(group=>(group.attributes.transactions||[]).map(item=>transaction(group,item)));
  });
}
async function getSummary(month){
  const today=todayLocal(),end=month===today.slice(0,7)?today:monthEnd(month);
  return cached(`summary:${month}:${end}`,60_000,async()=>{
    const data=await firefly(`/summary/basic?start=${month}-01&end=${end}`),netWorth=Object.values(data).find(item=>item.key?.startsWith('net-worth-in-'));
    return {netWorth:Number(netWorth?.monetary_value||0),formatted:netWorth?.value_parsed||null,currency:netWorth?.currency_code||'VND'};
  });
}
function aggregateCashflow(transactions,months){
  const rows=new Map(months.map(month=>[month,{month,income:0,expense:0}]));
  for(const item of transactions){if(isDebtMovement(item))continue;const row=rows.get(String(item.date||'').slice(0,7));if(!row)continue;if(item.type==='deposit')row.income+=Number(item.amount)||0;else if(item.type==='withdrawal')row.expense+=Number(item.amount)||0}
  return months.map(month=>rows.get(month));
}
async function getCashflow(endMonth,count){
  const window=monthWindow(endMonth,count),transactions=await getTransactions(window.start,window.end);
  return aggregateCashflow(transactions,window.months);
}
const BILL_FREQUENCIES=['weekly','monthly','quarterly','half-year','yearly'];
const BILL_FREQUENCY_LABELS={weekly:'Hàng tuần',monthly:'Hàng tháng',quarterly:'Hàng quý','half-year':'Nửa năm',yearly:'Hàng năm'};
async function getBudgets(month){
  const start=`${month}-01`,end=monthEnd(month);
  return cached(`budgets:${month}`,30_000,async()=>{
    const [items,limits,withoutBudget]=await Promise.all([
      allPages(`/budgets?start=${start}&end=${end}`),
      allPages(`/budget-limits?start=${start}&end=${end}`),
      firefly(`/budgets/transactions-without-budget?start=${start}&end=${end}&limit=1`).catch(()=>null)
    ]);
    const limitByBudget=new Map();
    for(const item of limits){const attributes=item.attributes||{};limitByBudget.set(String(attributes.budget_id),{id:item.id,amount:Math.abs(Number(attributes.amount)||0)})}
    const rows=items.map(item=>{
      const attributes=item.attributes||{},limit=limitByBudget.get(String(item.id))||null,amount=limit?limit.amount:0;
      const spent=Math.abs((attributes.spent||[]).reduce((sum,entry)=>sum+(Number(entry.sum)||0),0));
      return {id:item.id,name:attributes.name||'',active:attributes.active!==false,notes:attributes.notes||null,limitId:limit?.id||null,limit:amount,spent,remaining:amount-spent,percent:amount>0?spent/amount*100:0};
    }).filter(item=>item.name).sort((a,b)=>(b.limit>0)-(a.limit>0)||b.percent-a.percent||b.spent-a.spent||a.name.localeCompare(b.name,'vi'));
    const unbudgeted=Number(withoutBudget?.meta?.pagination?.total||0);
    const totalLimit=rows.reduce((sum,item)=>sum+item.limit,0),totalSpent=rows.reduce((sum,item)=>sum+item.spent,0);
    return {month,start,end,rows,totals:{limit:totalLimit,spent:totalSpent,remaining:totalLimit-totalSpent,percent:totalLimit>0?totalSpent/totalLimit*100:0,unbudgetedCount:unbudgeted}};
  });
}
async function getBills(month){
  const start=`${month}-01`,end=monthEnd(month);
  return cached(`bills:${month}`,30_000,async()=>{
    const items=await allPages(`/bills?start=${start}&end=${end}`);
    const rows=items.map(item=>{
      const attributes=item.attributes||{};
      const paidDates=(attributes.paid_dates||[]).map(entry=>({date:String(entry.date||'').slice(0,10),transactionId:entry.transaction_group_id||null,journalId:entry.transaction_journal_id||null}));
      return {
        id:item.id,name:attributes.name||'',
        amountMin:Math.abs(Number(attributes.amount_min||0)),amountMax:Math.abs(Number(attributes.amount_max||0)),amountAvg:Math.abs(Number(attributes.amount_avg||0)),
        repeatFreq:attributes.repeat_freq||'monthly',repeatLabel:BILL_FREQUENCY_LABELS[attributes.repeat_freq]||attributes.repeat_freq||'',
        skip:Number(attributes.skip||0),active:attributes.active!==false,notes:attributes.notes||'',date:String(attributes.date||'').slice(0,10),
        nextDate:String(attributes.next_expected_match||'').slice(0,10),
        payDates:(attributes.pay_dates||[]).map(value=>String(value).slice(0,10)),
        paidDates,paid:paidDates.length>0
      };
    }).filter(item=>item.name).sort((a,b)=>(b.active-a.active)||String(a.nextDate).localeCompare(String(b.nextDate))||a.name.localeCompare(b.name,'vi'));
    const expected=rows.filter(item=>item.active).reduce((sum,item)=>sum+(item.amountAvg||(item.amountMin+item.amountMax)/2),0);
    const paid=rows.filter(item=>item.paid).length;
    return {month,start,end,rows,summary:{total:rows.length,active:rows.filter(item=>item.active).length,paid,unpaid:rows.filter(item=>item.active&&!item.paid).length,expected}};
  });
}
function billInput(input){
  const name=String(input.name||'').trim().slice(0,255),amountMin=Number(input.amountMin),amountMax=Number(input.amountMax);
  const repeatFreq=BILL_FREQUENCIES.includes(input.repeatFreq)?input.repeatFreq:'monthly',skip=Number(input.skip)||0;
  if(!name)throw Object.assign(new Error('Tên hóa đơn không được để trống.'),{status:400});
  if(!Number.isFinite(amountMin)||amountMin<=0||!Number.isFinite(amountMax)||amountMax<amountMin)throw Object.assign(new Error('Số tiền hóa đơn không hợp lệ (tối thiểu phải lớn hơn 0 và không lớn hơn tối đa).'),{status:400});
  if(!validDate(input.date))throw Object.assign(new Error('Ngày đến hạn phải đúng định dạng.'),{status:400});
  if(skip<0||skip>31)throw Object.assign(new Error('Số kỳ bỏ qua không hợp lệ.'),{status:400});
  const payload={name,amount_min:String(amountMin),amount_max:String(amountMax),date:input.date,repeat_freq:repeatFreq,skip,active:input.active!==false,currency_code:'VND'};
  if(typeof input.notes==='string')payload.notes=input.notes.slice(0,1000);
  return payload;
}
async function getDashboard(month,historyStart,historyEnd){
  const previousMonth=shiftMonth(month,-1),flowWindow=monthWindow(month,12),currentStart=`${month}-01`,currentEnd=monthEnd(month),previousStart=`${previousMonth}-01`,previousEnd=monthEnd(previousMonth);
  const combinedStart=[flowWindow.start,previousStart,historyStart].sort()[0],combinedEnd=[flowWindow.end,currentEnd,historyEnd].sort().at(-1);
  return cached(`dashboard:${month}:${historyStart}:${historyEnd}`,30_000,async()=>{
    const [assets,liabilities,transactions,summary,previousSummary]=await Promise.all([getAccounts('asset'),getAccounts('liabilities'),getTransactions(combinedStart,combinedEnd),getSummary(month),getSummary(previousMonth)]);
    return {
      assets,
      liabilities,
      savings:assets.filter(item=>item.typeLabel==='savingAsset'),
      monthTransactions:transactions.filter(item=>inRange(item,currentStart,currentEnd)),
      historyTransactions:transactions.filter(item=>inRange(item,historyStart,historyEnd)),
      previousTransactions:transactions.filter(item=>inRange(item,previousStart,previousEnd)),
      summary,
      previousSummary,
      cashflow:aggregateCashflow(transactions,flowWindow.months)
    };
  });
}
function transactionInput(input){
  const allowed=['expense','income','transfer','lend','borrow','collect','repay'];
  if(!allowed.includes(input.uiType)||!Number.isFinite(Number(input.amount))||Number(input.amount)<=0)throw Object.assign(new Error('Dữ liệu giao dịch không hợp lệ.'),{status:400});
  const type=['expense','lend','repay'].includes(input.uiType)?'withdrawal':['income','borrow','collect'].includes(input.uiType)?'deposit':'transfer',txn={type,date:input.date,amount:String(input.amount),description:String(input.description||'Giao dịch Wallet UI').slice(0,255)};
  const category=String(input.category||'').trim(),subcategory=String(input.subcategory||'').trim();
  if(subcategory&&(!category||!taxonomyByParent.get(category)?.has(subcategory)))throw Object.assign(new Error('Hạng mục con không thuộc hạng mục cha đã chọn.'),{status:400});
  if(input.journalId)txn.transaction_journal_id=String(input.journalId);if(input.sourceId)txn.source_id=String(input.sourceId);else if(input.sourceName)txn.source_name=String(input.sourceName);if(input.destinationId)txn.destination_id=String(input.destinationId);else if(input.destinationName)txn.destination_name=String(input.destinationName);if(category)txn.category_name=category;if(input.budgetId)txn.budget_id=String(input.budgetId);else if(input.budgetId==='')txn.budget_id=null;if(input.billId)txn.bill_id=String(input.billId);else if(input.billId==='')txn.bill_id=null;if(typeof input.notes==='string')txn.notes=input.notes.slice(0,1000);
  const tags=(Array.isArray(input.tags)?input.tags:[]).map(String).map(item=>item.trim()).filter(Boolean).filter(item=>!item.startsWith(SUBCATEGORY_TAG_PREFIX)&&!item.startsWith('wallet-ui:'));
  if(DEBT_UI_TYPES.includes(input.uiType))tags.push(`wallet-ui:${input.uiType}`);if(subcategory)tags.push(`${SUBCATEGORY_TAG_PREFIX}${subcategory}`);if(tags.length)txn.tags=[...new Set(tags)];return txn;
}

async function handleApi(req, res, url) {
  if(req.method==='GET'&&url.pathname==='/api/category-taxonomy')return json(res,200,{data:categoryTaxonomy});
  if(req.method==='POST'&&url.pathname==='/api/refresh'){clearProfileCaches();return json(res,200,{data:{refreshed:true}})}
  if(req.method==='GET'&&url.pathname==='/api/profiles'){const current=selectedProfile(req);return json(res,200,{data:{currentId:current?.id||null,profiles:profiles.map(item=>({id:item.id,name:item.name}))}})}
  if(req.method==='POST'&&url.pathname==='/api/profiles'){const input=await readJsonBody(req),name=String(input.name||'').trim().slice(0,60),newToken=String(input.token||'').trim().replace(/^Bearer\s+/i,'');if(!name||newToken.length<100)throw Object.assign(new Error('Tên kết nối hoặc token Firefly không hợp lệ.'),{status:400});await fireflyWithToken('/accounts?type=asset&limit=1',newToken);const profile={id:crypto.randomUUID(),name,token:newToken};profiles.push(profile);saveProfiles();selectProfileCookie(res,profile.id);return json(res,201,{data:{id:profile.id,name:profile.name}})}
  if(req.method==='POST'&&url.pathname==='/api/profiles/select'){const input=await readJsonBody(req),profile=profiles.find(item=>item.id===String(input.id||''));if(!profile)throw Object.assign(new Error('Không tìm thấy kết nối Firefly.'),{status:404});selectProfileCookie(res,profile.id);return json(res,200,{data:{id:profile.id,name:profile.name}})}
  const profileMatch=url.pathname.match(/^\/api\/profiles\/([^/]+)$/);
  if(profileMatch&&req.method==='PUT'){
    const id=decodeURIComponent(profileMatch[1]),profile=profiles.find(item=>item.id===id),input=await readJsonBody(req),name=String(input.name||'').trim().slice(0,60),newToken=String(input.token||'').trim().replace(/^Bearer\s+/i,'');
    if(!profile)throw Object.assign(new Error('Không tìm thấy kết nối Firefly.'),{status:404});
    if(!name)throw Object.assign(new Error('Tên kết nối không được để trống.'),{status:400});
    if(newToken&&newToken.length<100)throw Object.assign(new Error('Token Firefly không hợp lệ.'),{status:400});
    if(newToken)await fireflyWithToken('/accounts?type=asset&limit=1',newToken);
    profile.name=name;if(newToken)profile.token=newToken;saveProfiles();
    clearProfileCaches(id);if(newToken)categoryTypeCaches.delete(id);
    return json(res,200,{data:{id:profile.id,name:profile.name}});
  }
  const accountMatch=url.pathname.match(/^\/api\/accounts\/(\d+)$/);
  if (accountMatch && req.method === 'PUT') {
    let raw='';for await(const chunk of req)raw+=chunk;const input=JSON.parse(raw||'{}'),id=accountMatch[1],current=await firefly(`/accounts/${id}`),attributes=current.data?.attributes||{};
    const payload={name:String(input.name??attributes.name).trim(),type:attributes.type,active:typeof input.active==='boolean'?input.active:attributes.active};
    if(attributes.account_role)payload.account_role=attributes.account_role;
    if(attributes.currency_code)payload.currency_code=attributes.currency_code;
    if(typeof input.includeNetWorth==='boolean')payload.include_net_worth=input.includeNetWorth;else if(typeof attributes.include_net_worth==='boolean')payload.include_net_worth=attributes.include_net_worth;
    if(input.saving===true){const interest=Number(input.interest),termMonths=Number(input.termMonths);if(!Number.isFinite(interest)||interest<0||![1,3,6,9,12,24].includes(termMonths)||!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate||'')||!/^\d{4}-\d{2}-\d{2}$/.test(input.maturityDate||'')||!String(input.bank||'').trim())throw Object.assign(new Error('Thông tin sổ tiết kiệm không hợp lệ.'),{status:400});payload.interest=String(interest);payload.interest_period='yearly';payload.notes=`[FINWEALTH_SAVING]${JSON.stringify({bank:String(input.bank),termMonths,startDate:input.startDate,maturityDate:input.maturityDate})}`;}
    if(!payload.name)throw Object.assign(new Error('Tên tài khoản không được để trống.'),{status:400});
    const result=await firefly(`/accounts/${id}`,{method:'PUT',body:JSON.stringify(payload)});clearProfileCaches();return json(res,200,{data:account(result.data)});
  }
  if (accountMatch && req.method === 'DELETE') {
    await firefly(`/accounts/${accountMatch[1]}`,{method:'DELETE'});clearProfileCaches();res.writeHead(204);return res.end();
  }
  const settleMatch=url.pathname.match(/^\/api\/accounts\/(\d+)\/settle$/);
  if(settleMatch&&req.method==='POST'){
    const input=await readJsonBody(req),id=settleMatch[1],destinationId=String(input.destinationId||''),interest=Math.round(Number(input.interest)),mode=['early','ontime','late','manual'].includes(input.mode)?input.mode:'manual',note=String(input.note||'').slice(0,500);
    if(!validDate(input.date)||!/^\d+$/.test(destinationId)||destinationId===id||!Number.isFinite(interest)||interest<0)throw Object.assign(new Error('Thông tin tất toán không hợp lệ.'),{status:400});
    const [current,destination]=await Promise.all([firefly(`/accounts/${id}`),firefly(`/accounts/${destinationId}`)]),attributes=current.data?.attributes||{},target=destination.data?.attributes||{};
    if(attributes.account_role!=='savingAsset'||attributes.active===false)throw Object.assign(new Error('Sổ tiết kiệm không tồn tại hoặc đã tất toán.'),{status:400});
    if(target.type!=='asset'||target.active===false)throw Object.assign(new Error('Tài khoản nhận tiền không hợp lệ.'),{status:400});
    const principal=Math.max(0,Number(attributes.current_balance||0)),created=[],post=txn=>firefly('/transactions',{method:'POST',body:JSON.stringify({error_if_duplicate_hash:false,apply_rules:true,fire_webhooks:true,transactions:[txn]})}).then(result=>created.push(result.data?.id));
    const meta={...(account(current.data).savingMeta||{}),settledDate:input.date,settledMode:mode,settledPrincipal:principal,settledInterest:interest,settledTo:target.name},plainNotes=String(attributes.notes||'').replace(/\[FINWEALTH_SAVING\]\{.*\}/s,'').trim();
    try{
      if(principal>0)await post({type:'transfer',date:input.date,amount:String(principal),description:`Tất toán sổ tiết kiệm ${attributes.name}`,source_id:id,destination_id:destinationId});
      if(interest>0)await post({type:'deposit',date:input.date,amount:String(interest),description:`Tất toán tiền lãi từ ${attributes.name}`,source_name:'Thu nhập khác',destination_id:destinationId,category_name:'Lãi tiết kiệm',notes:note});
      const payload={name:attributes.name,type:attributes.type,account_role:attributes.account_role,active:false,notes:[plainNotes,`[FINWEALTH_SAVING]${JSON.stringify(meta)}`].filter(Boolean).join('\n')};if(attributes.currency_code)payload.currency_code=attributes.currency_code;
      await firefly(`/accounts/${id}`,{method:'PUT',body:JSON.stringify(payload)});
    }catch(error){await Promise.allSettled(created.filter(Boolean).map(groupId=>firefly(`/transactions/${groupId}`,{method:'DELETE'})));clearProfileCaches();throw error}
    clearProfileCaches();return json(res,200,{data:{principal,interest,total:principal+interest,destination:target.name}});
  }
  if(req.method==='POST'&&url.pathname==='/api/accounts'){
    let raw='';for await(const chunk of req)raw+=chunk;const input=JSON.parse(raw||'{}'),amount=Number(input.amount),interest=Number(input.interest),termMonths=Number(input.termMonths);
    if(!String(input.name||'').trim()||!Number.isFinite(amount)||amount<0||!Number.isFinite(interest)||interest<0||![1,3,6,9,12,24].includes(termMonths)||!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate||'')||!/^\d{4}-\d{2}-\d{2}$/.test(input.maturityDate||''))throw Object.assign(new Error('Thông tin sổ tiết kiệm không hợp lệ.'),{status:400});
    const sourceId=String(input.sourceId||'');
    if(sourceId){const source=/^\d+$/.test(sourceId)?(await firefly(`/accounts/${sourceId}`)).data?.attributes||{}:{};if(source.type!=='asset'||source.active===false||source.account_role==='savingAsset')throw Object.assign(new Error('Tài khoản nguồn không hợp lệ.'),{status:400})}
    const meta={bank:String(input.bank||''),termMonths,maturityDate:input.maturityDate,startDate:input.startDate};
    // Có ví nguồn thì tiền gốc vào sổ bằng chuyển khoản (trừ ví), không thì ghi làm số dư đầu kỳ như sổ mở từ trước.
    const payload={name:String(input.name).trim(),type:'asset',account_role:'savingAsset',currency_code:'VND',active:true,include_net_worth:true,...(sourceId?{}:{opening_balance:String(amount),opening_balance_date:input.startDate}),interest:String(interest),interest_period:'yearly',notes:`[FINWEALTH_SAVING]${JSON.stringify(meta)}`};
    const result=await firefly('/accounts',{method:'POST',body:JSON.stringify(payload)});
    if(sourceId&&amount>0){try{await firefly('/transactions',{method:'POST',body:JSON.stringify({error_if_duplicate_hash:false,apply_rules:true,fire_webhooks:true,transactions:[{type:'transfer',date:input.startDate,amount:String(amount),description:`Gửi tiết kiệm ${payload.name}`,source_id:sourceId,destination_id:String(result.data.id)}]})})}catch(error){await firefly(`/accounts/${result.data.id}`,{method:'DELETE'}).catch(()=>{});clearProfileCaches();throw error}}
    clearProfileCaches();return json(res,201,{data:account(result.data)});
  }
  if (req.method === 'GET' && url.pathname === '/api/accounts') {
    const requested = url.searchParams.get('type');
    const data=await getAccounts(requested);
    return json(res,200,{data});
  }
  if (req.method === 'GET' && url.pathname === '/api/categories') {
    const cacheKey=profileKey(),categoryCache=categoryCaches.get(cacheKey);if(categoryCache&&categoryCache.expires>Date.now())return json(res,200,{data:categoryCache.data});
    // Cùng khoảng 12 tháng với dashboard nên thường dùng lại được giao dịch đã cache.
    const window=monthWindow(todayLocal().slice(0,7),12);
    const [categoryItems,transactions,longTermTypes]=await Promise.all([
      allPages('/categories'),
      getTransactions(window.start,window.end),
      categoryTypes()
    ]);
    const usage={expense:new Map(),income:new Map()};
    for(const item of transactions){if(isDebtMovement(item))continue;const type=item.type==='withdrawal'?'expense':item.type==='deposit'?'income':null,name=item.category;if(type&&name)usage[type].set(name,(usage[type].get(name)||0)+1)}
    const data=categoryItems.map(item=>{
      const attributes=item.attributes||{},known=longTermTypes.get(String(item.id))||[],hasExpense=known.includes('expense')||usage.expense.has(attributes.name),hasIncome=known.includes('income')||usage.income.has(attributes.name);
      return {
        id:item.id,
        name:attributes.name||'',
        notes:attributes.notes||null,
        types:hasExpense||hasIncome?[...(hasExpense?['expense']:[]),...(hasIncome?['income']:[])]:['expense','income'],
        usage:{expense:usage.expense.get(attributes.name)||0,income:usage.income.get(attributes.name)||0}
      };
    }).filter(item=>item.name);
    categoryCaches.set(cacheKey,{data,expires:Date.now()+5*60*1000});
    return json(res,200,{data});
  }
  if(req.method==='GET'&&url.pathname==='/api/budgets'){
    const requested=url.searchParams.get('month'),month=validMonth(requested)?requested:todayLocal().slice(0,7);
    return json(res,200,{data:await getBudgets(month)});
  }
  if(req.method==='POST'&&url.pathname==='/api/budgets'){
    const input=await readJsonBody(req),name=String(input.name||'').trim().slice(0,100);
    if(!name)throw Object.assign(new Error('Tên ngân sách không được để trống.'),{status:400});
    const result=await firefly('/budgets',{method:'POST',body:JSON.stringify({name,active:true})});
    clearProfileCaches();return json(res,201,{data:{id:result.data?.id,name}});
  }
  const budgetMatch=url.pathname.match(/^\/api\/budgets\/(\d+)$/);
  if(budgetMatch&&req.method==='PUT'){
    const input=await readJsonBody(req),name=String(input.name||'').trim().slice(0,100);
    if(!name)throw Object.assign(new Error('Tên ngân sách không được để trống.'),{status:400});
    const payload={name};if(typeof input.active==='boolean')payload.active=input.active;
    const result=await firefly(`/budgets/${budgetMatch[1]}`,{method:'PUT',body:JSON.stringify(payload)});
    clearProfileCaches();return json(res,200,{data:{id:result.data?.id,name}});
  }
  if(budgetMatch&&req.method==='DELETE'){
    await firefly(`/budgets/${budgetMatch[1]}`,{method:'DELETE'});clearProfileCaches();res.writeHead(204);return res.end();
  }
  const budgetLimitMatch=url.pathname.match(/^\/api\/budgets\/(\d+)\/limit$/);
  if(budgetLimitMatch&&req.method==='PUT'){
    const budgetId=budgetLimitMatch[1],input=await readJsonBody(req),amount=Number(input.amount);
    const month=validMonth(input.month)?input.month:todayLocal().slice(0,7),start=`${month}-01`,end=monthEnd(month);
    if(!Number.isFinite(amount)||amount<0)throw Object.assign(new Error('Hạn mức không hợp lệ.'),{status:400});
    const existing=(await firefly(`/budgets/${budgetId}/limits?start=${start}&end=${end}`)).data||[];
    const current=existing.find(item=>String(item.attributes?.budget_id)===String(budgetId))||existing[0]||null;
    if(amount===0){if(current)await firefly(`/budgets/${budgetId}/limits/${current.id}`,{method:'DELETE'});clearProfileCaches();return json(res,200,{data:{budgetId,amount:0}})}
    const body=JSON.stringify({start,end,amount:String(amount)});
    const result=current
      ?await firefly(`/budgets/${budgetId}/limits/${current.id}`,{method:'PUT',body})
      :await firefly(`/budgets/${budgetId}/limits`,{method:'POST',body});
    clearProfileCaches();return json(res,200,{data:{budgetId,limitId:result.data?.id,amount}});
  }
  if(req.method==='GET'&&url.pathname==='/api/bills'){
    const requested=url.searchParams.get('month'),month=validMonth(requested)?requested:todayLocal().slice(0,7);
    return json(res,200,{data:await getBills(month)});
  }
  if(req.method==='POST'&&url.pathname==='/api/bills'){
    const result=await firefly('/bills',{method:'POST',body:JSON.stringify(billInput(await readJsonBody(req)))});
    clearProfileCaches();return json(res,201,{data:{id:result.data?.id}});
  }
  const billMatch=url.pathname.match(/^\/api\/bills\/(\d+)$/);
  if(billMatch&&req.method==='PUT'){
    const result=await firefly(`/bills/${billMatch[1]}`,{method:'PUT',body:JSON.stringify(billInput(await readJsonBody(req)))});
    clearProfileCaches();return json(res,200,{data:{id:result.data?.id}});
  }
  if(billMatch&&req.method==='DELETE'){
    await firefly(`/bills/${billMatch[1]}`,{method:'DELETE'});clearProfileCaches();res.writeHead(204);return res.end();
  }
  if(req.method==='GET'&&url.pathname==='/api/search'){
    const query=String(url.searchParams.get('query')||'').trim().slice(0,200);
    if(query.length<2)throw Object.assign(new Error('Từ khóa tìm kiếm phải có ít nhất 2 ký tự.'),{status:400});
    const page=Math.min(200,Math.max(1,Number(url.searchParams.get('page'))||1));
    const result=await cached(`search:${query}:${page}`,15_000,()=>firefly(`/search/transactions?query=${encodeURIComponent(query)}&limit=50&page=${page}`));
    const groups=result.data||[],pagination=result.meta?.pagination||{};
    const data=groups.flatMap(group=>(group.attributes.transactions||[]).map(item=>transaction(group,item)));
    return json(res,200,{data,meta:{query,total:Number(pagination.total||data.length),page:Number(pagination.current_page||page),pages:Number(pagination.total_pages||1)}});
  }
  if (req.method === 'GET' && url.pathname === '/api/debt-report') {
    const requested=url.searchParams.get('period'),period=['all','year','12m'].includes(requested)?requested:'all',cacheKey=`${profileKey()}:${period}`,cached=debtReportCaches.get(cacheKey),refresh=url.searchParams.get('refresh')==='1';
    if(!refresh&&cached&&cached.expires>Date.now())return json(res,200,{data:cached.data});
    const end=todayLocal(),startDate=new Date(`${end}T00:00:00Z`);
    if(period==='year')startDate.setUTCMonth(0,1);else if(period==='12m')startDate.setUTCFullYear(startDate.getUTCFullYear()-1);
    const start=period==='all'?'2000-01-01':startDate.toISOString().slice(0,10);
    const accounts=(await getAccounts('liabilities')).filter(item=>item.active),stats=new Map(accounts.map(item=>[String(item.id),{issued:0,settled:0}])),accountsById=new Map(accounts.map(item=>[String(item.id),item]));
    // Chỉ tải giao dịch của các tài khoản nợ (song song) thay vì toàn bộ lịch sử; bỏ trùng khi giao dịch nằm giữa hai tài khoản nợ.
    const seenJournals=new Set(),transactions=(await Promise.all(accounts.map(item=>getTransactions(start,end,item.id)))).flat().filter(item=>!seenJournals.has(item.journalId)&&seenJournals.add(item.journalId));
    // Xếp theo dấu số dư thực tế (dương: người khác nợ mình, âm: mình nợ) thay vì chiều lúc tạo tài khoản,
    // vì một tài khoản có thể đổi chiều, vd. thu hết khoản cho vay rồi đi vay lại từ cùng tài khoản.
    const side=item=>{const balance=Number(item.balance)||0;return balance>0?'credit':balance<0?'debit':item.liabilityDirection};
    for(const transaction of transactions){
      const amount=Number(transaction.amount)||0,source=accountsById.get(String(transaction.sourceId)),destination=accountsById.get(String(transaction.destinationId));
      if(source){const item=stats.get(String(source.id));if(side(source)==='credit')item.settled+=amount;else item.issued+=amount}
      if(destination){const item=stats.get(String(destination.id));if(side(destination)==='credit')item.issued+=amount;else item.settled+=amount}
    }
    const build=direction=>{const rows=accounts.filter(item=>side(item)===direction).map(item=>({id:item.id,name:item.name,balance:Math.abs(Number(item.balance)||0),active:item.active,...stats.get(String(item.id))})).sort((a,b)=>b.balance-a.balance),outstanding=rows.reduce((sum,item)=>sum+item.balance,0),settled=rows.reduce((sum,item)=>sum+item.settled,0),issued=rows.reduce((sum,item)=>sum+item.issued,0),total=Math.max(outstanding+settled,issued);return {rows,outstanding,settled,issued,total,progress:total>0?Math.min(100,settled/total*100):0}};
    const data={period,start,end,lending:build('credit'),owing:build('debit')};debtReportCaches.set(cacheKey,{data,expires:Date.now()+5*60*1000});return json(res,200,{data});
  }
  if (req.method === 'GET' && url.pathname === '/api/dashboard') {
    const today=todayLocal(),month=validMonth(url.searchParams.get('month'))?url.searchParams.get('month'):today.slice(0,7),historyEnd=validDate(url.searchParams.get('historyEnd'))?url.searchParams.get('historyEnd'):today;
    const defaultStart=new Date(`${historyEnd}T00:00:00Z`);defaultStart.setUTCDate(defaultStart.getUTCDate()-29);
    const historyStart=validDate(url.searchParams.get('historyStart'))?url.searchParams.get('historyStart'):defaultStart.toISOString().slice(0,10);
    if(historyStart>historyEnd)throw Object.assign(new Error('Khoảng lịch sử không hợp lệ.'),{status:400});
    return json(res,200,{data:await getDashboard(month,historyStart,historyEnd)});
  }
  if (req.method === 'GET' && url.pathname === '/api/summary') {
    const requested=url.searchParams.get('month'),month=validMonth(requested)?requested:todayLocal().slice(0,7);
    return json(res,200,{data:await getSummary(month)});
  }
  if (req.method === 'GET' && url.pathname === '/api/transactions') {
    const requestedStart=url.searchParams.get('start'), requestedEnd=url.searchParams.get('end'), month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month')||'') ? url.searchParams.get('month') : todayLocal().slice(0,7);
    const monthEnd = new Date(`${month}-01T00:00:00Z`); monthEnd.setUTCMonth(monthEnd.getUTCMonth()+1); monthEnd.setUTCDate(0);
    const start=/^\d{4}-\d{2}-\d{2}$/.test(requestedStart||'')?requestedStart:`${month}-01`, end=/^\d{4}-\d{2}-\d{2}$/.test(requestedEnd||'')?requestedEnd:monthEnd.toISOString().slice(0,10);
    const accountId=/^\d+$/.test(url.searchParams.get('accountId')||'')?url.searchParams.get('accountId'):null;
    const data=await getTransactions(start,end,accountId);
    return json(res,200,{data});
  }
  if (req.method === 'GET' && url.pathname === '/api/cashflow') {
    const requested=url.searchParams.get('end'), endMonth=/^\d{4}-\d{2}$/.test(requested||'')?requested:todayLocal().slice(0,7);
    const count=Math.min(12,Math.max(1,Number(url.searchParams.get('months'))||12));
    return json(res,200,{data:await getCashflow(endMonth,count)});
  }
  if (req.method === 'POST' && url.pathname === '/api/transactions') {
    let raw=''; for await (const chunk of req) { raw+=chunk; if(raw.length>1e6) throw Object.assign(new Error('Dữ liệu quá lớn.'),{status:413}); }
    const input=JSON.parse(raw||'{}'),txn=transactionInput(input);
    const result=await firefly('/transactions',{method:'POST',body:JSON.stringify({error_if_duplicate_hash:false,apply_rules:true,fire_webhooks:true,transactions:[txn]})});
    clearProfileCaches();
    return json(res,201,{data:{id:result.data?.id}});
  }
  const transactionMatch=url.pathname.match(/^\/api\/transactions\/(\d+)$/);
  if(transactionMatch&&req.method==='PUT'){let raw='';for await(const chunk of req)raw+=chunk;const input=JSON.parse(raw||'{}'),txn=transactionInput(input),result=await firefly(`/transactions/${transactionMatch[1]}`,{method:'PUT',body:JSON.stringify({apply_rules:true,fire_webhooks:true,transactions:[txn]})});clearProfileCaches();return json(res,200,{data:{id:result.data?.id}})}
  if(transactionMatch&&req.method==='DELETE'){await firefly(`/transactions/${transactionMatch[1]}`,{method:'DELETE'});clearProfileCaches();res.writeHead(204);return res.end()}
  json(res,404,{message:'API không tồn tại.'});
}
// Chỉ phục vụ khi truy cập bằng tên máy cục bộ (chặn DNS rebinding) và chỉ nhận lệnh ghi do chính trang này gửi (chặn CSRF).
const allowedHosts=new Set((process.env.ALLOWED_HOSTS||'localhost,127.0.0.1,[::1]').split(',').map(item=>item.trim().toLowerCase()).filter(Boolean));
function foreignRequestReason(req){
  const host=String(req.headers.host||'').toLowerCase();
  if(!allowedHosts.has(host.replace(/:\d+$/,'')))return 'Host không được phép.';
  if(['GET','HEAD'].includes(req.method))return null;
  if(req.headers.origin){let originHost='';try{originHost=new URL(req.headers.origin).host.toLowerCase()}catch{}if(originHost!==host)return 'Nguồn yêu cầu không hợp lệ.'}
  if(String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase()!=='application/json')return 'Yêu cầu ghi phải gửi dạng JSON.';
  return null;
}
function serve(res, pathname) {
  const relative=pathname==='/'?'index.html':decodeURIComponent(pathname).replace(/^\/+/, '');
  const file=path.resolve(root,relative);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()) return json(res,404,{message:'Không tìm thấy.'});
  const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache, must-revalidate','Pragma':'no-cache'}); fs.createReadStream(file).pipe(res);
}
http.createServer((req,res)=>{const rejected=foreignRequestReason(req);if(rejected)return json(res,403,{message:rejected});const url=new URL(req.url,'http://localhost'),profile=selectedProfile(req);requestContext.run({profileId:profile?.id||'none',token:profile?.token||defaultToken},async()=>{try{if(url.pathname.startsWith('/api/'))await handleApi(req,res,url);else serve(res,url.pathname)}catch(error){console.error(error.message);json(res,error.status||500,{message:error instanceof SyntaxError?'JSON không hợp lệ.':error.message})}})}).listen(port,()=>{
  console.log(`Wallet UI listening on :${port}`);
  // Tải trước loại hạng mục để lần mở "Thêm ghi chép" đầu tiên không phải chờ.
  for(const profile of profiles)requestContext.run({profileId:profile.id,token:profile.token},()=>categoryTypes()?.catch(error=>console.error(`Không tải trước được loại hạng mục (${profile.name}): ${error.message}`)));
});
