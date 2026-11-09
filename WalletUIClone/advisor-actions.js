// Quyền NHẬP LIỆU của cố vấn: agent chỉ ĐỀ XUẤT (propose_*), không ghi. Đề xuất được giữ trong bộ nhớ của server tới khi chính người dùng bấm "Ghi vào sổ" trên giao diện;
// khi đó server gửi các yêu cầu ghi tới API của app bằng phiên đăng nhập của người đó, nên mọi quy tắc phân quyền ghi (nhóm tổng hợp chỉ xem, hồ sơ thành viên khác chỉ xem,
// bảo hiểm chỉ chủ tài khoản...) vẫn do server.js quyết định. Agent không tự chọn đường dẫn: đường dẫn và nội dung ghi do code ở đây dựng từ dữ liệu đã kiểm.
const crypto=require('crypto');
const cardLib=require('./card');
const {ReaderError,plain,maskIdentifiers}=require('./advisor-reader');

const TTL_MS=6*3600_000,MAX_ITEMS=60,MAX_PENDING_PER_USER=20;
const UI_TYPES=['expense','income','transfer','lend','borrow','collect','repay'];
const TYPE_LABEL={expense:'Chi',income:'Thu',transfer:'Chuyển khoản',lend:'Cho vay',borrow:'Đi vay',collect:'Thu nợ',repay:'Trả nợ'};
const FIRE_TYPE={expense:'withdrawal',lend:'withdrawal',repay:'withdrawal',income:'deposit',borrow:'deposit',collect:'deposit',transfer:'transfer'};
const bad=(message,code='bad_input')=>new ReaderError(message,400,code);
const money=value=>`${Math.round(Number(value)||0).toLocaleString('vi-VN')} đ`;
const day=value=>String(value||'').slice(0,10);
const clip=(value,max)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);
const isDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))&&!Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const addDays=(date,days)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);

// ---- Kho đề xuất (bộ nhớ, tự hết hạn; mất khi khởi động lại, người dùng chỉ cần hỏi lại) ----
function createProposalStore(){
  const map=new Map();
  const sweep=()=>{const now=Date.now();for(const [id,proposal] of map)if(now-proposal.createdAt>TTL_MS)map.delete(id)};
  return {
    add(proposal){
      sweep();
      const mine=[...map.values()].filter(item=>item.email===proposal.email&&item.status==='pending').sort((a,b)=>a.createdAt-b.createdAt);
      while(mine.length>=MAX_PENDING_PER_USER)map.delete(mine.shift().id);
      const id=crypto.randomUUID();map.set(id,{...proposal,id,createdAt:Date.now(),status:'pending'});return id;
    },
    get(id,email){sweep();const proposal=map.get(String(id));return proposal&&proposal.email===email?proposal:null},
    drop(id){map.delete(String(id))}
  };
}
// Bản gửi cho trình duyệt: không kèm nội dung yêu cầu ghi.
const publicView=proposal=>({id:proposal.id,kind:proposal.kind,title:proposal.title,scope:proposal.scopeName,warnings:proposal.warnings||[],findings:proposal.findings||[],items:proposal.items.map((item,index)=>({index,label:item.label,detail:item.detail||'',amount:item.amount??null,checked:item.checked!==false,duplicate:item.duplicate||null,flags:item.flags||[]}))});

// ---- Tiện ích chung ----
// Hồ sơ đích phải ghi được: không phải nhóm tổng hợp, không phải hồ sơ của thành viên khác chỉ xem.
async function writableScope(reader,requested){
  const id=await reader.resolveScope(requested),found=(await reader.scopes()).list.find(item=>item.id===id);
  if(!found||found.kind==='group'||found.readOnly)throw new ReaderError(`Đang chọn "${found?.name||requested}" ở chế độ chỉ xem (nhóm tổng hợp hoặc hồ sơ thành viên khác), không ghi được. Hãy chuyển sang hồ sơ cụ thể của bạn rồi hỏi lại.`,403,'read_only_scope');
  return found;
}
const apiError=error=>error instanceof ReaderError?error:Object.assign(new ReaderError(error.message,error.status||400,'bad_input'));
const resolveByName=(list,ref,label)=>{
  const text=String(ref??'').trim();
  if(!text)return null;
  const byId=list.find(item=>String(item.id)===text);if(byId)return byId;
  const exact=list.filter(item=>plain(item.name)===plain(text));if(exact.length===1)return exact[0];
  const part=list.filter(item=>plain(item.name).includes(plain(text)));if(part.length===1)return part[0];
  throw bad(part.length||exact.length?`${label} "${text}" khớp nhiều dòng: ${(exact.length?exact:part).slice(0,6).map(item=>`#${item.id} ${maskIdentifiers(item.name)}`).join(' | ')}. Dùng id.`:`Không có ${label.toLowerCase()} "${text}". Xem danh sách bằng get_accounts.`);
};

// ---- Đề xuất ghi giao dịch ----
async function proposeTransactions({reader,today,input,email}){
  const scope=await writableScope(reader,input.scope);
  const entries=Array.isArray(input.entries)?input.entries:[];
  if(!entries.length)throw bad('Danh sách entries trống.');
  if(entries.length>MAX_ITEMS)throw bad(`Tối đa ${MAX_ITEMS} khoản mỗi đề xuất; hãy chia nhỏ.`);
  const [assets,liabilities,categories,taxonomy]=await Promise.all([reader.get('/api/accounts',{},scope.id),reader.get('/api/accounts',{type:'liabilities'},scope.id),reader.get('/api/categories',{},scope.id),reader.get('/api/category-taxonomy',{},scope.id)]);
  const assetList=assets.filter(item=>item.active!==false),debtList=liabilities.filter(item=>item.active!==false);
  // Hạng mục chuyển vốn (Chuyển nội bộ, Góp vốn...) chỉ làm bằng nút riêng của app: không cho ghi bằng đề xuất thông thường.
  const capital=new Set([...categories.filter(item=>item.capital).map(item=>plain(item.name)),'chuyen noi bo','gop von']);
  const categoryNames=[...new Set([...categories.map(item=>item.name),...(taxonomy.categories||[]).map(item=>item.name)])].filter(name=>!capital.has(plain(name)));
  const children=new Map((taxonomy.categories||[]).map(item=>[plain(item.name),new Set((item.children||[]).map(child=>child.name))]));
  const dates=entries.map(entry=>String(entry?.date||'')).filter(isDay).sort();
  const existing=dates.length?await reader.get('/api/transactions',{start:addDays(dates[0],-1),end:addDays(dates.at(-1),1)},scope.id):[];
  const items=[],seen=new Map(),warnings=[];
  entries.forEach((entry,index)=>{
    const at=`Khoản ${index+1}`,uiType=String(entry?.uiType||'');
    if(!UI_TYPES.includes(uiType))throw bad(`${at}: uiType phải là một trong ${UI_TYPES.join(', ')}.`);
    const date=String(entry.date||'');if(!isDay(date))throw bad(`${at}: ngày không hợp lệ (cần YYYY-MM-DD).`);
    if(date>today)throw bad(`${at}: ngày ${date} ở tương lai.`);
    const amount=Math.round(Number(entry.amount));if(!Number.isFinite(amount)||amount<=0||amount>1e12)throw bad(`${at}: số tiền phải là số nguyên dương (VND).`);
    const description=clip(entry.description,255)||`Giao dịch ${TYPE_LABEL[uiType].toLowerCase()}`;
    // Tài khoản nguồn/đích theo loại giao dịch (giống màn hình ghi chép của app).
    const wantsAsset={expense:'source',income:'destination',transfer:'both',lend:'source',borrow:'destination',collect:'destination',repay:'source'}[uiType];
    const wantsDebt={lend:'destination',borrow:'source',collect:'source',repay:'destination'}[uiType];
    let source=null,destination=null;
    const asset=(ref,label)=>{const found=resolveByName(assetList,ref,label);if(!found)throw bad(`${at}: thiếu ${label.toLowerCase()}.`);return found};
    const debt=(ref,label)=>{const found=resolveByName(debtList,ref,label);if(!found)throw bad(`${at}: thiếu ${label.toLowerCase()}.`);return found};
    if(uiType==='expense')source=asset(entry.source,'Tài khoản nguồn');
    else if(uiType==='income')destination=asset(entry.destination,'Tài khoản nhận');
    else if(uiType==='transfer'){source=asset(entry.source,'Tài khoản nguồn');destination=asset(entry.destination,'Tài khoản đích');if(String(source.id)===String(destination.id))throw bad(`${at}: nguồn và đích trùng nhau.`)}
    else{
      if(wantsAsset==='source')source=asset(entry.source,'Tài khoản nguồn');else destination=asset(entry.destination,'Tài khoản nhận');
      if(wantsDebt==='destination')destination=debt(entry.destination,'Khoản nợ');else source=debt(entry.source,'Khoản nợ');
    }
    let category='',subcategory='';
    if(['expense','income'].includes(uiType)&&clip(entry.category,80)){
      if(capital.has(plain(entry.category)))throw bad(`${at}: hạng mục "${clip(entry.category,40)}" dành cho chuyển nội bộ/góp vốn: hãy dùng nút "Chuyển nội bộ" hoặc "Góp vốn" của app, không ghi bằng đề xuất này.`);
      category=categoryNames.find(name=>plain(name)===plain(entry.category))||'';
      if(!category)throw bad(`${at}: hạng mục "${clip(entry.category,40)}" không có sẵn. Chọn một trong get_categories (không tạo hạng mục mới).`);
      if(clip(entry.subcategory,80)){
        subcategory=[...(children.get(plain(category))||[])].find(name=>plain(name)===plain(entry.subcategory))||'';
        if(!subcategory)throw bad(`${at}: hạng mục con "${clip(entry.subcategory,40)}" không thuộc "${category}".`);
      }
    }
    // Nghi trùng: cùng ngày, cùng số tiền, cùng loại (và cùng tài khoản nếu sổ ghi rõ).
    const kind=FIRE_TYPE[uiType],duplicate=existing.find(row=>day(row.date)===date&&Math.round(Number(row.amount))===amount&&row.type===kind&&(!source||!row.sourceId||String(row.sourceId)===String(source.id))&&(!destination||!row.destinationId||String(row.destinationId)===String(destination.id)));
    const signature=`${date}|${amount}|${uiType}|${source?.id||''}|${destination?.id||''}`;
    const repeated=seen.get(signature);seen.set(signature,(repeated||0)+1);
    const flags=[];
    if(duplicate)flags.push(`Có thể trùng giao dịch #${duplicate.id} "${clip(duplicate.description,40)}" đã có trong sổ`);
    if(repeated)flags.push('Giống hệt một khoản khác trong đề xuất này');
    const route=[source?maskIdentifiers(source.name):(uiType==='income'?'Thu nhập khác':''),destination?maskIdentifiers(destination.name):(uiType==='expense'?'chi tiêu khác':'')].filter(Boolean).join(' → ');
    items.push({
      label:`${date} · ${TYPE_LABEL[uiType]} ${money(amount)} · ${description}`,detail:[category&&(subcategory?`${category} › ${subcategory}`:category),route].filter(Boolean).join(' · '),amount,flags,
      checked:!duplicate&&!repeated,duplicate:duplicate?{id:duplicate.id,description:clip(duplicate.description,60)}:null,
      action:{path:'/api/transactions',body:{uiType,amount,date,description,category:category||null,subcategory:subcategory||null,sourceId:source?String(source.id):'',destinationId:destination?String(destination.id):'',sourceName:uiType==='income'?'Thu nhập khác':'',destinationName:uiType==='expense'?'chi tiêu khác':'',tags:[],notes:clip(entry.note,200),origin:'ai'}}
    });
  });
  const flagged=items.filter(item=>!item.checked).length;
  if(flagged)warnings.push(`${flagged} khoản nghi trùng đã được bỏ chọn sẵn; người dùng quyết định.`);
  const proposal={email,kind:'transactions',title:`Ghi ${items.length} giao dịch vào "${scope.name}"`,scopeId:scope.id,scopeName:scope.name,items,warnings};
  return {proposal,text:`Đã lập đề xuất ghi ${items.length} giao dịch (tổng ${money(items.reduce((total,item)=>total+item.amount,0))}) vào hồ sơ "${scope.name}". ${flagged?`${flagged} khoản nghi trùng sổ nên bỏ chọn sẵn: ${items.filter(item=>item.flags.length).map(item=>`${item.label} (${item.flags[0]})`).join('; ')}. `:''}Chưa ghi gì: người dùng phải xem bảng đề xuất và bấm "Ghi vào sổ".`};
}

// ---- Sao kê thẻ tín dụng ----
async function locateCard({reader,scope,statement,ref}){
  const data=await reader.get('/api/cards',{},scope.id),cards=(data.cards||[]).filter(card=>card.active!==false);
  const text=String(ref??'').trim();
  let pick=text?cards.filter(card=>String(card.id)===text||plain(card.name).includes(plain(text))||card.meta?.ref?.last4===text||card.meta?.ref?.accountNo===text):[];
  if(!pick.length&&!text){
    pick=cards.filter(card=>(statement.accountNo&&card.meta?.ref?.accountNo===statement.accountNo)||(statement.last4&&card.meta?.ref?.last4===statement.last4));
    if(!pick.length&&cards.length===1)pick=cards;
  }
  if(pick.length!==1)throw bad(pick.length?`Có ${pick.length} thẻ phù hợp: ${pick.map(card=>`#${card.id} ${card.name}`).join('; ')}. Truyền card là id.`:`Không xác định được thẻ trong hồ sơ "${scope.name}". Thẻ đang có: ${cards.map(card=>`#${card.id} ${card.name}${card.configured?'':' (chưa thiết lập)'}`).join('; ')||'(chưa có thẻ nào)'}. Truyền card là id hoặc tên thẻ.`);
  return pick[0];
}
async function auditCardStatement({reader,today,input}){
  const scope=await reader.resolveScope(input.scope).then(async id=>(await reader.scopes()).list.find(item=>item.id===id));
  let parsed;try{parsed=cardLib.statementInput(input,today)}catch(error){throw apiError(error)}
  const card=await locateCard({reader,scope,statement:parsed.statement,ref:input.card});
  const result=await reader.post(`/api/cards/${card.id}/audit`,{statement:parsed.statement},scope.id);
  return {scope,card,parsed,result};
}
const cardFindings=audit=>(audit.findings||[]).map(item=>({level:item.level,text:item.text}));
async function proposeCardStatement({reader,today,input,email}){
  const scope=await writableScope(reader,input.scope);
  let parsed;try{parsed=cardLib.statementInput(input,today)}catch(error){throw apiError(error)}
  if(parsed.warnings.length&&!input.acknowledge_mismatch)throw bad(`Số liệu đọc từ sao kê chưa khớp: ${parsed.warnings.join(' ')} Hãy đọc lại tài liệu và sửa số cho đúng. Chỉ khi chắc chắn số trên sao kê đúng như vậy mới gọi lại với acknowledge_mismatch=true.`,'mismatch');
  const {statement}=parsed,card=await locateCard({reader,scope,statement,ref:input.card});
  if(!card.configured)throw bad(`Thẻ "${card.name}" chưa được thiết lập trong app. Hãy thiết lập ở Tài khoản › Thẻ tín dụng (ngày chốt, hạn mức...) rồi đính kèm lại sao kê.`,'card_not_configured');
  const {audit}=await reader.post(`/api/cards/${card.id}/audit`,{statement},scope.id);
  const items=[],stamp=`sao kê ${statement.statementDate.slice(5,7)}/${statement.statementDate.slice(0,4)}`;
  items.push({label:`Lưu sao kê thực tế ngày chốt ${statement.statementDate}`,detail:`Dư nợ cuối kỳ ${money(statement.endBalance)}${statement.minPayment!==undefined?` · thanh toán tối thiểu ${money(statement.minPayment)}`:''}${statement.dueDate?` · hạn ${statement.dueDate}`:''}`,amount:statement.endBalance,checked:true,action:{path:`/api/cards/${card.id}/statement`,body:{close:statement.statementDate,amount:statement.endBalance,minDue:statement.minPayment??''}}});
  const points=statement.points||{};
  if(points.available!==undefined)items.push({label:`Lưu mốc điểm thưởng ngày ${points.date||statement.statementDate}`,detail:`Còn ${points.available.toLocaleString('vi-VN')} điểm${points.expiring?` · ${points.expiring.toLocaleString('vi-VN')} điểm sắp hết hạn`:''}`,checked:true,action:{path:`/api/cards/${card.id}/points`,body:{date:points.date||statement.statementDate,value:points.available,expiring:points.expiring??''}}});
  for(const line of (audit.fees||[]).filter(item=>item.status==='missing')){
    const kind=/thường niên/i.test(line.description)?'annualFee':/phạt|chậm|lãi/i.test(line.description)?'penalty':'otherFee',date=line.postDate||line.date;
    if(date>today)continue;
    items.push({label:`Ghi phí còn thiếu trong sổ: ${clip(line.description,60)}`,detail:`${date} · ${money(line.amount)} · thẻ ${card.name}`,amount:line.amount,checked:true,action:{path:`/api/cards/${card.id}/entry`,body:{kind,date,amount:line.amount,note:`${clip(line.description,200)} (${stamp})`}}});
  }
  const findings=cardFindings(audit);
  const proposal={email,kind:'card_statement',title:`Cập nhật thẻ ${card.name} theo sao kê ${statement.statementDate}`,scopeId:scope.id,scopeName:scope.name,items,findings,warnings:parsed.warnings};
  return {proposal,text:`Đã lập đề xuất cập nhật thẻ "${card.name}" gồm ${items.length} mục (lưu sao kê${points.available!==undefined?', mốc điểm':''}${items.length>1+(points.available!==undefined?1:0)?`, ${items.length-1-(points.available!==undefined?1:0)} khoản phí còn thiếu`:''}). Kết quả đối chiếu với sổ: ${findings.slice(0,12).map(item=>`[${item.level}] ${item.text}`).join(' | ')||'không có phát hiện'}. Chưa ghi gì: người dùng phải bấm "Ghi vào sổ". Khoản chi thiếu khác (không phải phí) cần propose_transactions nếu người dùng đồng ý.`};
}

// ---- Bảo hiểm ----
async function findContract(reader,scope,ref,{kind}={}){
  const data=await reader.get('/api/insurance',{},scope.id),list=(data.contracts||[]).filter(item=>!kind||item.kind===kind),text=String(ref??'').trim();
  if(!text)throw bad('Thiếu hợp đồng (id, số hợp đồng hoặc tên người được bảo hiểm).');
  const hit=list.find(item=>String(item.id)===text||(item.policyNo&&item.policyNo===text));if(hit)return hit;
  const part=list.filter(item=>plain(item.insured).includes(plain(text))||plain(item.name).includes(plain(text)));
  if(part.length!==1)throw bad(part.length?`"${text}" khớp nhiều hợp đồng: ${part.map(item=>`#${item.id} ${item.name} (${item.insured})`).join('; ')}. Dùng id.`:`Không thấy hợp đồng "${text}"${kind?` loại ${kind}`:''} trong phạm vi được xem.`);
  return part[0];
}
async function proposeInsuranceValue({reader,input,email}){
  const scope=await writableScope(reader,input.scope),contract=await findContract(reader,scope,input.contract);
  const {contract:_,scope:__,acknowledge_mismatch:___,...fields}=input;
  const body=Object.fromEntries(Object.entries(fields).filter(([,value])=>value!==undefined&&value!==null&&value!==''));
  let preview;try{preview=await reader.post(`/api/insurance/contracts/${contract.id}/values/preview`,body,scope.id)}catch(error){throw apiError(error)}
  const checks=(preview.audit?.checks||[]).map(item=>({level:item.level,text:item.text}));
  const row=preview.row,items=[{label:`Lưu sao kê giá trị ngày ${row.asOf} cho "${clip(contract.name,60)}"`,detail:`Giá trị tài khoản ${money(row.value)}${row.opening!=null?` · đầu kỳ ${money(row.opening)}`:''}${row.premium!=null?` · phí đóng ${money(row.premium)}`:''}${preview.replaces?' · ghi đè sao kê cùng ngày':''}`,amount:row.value,checked:true,flags:checks.filter(item=>['danger','warn'].includes(item.level)).map(item=>item.text),action:{path:`/api/insurance/contracts/${contract.id}/values`,body}}];
  const proposal={email,kind:'insurance_value',title:`Sao kê bảo hiểm ${row.asOf}: ${clip(contract.name,50)}`,scopeId:scope.id,scopeName:scope.name,items,findings:checks,warnings:[]};
  return {proposal,text:`Đã lập đề xuất lưu sao kê giá trị ngày ${row.asOf} cho hợp đồng #${contract.id}. Đối chiếu với điều khoản: ${checks.map(item=>`[${item.level}] ${item.text}`).join(' | ')||'không có phát hiện'}. Chưa lưu: người dùng phải bấm "Ghi vào sổ".`};
}
async function proposeInsuranceClaim({reader,input,email}){
  const scope=await writableScope(reader,input.scope);
  const {scope:_,...entry}=input;
  let preview;try{preview=await reader.post('/api/insurance/claims/preview',entry,scope.id)}catch(error){throw apiError(error)}
  const claim=preview.claim,checks=(preview.checks||[]).map(item=>({level:item.level,text:item.text}));
  const lines=(claim.lines||[]).map(line=>`${line.benefit||`#${line.benefitId}`}: ${money(line.amount)}${line.days?` (${line.days} ngày)`:''}`);
  const remaining=(preview.after||[]).map(row=>`${clip(row.name,50)}: còn ${row.remaining!=null?money(row.remaining):'?'}`);
  const items=[{label:`Hồ sơ ${claim.claimNo?`${claim.claimNo} `:''}${preview.contract.insured} · khám ${claim.treatmentDate}${claim.facility?` · ${clip(claim.facility,40)}`:''}`,detail:`Yêu cầu ${money(claim.claimed)} → duyệt ${money(claim.approved)} (${claim.status})${lines.length?` · ${lines.join('; ')}`:''}${preview.updated?' · cập nhật hồ sơ cùng số':''}`,amount:claim.approved,checked:true,flags:checks.filter(item=>['danger','warn'].includes(item.level)).map(item=>item.text),action:{path:'/api/insurance/claims',body:entry}}];
  const proposal={email,kind:'insurance_claim',title:`Hồ sơ bồi thường ${preview.contract.insured} ${claim.treatmentDate}`,scopeId:scope.id,scopeName:scope.name,items,findings:checks,warnings:[]};
  return {proposal,text:`Đã lập đề xuất ghi hồ sơ bồi thường. Kiểm tra: ${checks.map(item=>`[${item.level}] ${item.text}`).join(' | ')||'không có phát hiện'}. Hạn mức sau hồ sơ: ${remaining.join('; ')||'(không có quyền lợi có hạn mức)'}. Chưa ghi: người dùng phải bấm "Ghi vào sổ".`};
}

// ---- Thực thi khi người dùng xác nhận ----
// Ghi lần lượt từng mục đã chọn; dừng ở lỗi đầu tiên (các mục đã ghi vẫn nằm trong sổ, kết quả cho biết mục nào đã ghi) để không để sổ ở trạng thái khó hiểu.
async function executeProposal(proposal,include,writer){
  const wanted=[...new Set((Array.isArray(include)?include:proposal.items.map((_,index)=>index)).map(Number))].filter(index=>Number.isInteger(index)&&index>=0&&index<proposal.items.length).sort((a,b)=>a-b);
  if(!wanted.length)throw bad('Chưa chọn mục nào để ghi.');
  const done=[];let failed=null;
  for(const index of wanted){
    const item=proposal.items[index];
    try{const data=await writer.write(item.action.path,item.action.body,proposal.scopeId);done.push({index,label:item.label,id:data?.id??null})}
    catch(error){failed={index,label:item.label,message:error.message,status:error.status||500};break}
  }
  return {done,failed,skipped:wanted.filter(index=>!done.some(item=>item.index===index)&&index!==failed?.index)};
}

module.exports={createProposalStore,publicView,proposeTransactions,proposeCardStatement,auditCardStatement,cardFindings,proposeInsuranceValue,proposeInsuranceClaim,executeProposal,MAX_ITEMS,UI_TYPES};
