document.addEventListener('DOMContentLoaded', () => {
  const state = { assets: [], debts: [], savings: [], categories: [], categoryTaxonomy: [], profiles: [], currentProfileId: null, editingProfileId: null, debtReport: null, reportView: 'overview', reportCache: {}, txns: [], monthTxns: [], previousTxns: [], previousNetWorth: null, cashflow: [], chartMonths: 6, type: 'expense', prefillAccountId: null, editingTransactionId: null, editingJournalId: null, editingTransactionTags: [], editingSavingId: null, savingView: 'active', settlingSavingId: null, settleCalc: null, editingAccountId: null, budgetReport: null, budgetOptions: null, editingBudgetId: null, bills: [], billSummary: null, editingBillId: null, billOptions: null, searchResults: null, searchMeta: null, searchTimer: null, accountPage: 1, accountPageSize: 10, txnPage: 1, txnPageSize: 10, booted: false, fullLoaded: false, loadedAt: {dashboard:0,wallet:0,transactions:0,reports:0,bills:0} };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const money = v => `${Math.round(Number(v || 0)).toLocaleString('vi-VN')} đ`;
  const currentMonth = () => new Date().toISOString().slice(0,7);
  const formatDay = value => value ? new Date(`${value}T00:00:00`).toLocaleDateString('vi-VN') : '—';
  const INTERNAL_TAG_PREFIXES = ['wallet-ui:','finwealth-subcategory:'];
  const userTags = tags => (tags||[]).map(String).filter(tag => !INTERNAL_TAG_PREFIXES.some(prefix => tag.startsWith(prefix)));
  const padDatePart=value=>String(value).padStart(2,'0');
  function formatVietnamDateTime(value){const date=value instanceof Date?value:new Date(value);if(Number.isNaN(date.getTime()))return '';return `${padDatePart(date.getDate())}/${padDatePart(date.getMonth()+1)}/${date.getFullYear()} ${padDatePart(date.getHours())}:${padDatePart(date.getMinutes())}`}
  function formatDateTimeLocal(date){return `${date.getFullYear()}-${padDatePart(date.getMonth()+1)}-${padDatePart(date.getDate())}T${padDatePart(date.getHours())}:${padDatePart(date.getMinutes())}`}
  function parseVietnamDateTime(value){const match=String(value||'').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/);if(!match)return null;const [,day,month,year,hour,minute]=match.map(Number),date=new Date(year,month-1,day,hour,minute);if(date.getFullYear()!==year||date.getMonth()!==month-1||date.getDate()!==day||date.getHours()!==hour||date.getMinutes()!==minute)return null;return {iso:`${year}-${padDatePart(month)}-${padDatePart(day)}T${padDatePart(hour)}:${padDatePart(minute)}`,display:`${padDatePart(day)}/${padDatePart(month)}/${year} ${padDatePart(hour)}:${padDatePart(minute)}`}}
  const configs = {
    expense: { source:'asset', destination:'fixed', destinationName:'chi tiêu khác', sl:'Tài khoản chi', hint:'Tài khoản đích cố định: chi tiêu khác' },
    income: { source:'fixed', sourceName:'Thu nhập khác', destination:'asset', dl:'Tài khoản nhận', hint:'Tài khoản nguồn cố định: Thu nhập khác' },
    transfer: { source:'asset', destination:'asset', sl:'Tài khoản nguồn', dl:'Tài khoản đích' },
    lend: { source:'asset', destination:'debt', sl:'Tài khoản cho vay', dl:'Tài khoản nợ phải thu' },
    borrow: { source:'debt', destination:'asset', sl:'Khoản đi vay', dl:'Tài khoản nhận tiền' },
    collect: { source:'debt', destination:'asset', sl:'Khoản nợ cần thu', dl:'Tài khoản nhận tiền' },
    repay: { source:'asset', destination:'debt', sl:'Tài khoản trả tiền', dl:'Khoản nợ cần trả' }
  };

  async function api(path, options = {}) {
    const response = await fetch(`/api${path}`, { ...options, headers:{'Content-Type':'application/json', ...(options.headers || {})} });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || body.error || `Firefly HTTP ${response.status}`);
    return body;
  }
  function invalidateLoaded(){state.fullLoaded=false;for(const key of Object.keys(state.loadedAt))state.loadedAt[key]=0;state.reportCache={}}
  function toast(message, error = false) {
    let node = $('#apiToast');
    if (!node) { node = document.createElement('div'); node.id = 'apiToast'; document.body.appendChild(node); }
    node.className = `api-toast ${error ? 'error' : 'success'} show`; node.textContent = message;
    clearTimeout(node.timer); node.timer = setTimeout(() => node.classList.remove('show'), 3500);
  }
  const profileInitials=name=>String(name||'FF').trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()||'').join('');
  function renderProfiles(){const current=state.profiles.find(item=>item.id===state.currentProfileId)||state.profiles[0],name=current?.name||'Firefly';$('#currentProfileName').textContent=name;$('#currentProfileInitials').textContent=profileInitials(name);$('#profileList').innerHTML=state.profiles.map(item=>`<div class="profile-item-row"><button class="profile-item ${item.id===state.currentProfileId?'active':''}" data-select-profile="${item.id}"><span class="profile-item-avatar">${esc(profileInitials(item.name))}</span><span class="profile-item-name">${esc(item.name)}</span>${item.id===state.currentProfileId?'<i data-lucide="check"></i>':''}</button><button class="profile-edit-btn" data-edit-profile="${item.id}" title="Chỉnh sửa kết nối"><i data-lucide="pencil"></i></button></div>`).join('')||'<div class="profile-loading">Chưa có kết nối.</div>';lucide.createIcons()}
  async function loadProfiles(){try{const result=await api('/profiles');state.profiles=result.data.profiles;state.currentProfileId=result.data.currentId;renderProfiles()}catch(error){toast(`Không tải được hồ sơ kết nối: ${error.message}`,true)}}
  async function switchProfile(id){if(!id||id===state.currentProfileId)return $('#profileMenu').classList.remove('open');try{await api('/profiles/select',{method:'POST',body:JSON.stringify({id})});location.reload()}catch(error){toast(error.message,true)}}
  function options(select, accounts) {
    select.innerHTML = '<option value="">Chọn tài khoản</option>' + accounts.map(a => `<option value="${a.id}">${esc(a.name)} (${money(a.balance)})</option>`).join('');
  }
  function renderTransactionAccountOptions(){const select=$('#txnAccountFilter'),current=select.value;select.innerHTML='<option value="">Tất cả</option><optgroup label="Tài khoản tài sản">'+state.assets.map(a=>`<option value="${a.id}">${esc(a.name)}${a.active?'':' (đã ẩn)'}</option>`).join('')+'</optgroup><optgroup label="Tài khoản nợ">'+state.debts.map(a=>`<option value="${a.id}">${esc(a.name)}${a.active?'':' (đã ẩn)'}</option>`).join('')+'</optgroup>';if([...select.options].some(option=>option.value===current))select.value=current}
  const categoryIcon=name=>{const meta=categoryIconMeta(name);return `<span class="cat-icon tone-${meta.tone}">${iconTag(meta)}</span>`};
  const CATEGORY_ICON_RULES=[
    [/cà phê|cafe|coffee/,'coffee','food'],
    [/đi chợ|siêu thị|thực phẩm|grocery/,'shopping-basket','food'],
    [/nước uống|đồ uống|bia|rượu/,'cup-soda','food'],
    [/ăn |ăn$|ăn tiệm|ăn tối|ăn uống|nhà hàng|quán|nhậu|food/,'utensils-crossed','food'],
    [/bảo hiểm xe/,'shield-check','transport'],
    [/xăng|dầu xe|fuel/,'fuel','transport'],
    [/taxi|grab|thuê xe|xe ôm/,'car','transport'],
    [/gửi xe|đỗ xe|parking/,'square-parking','transport'],
    [/sửa chữa.*xe|bảo dưỡng|rửa xe/,'wrench','transport'],
    [/máy bay|vé máy bay/,'plane','fun'],
    [/tàu|vé xe|đường bộ|cầu đường/,'train-front','transport'],
    [/đi lại|xe|giao thông|transport/,'car','transport'],
    [/internet|wifi|mạng/,'wifi','utility'],
    [/điện thoại|mobile|sim/,'smartphone','utility'],
    [/truyền hình|netflix|tivi/,'tv','utility'],
    [/giặt|ủi|giặc/,'washing-machine','utility'],
    [/điện/,'zap','utility'],
    [/nước|water/,'droplets','utility'],
    [/dịch vụ sinh hoạt|sinh hoạt|chung cư/,'zap','utility'],
    [/thuê nhà|tiền nhà|mua nhà|nhà cửa|sửa chữa nhà/,'house','home'],
    [/đồ đạc|đồ dùng|nội thất|sửa chửa/,'hammer','home'],
    [/khám|bệnh|bác sĩ|y tế|hospital/,'stethoscope','health'],
    [/thuốc|pharma/,'pill','health'],
    [/thể thao|gym|sport/,'dumbbell','health'],
    [/spa|massage|làm đẹp|mỹ phẩm/,'sparkles','health'],
    [/hớt tóc|cắt tóc/,'scissors','health'],
    [/sức khỏe|health/,'heart-pulse','health'],
    [/học phí|học hành|giáo dục|trường|khuyến học/,'graduation-cap','edu'],
    [/sách|book/,'book-open','edu'],
    [/sữa|milk/,'milk','family'],
    [/đồ chơi|toy/,'blocks','family'],
    [/con cái|baby|trẻ em/,'baby','family'],
    [/thú cưng|pet|chó|mèo/,'paw-print','family'],
    [/quần áo|trang phục|thời trang/,'shirt','style'],
    [/giày|giầy|dép/,'footprints','style'],
    [/phụ kiện|đồng hồ|trang sức/,'watch','style'],
    [/mua sắm|shopping/,'shopping-bag','style'],
    [/du lịch|travel|tour/,'plane','fun'],
    [/phim|ca nhạc|music|nhạc/,'film','fun'],
    [/vui chơi|giải trí|game|hưởng thụ/,'gamepad-2','fun'],
    [/cưới|wedding/,'heart','social'],
    [/ma chay|tang lễ|thờ cúng|cúng/,'church','social'],
    [/biếu|tặng|quà|gift/,'gift','social'],
    [/thăm hỏi|hiếu hỉ|big family/,'heart-handshake','social'],
    [/giao lưu|quan hệ|bạn bè/,'users','social'],
    [/từ thiện|tư thiện|pay it forward|thiện nguyện/,'hand-heart','social'],
    [/tình yêu|tình phí|người yêu/,'heart','family'],
    [/thu nợ/,'hand-coins','income'],
    [/lương|salary/,'banknote','income'],
    [/thưởng|bonus/,'award','income'],
    [/hoàn tiền|refund|được cho|được tặng/,'undo-2','income'],
    [/lãi|tiết kiệm|quỹ/,'piggy-bank','income'],
    [/thu nhập|income/,'banknote','income'],
    [/thua lỗ|mất tiền|lỗ$/,'trending-down','debt'],
    [/đầu tư|chứng khoán|cổ phiếu|forex|phái sinh|trái phiếu|start ?up/,'trending-up','invest'],
    [/vàng|ngoại tệ|gold/,'coins','invest'],
    [/cho vay/,'hand-coins','debt'],
    [/đi vay/,'arrow-down-to-line','debt'],
    [/trả nợ|nợ xấu|nợ/,'arrow-up-from-line','debt'],
    [/thanh toán tín dụng|tín dụng|credit/,'credit-card','bank'],
    [/ngân hàng|bank/,'landmark','bank'],
    [/phạt|penalty/,'triangle-alert','debt'],
    [/thuế|tax/,'landmark','bank'],
    [/phí|fee/,'receipt-text','bank'],
    [/bảo hiểm/,'shield-check','health'],
    [/phát triển/,'sprout','edu'],
    [/tiêu vặt/,'wallet','other']
  ];
  const ACCOUNT_ICON_RULES=[
    [/thẻ tín dụng|tín dụng|credit/,'credit-card','bank'],
    [/ví |momo|moca|zalo ?pay|viettel ?pay|e-?wallet/,'smartphone','bank'],
    [/tiền mặt|^cash|cash /,'banknote','income'],
    [/đầu tư|phái sinh|trái phiếu|start ?up|chứng khoán|cổ phiếu/,'trending-up','invest'],
    [/tiết kiệm|quỹ/,'piggy-bank','income'],
    [/vàng|ngoại tệ|forex|\bvang\b|ngoai te/,'coins','invest'],
    [/ô tô|oto|xe máy|xe hơi/,'car-front','transport'],
    [/bất động sản|bat dong san|nhà đất/,'building-2','home'],
    [/bảo hiểm/,'shield-check','health'],
    [/khuyến học|học/,'graduation-cap','edu'],
    [/baby|con cái/,'baby','family'],
    [/cho mượn|cho vay|nợ/,'hand-coins','debt'],
    [/đối soát|reconcil/,'scale','other'],
    [/bank|ngân hàng|vib|vpb|vcb|vietcom|techcom|tcb|acb|bidv|agri|sacom|standar|woori|shinhan|hsbc|ocb|scb|tpbank|^tk /,'landmark','bank']
  ];
  const ACCOUNT_ICON_FALLBACK={defaultAsset:['landmark','bank'],cashWalletAsset:['wallet','income'],ccAsset:['credit-card','bank'],savingAsset:['piggy-bank','income'],liabilities:['user-round','debt'],debt:['user-round','debt'],loan:['user-round','debt'],mortgage:['house','debt']};
  const DEBT_ICON_META={lend:{icon:'hand-coins',tone:'debt'},borrow:{icon:'arrow-down-to-line',tone:'debt'},collect:{icon:'hand-coins',tone:'income'},repay:{icon:'arrow-up-from-line',tone:'debt'}};
  function iconMetaFor(rules,value,fallback){const text=String(value||'').toLowerCase();for(const [pattern,icon,tone] of rules)if(pattern.test(text))return {icon,tone};return fallback}
  function categoryIconMeta(name){return iconMetaFor(CATEGORY_ICON_RULES,name,{icon:'circle-dashed',tone:'other'})}
  function accountIconMeta(account){
    const matched=iconMetaFor(ACCOUNT_ICON_RULES,account?.name,null);
    if(matched)return matched;
    const fallback=ACCOUNT_ICON_FALLBACK[account?.typeLabel]||ACCOUNT_ICON_FALLBACK.defaultAsset;
    return {icon:fallback[0],tone:fallback[1]};
  }
  function transactionIconMeta(transaction){
    const uiType=transactionUiType(transaction);
    if(DEBT_ICON_META[uiType])return DEBT_ICON_META[uiType];
    if(transaction.type==='transfer')return {icon:'arrow-left-right',tone:'bank'};
    const path=transactionCategoryPath(transaction);
    const meta=categoryIconMeta(path.subcategory||path.category);
    if(meta.tone!=='other')return meta;
    return transaction.type==='deposit'?{icon:'banknote',tone:'income'}:meta;
  }
  const iconTag=meta=>`<i data-lucide="${meta.icon}"></i>`;
  function taxonomyChildren(parent){return state.categoryTaxonomy.find(item=>item.name===parent)?.children||[]}
  let taxonomyRequest=null;
  async function ensureCategoryTaxonomy(){if(state.categoryTaxonomy.length)return;if(!taxonomyRequest)taxonomyRequest=api('/category-taxonomy').then(result=>{state.categoryTaxonomy=result.data.categories||[]});try{await taxonomyRequest}finally{taxonomyRequest=null}}
  const DEBT_UI_TYPES=['lend','borrow','collect','repay'],DEBT_UI_LABELS={lend:'Cho vay',borrow:'Đi vay',collect:'Thu nợ',repay:'Trả nợ'};
  function isDebtMovement(transaction){return DEBT_UI_TYPES.includes(transactionUiType(transaction))}
  function transactionCategoryPath(transaction){const category=transaction.category||'Khác';if(transaction.subcategory)return {category,subcategory:transaction.subcategory};if(state.categoryTaxonomy.some(parent=>parent.name===category))return {category,subcategory:''};const parent=state.categoryTaxonomy.find(item=>item.children?.some(child=>child.name===category));return parent?{category:parent.name,subcategory:category}:{category,subcategory:''}}
  function renderSubcategories(selected=''){const select=$('#txnSubcategory');if(!select)return;const children=taxonomyChildren($('#txnCategory').value);select.disabled=!children.length;select.innerHTML=children.length?'<option value="">Không chọn hạng mục con</option>'+children.map(item=>`<option value="${esc(item.name)}">${esc(item.name)}</option>`).join(''):'<option value="">Không có hạng mục con</option>';if(selected&&children.some(item=>item.name===selected))select.value=selected}
  function renderCategories(selected,selectedSubcategory=''){const select=$('#txnCategory'),chips=$('#txnCategoryChips');if(!select||!chips)return;const current=selected??select.value,type=state.type==='income'?'income':'expense',categories=state.categories.filter(item=>item.types?.includes(type)),frequent=[...categories].sort((a,b)=>(b.usage?.[type]||0)-(a.usage?.[type]||0)||a.name.localeCompare(b.name,'vi')).slice(0,8);select.innerHTML=categories.length?'<option value="">Chọn hạng mục cha</option>'+categories.map(item=>`<option value="${esc(item.name)}">${esc(item.name)}</option>`).join(''):`<option value="">Chưa có hạng mục ${type==='income'?'thu':'chi'} trong Firefly</option>`;if(current&&categories.some(item=>item.name===current))select.value=current;chips.innerHTML=frequent.map(item=>`<button type="button" data-category="${esc(item.name)}" title="Đã dùng ${item.usage?.[type]||0} lần">${categoryIcon(item.name)} ${esc(item.name)}</button>`).join('');$$('[data-category]',chips).forEach(button=>button.classList.toggle('active',button.dataset.category===select.value));renderSubcategories(selectedSubcategory);lucide.createIcons()}
  let categoryRequest=null;
  async function ensureCategories(){if(state.categories.length&&state.categoryTaxonomy.length)return;if(!categoryRequest)categoryRequest=Promise.all([state.categories.length?Promise.resolve({data:state.categories}):api('/categories'),state.categoryTaxonomy.length?Promise.resolve({data:{categories:state.categoryTaxonomy}}):api('/category-taxonomy')]).then(([categories,taxonomy])=>{state.categories=categories.data;state.categoryTaxonomy=taxonomy.data.categories||[];renderCategories()});try{await categoryRequest}catch(error){toast(`Không tải được hạng mục: ${error.message}`,true)}finally{categoryRequest=null}}
  function selectType(type) {
    state.type = type; const c = configs[type];
    $('#addTxnModal').dataset.txnType = type;
    $$('.m-tab').forEach(t => t.classList.toggle('active', t.dataset.mtype === type));
    $('#txnSourceAccount').closest('.form-row').hidden = c.source === 'fixed';
    $('#txnDestinationRow').hidden = c.destination === 'fixed';
    $('#txnCategoryRow').hidden = ['transfer','lend','borrow','collect','repay'].includes(type);
    $('#txnSourceLabel').textContent = c.sl || 'Tài khoản nguồn';
    $('#txnDestinationLabel').textContent = c.dl || 'Tài khoản đích';
    $('#txnDestinationHint').textContent = c.hint || '';
    const advanced=type==='expense';$('#txnBudgetRow').hidden=!advanced;$('#txnBillRow').hidden=!advanced;
    if(advanced){ensureBudgetOptions();ensureBillOptions()}
    if(type==='expense'||type==='income')renderCategories();
    const activeAssets=state.assets.filter(account=>account.active),activeDebts=state.debts.filter(account=>account.active);
    options($('#txnSourceAccount'), c.source === 'debt' ? activeDebts : activeAssets);
    options($('#txnDestinationAccount'), c.destination === 'debt' ? activeDebts : activeAssets);
    if(state.prefillAccountId){if(c.source==='asset'&&activeAssets.some(a=>a.id===state.prefillAccountId)||c.source==='debt'&&activeDebts.some(a=>a.id===state.prefillAccountId))$('#txnSourceAccount').value=state.prefillAccountId;if(c.destination==='asset'&&activeAssets.some(a=>a.id===state.prefillAccountId)||c.destination==='debt'&&activeDebts.some(a=>a.id===state.prefillAccountId))$('#txnDestinationAccount').value=state.prefillAccountId;}
  }
  function renderAccounts() {
    const labels={defaultAsset:'Tài khoản tài sản',cashWalletAsset:'Tiền mặt',ccAsset:'Thẻ tín dụng',savingAsset:'Sổ tiết kiệm'};
    const icons={defaultAsset:'landmark',cashWalletAsset:'wallet',ccAsset:'credit-card',savingAsset:'piggy-bank'};
    const query=($('#walletSearch')?.value||'').trim().toLowerCase(), type=$('#walletTypeFilter')?.value||'', status=$('#walletStatusFilter')?.value||'';
    const filtered=state.assets.filter(a=>(!query||a.name.toLowerCase().includes(query))&&(!type||a.typeLabel===type)&&(!status||(status==='active')===a.active));
    const pages=Math.max(1,Math.ceil(filtered.length/state.accountPageSize)); state.accountPage=Math.min(state.accountPage,pages);
    const start=(state.accountPage-1)*state.accountPageSize, visible=filtered.slice(start,start+state.accountPageSize);
    $('#walletTableBody').innerHTML = visible.map(a => `<tr><td><button class="acc-cell account-history-link" data-open-account-history="${a.id}" title="Xem lịch sử ${esc(a.name)}"><div class="wallet-account-icon tone-${accountIconMeta(a).tone}">${iconTag(accountIconMeta(a))}</div><span>${esc(a.name)}</span><i class="account-link-arrow" data-lucide="chevron-right"></i></button></td><td class="money num-col">${money(a.balance)}</td><td><span class="status-badge ${a.active?'active':'inactive'}">${a.active?'Đang hoạt động':'Đã tắt'}</span></td><td>${esc(labels[a.typeLabel]||'Khác')}</td><td><div class="wallet-row-actions"><button data-account-quick="transfer" data-id="${a.id}" title="Chuyển khoản từ ${esc(a.name)}" ${a.active?'':'disabled'}><i data-lucide="arrow-left-right"></i></button><button data-account-quick="expense" data-id="${a.id}" title="Ghi chép thu/chi cho ${esc(a.name)}" ${a.active?'':'disabled'}><i data-lucide="notebook-pen"></i></button><div class="account-action-menu"><button class="account-menu-trigger" data-account-menu="${a.id}" title="Tùy chọn"><i data-lucide="more-vertical"></i></button><div class="account-menu-popover"><button data-account-action="edit" data-id="${a.id}" data-name="${esc(a.name)}"><i data-lucide="pencil"></i>Chỉnh tài khoản</button><button data-account-action="toggle" data-id="${a.id}" data-active="${a.active}" data-name="${esc(a.name)}"><i data-lucide="${a.active?'eye-off':'eye'}"></i>${a.active?'Ẩn tài khoản':'Hiện tài khoản'}</button><button class="danger" data-account-action="delete" data-id="${a.id}" data-name="${esc(a.name)}"><i data-lucide="trash-2"></i>Xóa tài khoản</button></div></div></div></td></tr>`).join('') || '<tr><td colspan="5" class="api-empty">Không có tài khoản phù hợp.</td></tr>';
    const activeAssets=state.assets.filter(a=>a.active),list = $('.accounts-card .account-list');
    if (list) list.innerHTML = activeAssets.slice(0,5).map(a => `<button class="account-row dashboard-account-link" data-open-dashboard-history="${a.id}" title="Xem lịch sử ${esc(a.name)}"><div class="acc-icon tone-${accountIconMeta(a).tone}">${iconTag(accountIconMeta(a))}</div><div class="acc-info"><span class="acc-name">${esc(a.name)}</span><span class="acc-type">${esc(a.typeLabel)}</span></div><span class="acc-balance ${+a.balance < 0 ? 'neg':'pos'}">${money(a.balance)}</span><i class="dashboard-account-arrow" data-lucide="chevron-right"></i></button>`).join('');
    const total = activeAssets.reduce((s,a) => s + Number(a.balance || 0), 0);
    if ($('.accounts-card .total-val')) $('.accounts-card .total-val').textContent = money(total);
    $('#walletGrandTotal').textContent=money(filtered.reduce((s,a)=>s+Number(a.balance||0),0)); $('#walletAccountCount').textContent=String(filtered.length); $('#walletPageRange').textContent=filtered.length?`${start+1} - ${Math.min(start+state.accountPageSize,filtered.length)}`:'0 - 0';
    ['walletFirstPage','walletPrevPage'].forEach(id=>$('#'+id).disabled=state.accountPage===1); ['walletNextPage','walletLastPage'].forEach(id=>$('#'+id).disabled=state.accountPage===pages);
    selectType(state.type);
  }
  const localToday=()=>{const now=new Date();return `${now.getFullYear()}-${padDatePart(now.getMonth()+1)}-${padDatePart(now.getDate())}`};
  const dayDiff=(from,to)=>Math.round((Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/864e5);
  // Lãi đơn theo số ngày thực gửi / 365 (cách các ngân hàng VN tính cho tiền gửi có kỳ hạn và không kỳ hạn).
  const simpleInterest=(principal,rate,days)=>Math.max(0,Number(principal)||0)*(Number(rate)||0)/100*Math.max(0,days)/365;
  const rateText=v=>Number(v).toLocaleString('vi-VN',{maximumFractionDigits:2});
  const savingDate=v=>v?new Date(`${v}T00:00:00`).toLocaleDateString('vi-VN'):'—';
  function savingSettlement(saving,date,demandRate){
    const meta=saving.savingMeta||{},principal=Math.max(0,Number(saving.balance)||0),rate=Number(saving.interest)||0;
    if(!meta.startDate||!meta.maturityDate)return {mode:'manual',interest:0,label:'Không có kỳ hạn',detail:'Sổ chưa có ngày gửi và ngày đáo hạn nên không tự tính được lãi.',warning:'Nhập tiền lãi ngân hàng đã trả.'};
    if(!date||date<meta.startDate)return {mode:'invalid',interest:0,label:'Ngày không hợp lệ',detail:`Ngày tất toán phải từ ngày gửi ${savingDate(meta.startDate)} trở đi.`};
    if(date<meta.maturityDate){const days=dayDiff(meta.startDate,date);return {mode:'early',interest:Math.round(simpleInterest(principal,demandRate,days)),label:'Rút trước hạn',detail:`Còn ${dayDiff(date,meta.maturityDate)} ngày mới đáo hạn nên chỉ hưởng lãi không kỳ hạn: ${money(principal)} × ${rateText(demandRate)}% × ${days} ngày / 365.`}}
    const termDays=dayDiff(meta.startDate,meta.maturityDate),lateDays=dayDiff(meta.maturityDate,date);
    return {mode:lateDays?'late':'ontime',interest:Math.round(simpleInterest(principal,rate,termDays)+simpleInterest(principal,demandRate,lateDays)),label:lateDays?`Quá hạn ${lateDays} ngày`:'Đúng hạn',detail:`${money(principal)} × ${rateText(rate)}% × ${termDays} ngày / 365${lateDays?` + ${lateDays} ngày quá hạn × ${rateText(demandRate)}% không kỳ hạn`:''}.`,warning:rate?'':'Sổ chưa có lãi suất: cập nhật trong “Chỉnh sửa thông tin” hoặc nhập tiền lãi thực nhận.'};
  }
  function renderSavings(){
    const total=state.savings.reduce((sum,a)=>sum+Number(a.balance||0),0),active=state.savings.filter(a=>a.active),rated=active.filter(a=>Number(a.interest)>0&&Number(a.balance)>0),ratedBalance=rated.reduce((sum,a)=>sum+Number(a.balance),0),today=localToday();
    $('#savingTotal').textContent=money(total); $('#savingAvgRate').textContent=ratedBalance?`${rateText(rated.reduce((sum,a)=>sum+Number(a.balance)*Number(a.interest),0)/ratedBalance)}%`:'—'; $('#savingActive').textContent=String(active.length);
    const showActive=state.savingView==='active',visible=state.savings.filter(a=>a.active===showActive);
    $('#savingViewActiveCount').textContent=String(active.length); $('#savingViewClosedCount').textContent=String(state.savings.length-active.length); document.querySelectorAll('[data-saving-view]').forEach(tab=>{const selected=tab.dataset.savingView===state.savingView;tab.classList.toggle('active',selected);tab.setAttribute('aria-selected',String(selected))});
    $('#savingsList').innerHTML=visible.map(a=>{const meta=a.savingMeta||{},settled=Boolean(meta.settledDate),start=meta.startDate?new Date(`${meta.startDate}T00:00:00`):null,maturity=meta.maturityDate?new Date(`${meta.maturityDate}T00:00:00`):null,now=new Date(),progress=start&&maturity?Math.max(0,Math.min(100,(now-start)/(maturity-start)*100)):0,projected=a.interest&&meta.startDate&&meta.maturityDate?simpleInterest(a.balance,a.interest,dayDiff(meta.startDate,meta.maturityDate)):null,[statusClass,statusLabel]=settled?['matured','Đã tất toán']:!a.active?['matured','Đã tắt']:meta.maturityDate&&meta.maturityDate<=today?['due','Đã đến hạn']:['active','Đang hoạt động'];return `<div class="sav-card"><div class="sav-card-header"><div class="sav-title-row"><div class="sav-icon bg-blue"><i data-lucide="piggy-bank"></i></div><div><p class="sav-name">${esc(a.name)}</p><p class="sav-bank">${esc(meta.bank||'Tài khoản tiết kiệm Firefly')}</p></div></div><span class="sav-status ${statusClass}">${statusLabel}</span></div><div class="sav-card-body"><div class="sav-info-grid"><div class="sav-info-item"><span class="sav-info-label">Số dư hiện tại</span><span class="sav-info-val">${money(a.balance)}</span></div><div class="sav-info-item"><span class="sav-info-label">Lãi suất</span><span class="sav-info-val">${a.interest?`${rateText(a.interest)}% / năm`:'—'}</span></div><div class="sav-info-item"><span class="sav-info-label">Kỳ hạn</span><span class="sav-info-val">${meta.termMonths?`${meta.termMonths} tháng`:'—'}</span></div><div class="sav-info-item"><span class="sav-info-label">Ngày gửi</span><span class="sav-info-val">${savingDate(meta.startDate)}</span></div><div class="sav-info-item"><span class="sav-info-label">Ngày đáo hạn</span><span class="sav-info-val">${savingDate(meta.maturityDate)}</span></div><div class="sav-info-item"><span class="sav-info-label">Lãi dự kiến</span><span class="sav-info-val">${projected===null?'—':money(projected)}</span></div></div>${start&&maturity&&!settled?`<div class="sav-progress-wrap"><div class="sav-progress-labels"><span>Tiến độ kỳ hạn</span><span>${Math.round(progress)}%</span></div><div class="sav-progress-bar"><div class="sav-progress-fill" style="width:${progress}%"></div></div></div>`:''}${settled?`<div class="sav-interest-preview"><span>Tất toán ${savingDate(meta.settledDate)} về ${esc(meta.settledTo||'—')} · gốc ${money(meta.settledPrincipal)} + lãi</span><span class="sav-interest-val">${money(meta.settledInterest)}</span></div>`:''}</div>${settled?'':`<div class="sav-card-footer"><button class="sav-btn-secondary" data-edit-saving="${a.id}"><i data-lucide="pencil"></i> Chỉnh sửa thông tin</button>${a.active?`<button class="sav-btn-danger" data-settle-saving="${a.id}"><i data-lucide="log-out"></i> Tất toán</button>`:''}</div>`}</div>`}).join('')||`<div class="api-empty">${!state.savings.length?'Firefly chưa có tài khoản mang loại “Tài khoản tiết kiệm”.':showActive?'Không có sổ tiết kiệm nào đang hiệu lực.':'Chưa có sổ tiết kiệm nào đã tất toán.'}</div>`;
  }
  function setComparison(card, current, previous, invert=false){
    const node=$(`.summary-card.${card} .card-change`); if(!node)return;
    if(!Number.isFinite(previous)||previous===0){node.hidden=true;node.innerHTML='';return}
    const percent=(current-previous)/Math.abs(previous)*100, favorable=invert?percent<=0:percent>=0;
    node.hidden=false; node.className=`card-change ${favorable?'up':'down'}`;
    node.innerHTML=`<i data-lucide="${percent>=0?'trending-up':'trending-down'}"></i> ${percent>=0?'+':''}${percent.toLocaleString('vi-VN',{maximumFractionDigits:1})}% so với tháng trước`;
  }
  function transactionCategoryValue(category,subcategory=''){return `${subcategory?'child':'parent'}:${encodeURIComponent(category)}${subcategory?`:${encodeURIComponent(subcategory)}`:''}`}
  function parseTransactionCategoryValue(value){if(!value)return {category:'',subcategory:''};const [level,parent,child]=String(value).split(':');try{return {category:decodeURIComponent(parent||''),subcategory:level==='child'?decodeURIComponent(child||''):''}}catch{return {category:'',subcategory:''}}}
  function renderTransactionCategoryFilter(){const select=$('#txnCategoryFilter');if(!select)return;const selected=select.dataset.pending||select.value,groups=new Map();for(const transaction of state.txns){const path=transactionCategoryPath(transaction);if(!groups.has(path.category))groups.set(path.category,new Set());if(path.subcategory)groups.get(path.category).add(path.subcategory)}select.innerHTML='<option value="">Tất cả</option>'+[...groups].sort(([a],[b])=>a.localeCompare(b,'vi')).map(([parent,children])=>`<option value="${esc(transactionCategoryValue(parent))}">${esc(parent)}</option>${[...children].sort((a,b)=>a.localeCompare(b,'vi')).map(child=>`<option value="${esc(transactionCategoryValue(parent,child))}">↳ ${esc(child)}</option>`).join('')}`).join('');if(selected&&[...select.options].some(option=>option.value===selected))select.value=selected;delete select.dataset.pending}
  function syncTransactionHash(){if(!$('#page-transactions').classList.contains('active'))return;const params=new URLSearchParams(),type=$('#txnTypeFilter').value,category=parseTransactionCategoryValue($('#txnCategoryFilter').value),period=$('#txnPeriod').value,account=$('#txnAccountFilter').value,search=$('#txnSearch').value.trim();if(period!=='30')params.set('period',period);if(type)params.set('type',type);if(category.category)params.set('category',category.category);if(category.subcategory)params.set('subcategory',category.subcategory);if(account)params.set('account',account);if(search)params.set('search',search);history.replaceState(null,'',`#transactions${params.size?`?${params}`:''}`)}
  function budgetStatus(row){
    if(!row.limit)return {className:'none',label:'Chưa đặt hạn mức'};
    if(row.spent>row.limit)return {className:'over',label:`Vượt ${money(row.spent-row.limit)}`};
    if(row.percent>=80)return {className:'warn',label:`Sắp chạm hạn mức · còn ${money(row.remaining)}`};
    return {className:'ok',label:`Còn ${money(row.remaining)}`};
  }
  function renderBudgets(){
    const data=state.budgetReport;if(!data)return;
    $('#budgetTotalLimit').textContent=money(data.totals.limit);
    $('#budgetTotalSpent').textContent=money(data.totals.spent);
    const remaining=$('#budgetTotalRemaining');remaining.textContent=money(data.totals.remaining);remaining.className=data.totals.remaining<0?'neg':'pos';
    $('#budgetUnbudgeted').textContent=`${data.totals.unbudgetedCount} ghi chép`;
    $('#budgetList').innerHTML=data.rows.map(row=>{
      const status=budgetStatus(row),percent=row.limit?Math.min(100,row.percent):0;
      return `<div class="budget-row ${status.className}"><div class="budget-row-head"><span class="budget-icon tone-${categoryIconMeta(row.name).tone}">${iconTag(categoryIconMeta(row.name))}</span><span class="budget-name">${esc(row.name)}${row.active?'':' <small>(đã tắt)</small>'}</span><span class="budget-status ${status.className}">${status.label}</span><div class="budget-row-actions"><button type="button" data-budget-action="edit" data-id="${row.id}" title="Sửa ngân sách"><i data-lucide="pencil"></i></button><button type="button" class="danger" data-budget-action="delete" data-id="${row.id}" title="Xóa ngân sách"><i data-lucide="trash-2"></i></button></div></div><div class="budget-progress"><span style="width:${percent}%"></span></div><div class="budget-row-foot"><span class="budget-amounts"><strong>${money(row.spent)}</strong>${row.limit?` / ${money(row.limit)}`:''}</span><span class="budget-limit-edit"><input type="number" min="0" step="100000" value="${row.limit||''}" placeholder="Đặt hạn mức tháng" data-budget-input="${row.id}" aria-label="Hạn mức của ${esc(row.name)}"><button type="button" data-budget-save="${row.id}">Lưu</button></span></div></div>`;
    }).join('')||'<div class="api-empty">Chưa có ngân sách nào. Bấm “Tạo ngân sách” để bắt đầu.</div>';
  }
  async function loadBudgets(){
    const month=$('#budgetMonth').value||currentMonth();
    $('#budgetList').innerHTML='<div class="api-empty">Đang tải dữ liệu...</div>';
    try{const result=await api(`/budgets?month=${month}`);state.budgetReport=result.data;state.budgetOptions=result.data.rows;renderBudgets();lucide.createIcons()}
    catch(error){$('#budgetList').innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`;toast(error.message,true)}
  }
  async function saveBudgetLimit(id,rawValue){
    const amount=Number(rawValue||0);
    if(!Number.isFinite(amount)||amount<0)return toast('Hạn mức không hợp lệ.',true);
    try{await api(`/budgets/${id}/limit`,{method:'PUT',body:JSON.stringify({month:$('#budgetMonth').value||currentMonth(),amount})});toast(amount?'Đã cập nhật hạn mức.':'Đã xóa hạn mức.');state.budgetOptions=null;await loadBudgets()}
    catch(error){toast(error.message,true)}
  }
  function billStatus(row){
    if(!row.active)return {className:'paused',label:'Tạm dừng'};
    if(row.paid)return {className:'paid',label:`Đã thanh toán ${row.paidDates.map(item=>formatDay(item.date)).join(', ')}`};
    if(!row.nextDate)return {className:'',label:'Chưa xác định kỳ tới'};
    const days=Math.round((new Date(`${row.nextDate}T00:00:00`)-new Date(new Date().toISOString().slice(0,10)+'T00:00:00'))/86400000);
    if(days<0)return {className:'overdue',label:`Quá hạn ${Math.abs(days)} ngày`};
    if(days===0)return {className:'due',label:'Đến hạn hôm nay'};
    return {className:days<=7?'due':'',label:`Còn ${days} ngày`};
  }
  function renderBills(){
    const summary=state.billSummary;
    if(summary){$('#billExpected').textContent=money(summary.expected);$('#billPaidCount').textContent=`${summary.paid} hóa đơn`;$('#billUnpaidCount').textContent=`${summary.unpaid} hóa đơn`}
    $('#billList').innerHTML=state.bills.map(row=>{
      const status=billStatus(row),amount=row.amountMin===row.amountMax?money(row.amountMin):`${money(row.amountMin)} – ${money(row.amountMax)}`;
      return `<div class="bill-row ${status.className}"><div class="bill-icon tone-${categoryIconMeta(row.name).tone}">${iconTag(categoryIconMeta(row.name))}</div><div class="bill-info"><span class="bill-name">${esc(row.name)}</span><span class="bill-meta">${esc(row.repeatLabel)}${row.skip?` · bỏ ${row.skip} kỳ`:''} · kỳ tới ${formatDay(row.nextDate)}</span></div><span class="bill-status ${status.className}">${esc(status.label)}</span><span class="bill-amount">${amount}</span><div class="bill-actions"><button data-bill-action="pay" data-id="${row.id}" title="Ghi chép thanh toán"><i data-lucide="notebook-pen"></i></button><button data-bill-action="edit" data-id="${row.id}" title="Chỉnh sửa"><i data-lucide="pencil"></i></button><button class="danger" data-bill-action="delete" data-id="${row.id}" title="Xóa"><i data-lucide="trash-2"></i></button></div></div>`;
    }).join('')||'<div class="api-empty">Chưa có hóa đơn định kỳ nào. Bấm “Thêm hóa đơn” để theo dõi tiền nhà, internet, học phí...</div>';
    lucide.createIcons();
  }
  async function loadBills(){
    const month=$('#billMonth').value||currentMonth();
    $('#billList').innerHTML='<div class="api-empty">Đang tải dữ liệu...</div>';
    try{const result=await api(`/bills?month=${month}`);state.bills=result.data.rows;state.billSummary=result.data.summary;state.billOptions=result.data.rows;state.loadedAt.bills=Date.now();renderBills()}
    catch(error){$('#billList').innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`;toast(error.message,true)}
  }
  async function ensureBudgetOptions(){
    if(state.budgetOptions)return fillBudgetSelect();
    try{const result=await api(`/budgets?month=${currentMonth()}`);state.budgetOptions=result.data.rows;fillBudgetSelect()}catch(error){}
  }
  function fillBudgetSelect(){
    const select=$('#txnBudget'),current=select.value,currentLabel=select.selectedOptions[0]?.textContent||'';
    select.innerHTML='<option value="">Không thuộc ngân sách nào</option>'+(state.budgetOptions||[]).filter(item=>item.active).map(item=>`<option value="${item.id}">${esc(item.name)}</option>`).join('');
    if(!current)return;
    if(![...select.options].some(option=>option.value===current))select.add(new Option(currentLabel||'Ngân sách đã tắt',current));
    select.value=current;
  }
  async function ensureBillOptions(){
    if(state.billOptions)return fillBillSelect();
    try{const result=await api(`/bills?month=${currentMonth()}`);state.billOptions=result.data.rows;fillBillSelect()}catch(error){}
  }
  function fillBillSelect(){
    const select=$('#txnBill'),current=select.value,currentLabel=select.selectedOptions[0]?.textContent||'';
    select.innerHTML='<option value="">Không thuộc hóa đơn nào</option>'+(state.billOptions||[]).filter(item=>item.active).map(item=>`<option value="${item.id}">${esc(item.name)}</option>`).join('');
    if(!current)return;
    if(![...select.options].some(option=>option.value===current))select.add(new Option(currentLabel||'Hóa đơn đã tắt',current));
    select.value=current;
  }
  function setAdvancedOpen(open){$('#txnAdvanced').hidden=!open;$('#txnMoreDetail').textContent=open?'Ẩn chi tiết':'Thêm chi tiết'}
  function renderSearchBanner(){
    const banner=$('#txnSearchBanner'),meta=state.searchMeta;
    if(!meta){banner.hidden=true;return}
    banner.hidden=false;
    $('#txnSearchBannerText').textContent=`Tìm “${meta.query}” trong toàn bộ dữ liệu · ${Number(meta.total).toLocaleString('vi-VN')} kết quả`;
    $('#txnSearchPager').hidden=meta.pages<=1;
    $('#txnSearchPageLabel').textContent=`${meta.page}/${meta.pages}`;
    $('#txnSearchPrev').disabled=meta.page<=1;$('#txnSearchNext').disabled=meta.page>=meta.pages;
  }
  async function runSearch(page=1){
    const query=($('#txnSearch').value||'').trim();
    if(query.length<2)return clearSearch();
    $('#txnSearchBanner').hidden=false;$('#txnSearchBannerText').textContent='Đang tìm trong toàn bộ dữ liệu…';$('#txnSearchPager').hidden=true;
    try{const result=await api(`/search?query=${encodeURIComponent(query)}&page=${page}`);state.searchResults=result.data;state.searchMeta=result.meta;state.txnPage=1;renderTransactions();lucide.createIcons()}
    catch(error){state.searchResults=null;state.searchMeta=null;toast(error.message,true);renderTransactions();lucide.createIcons()}
  }
  function clearSearch(){state.searchResults=null;state.searchMeta=null;state.txnPage=1;renderTransactions();lucide.createIcons()}
  function transactionRowBalances(){
    const balances=new Map(),running=new Map(),accounts=[...state.assets,...state.debts];
    const openAccount=id=>{
      if(id===null||id===undefined||id==='')return null;
      const key=String(id);
      if(!running.has(key)){const account=accounts.find(item=>String(item.id)===key);if(!account)return null;running.set(key,Number(account.balance||0))}
      return key;
    };
    for(const t of state.txns){
      const amount=Number(t.amount||0),effects=[];
      if(t.type==='deposit')effects.push([t.destinationId,amount]);
      else if(t.type==='withdrawal')effects.push([t.sourceId,-amount]);
      else if(t.type==='transfer'){effects.push([t.sourceId,-amount]);effects.push([t.destinationId,amount])}
      for(const [accountId,delta] of effects){
        const key=openAccount(accountId);if(key===null)continue;
        const before=running.get(key);
        balances.set(`${t.id}:${t.journalId}:${key}`,before);
        running.set(key,before-delta);
      }
    }
    return balances;
  }
  function renderTransactions() {
    renderTransactionCategoryFilter();
    renderSearchBanner();
    const searching=Array.isArray(state.searchResults),source=searching?state.searchResults:state.txns;
    const rowBalances=searching?new Map():transactionRowBalances();
    const filterAccountId=$('#txnAccountFilter')?.value||'';
    const query=searching?'':($('#txnSearch')?.value||'').trim().toLowerCase(),accountId=$('#txnAccountFilter')?.value||'',type=$('#txnTypeFilter')?.value||'',categoryFilter=parseTransactionCategoryValue($('#txnCategoryFilter')?.value||''),filtered=source.filter(t=>{const path=transactionCategoryPath(t);return (!query||`${t.description} ${path.category} ${path.subcategory} ${t.sourceName} ${t.destinationName}`.toLowerCase().includes(query))&&(!accountId||String(t.sourceId)===accountId||String(t.destinationId)===accountId)&&(!type||t.type===type)&&(!categoryFilter.category||path.category===categoryFilter.category)&&(!categoryFilter.subcategory||path.subcategory===categoryFilter.subcategory)});
    const pages=Math.max(1,Math.ceil(filtered.length/state.txnPageSize));state.txnPage=Math.min(state.txnPage,pages);const start=(state.txnPage-1)*state.txnPageSize,visible=filtered.slice(start,start+state.txnPageSize);
    $('#txnTableBody').innerHTML = visible.map(t => { const inc=t.type==='deposit', exp=t.type==='withdrawal', touches=[t.sourceId,t.destinationId].map(String),accountId=filterAccountId&&touches.includes(filterAccountId)?filterAccountId:String(inc?t.destinationId:t.sourceId),accountName=t.type==='transfer'?`${t.sourceName} → ${t.destinationName}`:(accountId===String(t.destinationId)?t.destinationName:t.sourceName),account=[...state.assets,...state.debts].find(item=>String(item.id)===accountId),path=t.type==='transfer'?{category:'Chuyển khoản',subcategory:''}:DEBT_UI_LABELS[transactionUiType(t)]?{category:DEBT_UI_LABELS[transactionUiType(t)],subcategory:''}:transactionCategoryPath(t);return `<tr><td class="date-cell">${new Date(t.date).toLocaleDateString('vi-VN')}</td><td><div class="txn-category-icon tone-${transactionIconMeta(t).tone}">${iconTag(transactionIconMeta(t))}</div><span class="txn-category-label">${esc(path.category)}${path.subcategory?`<small>${esc(path.subcategory)}</small>`:''}</span></td><td class="num-col ${inc?'pos':exp?'neg':''}">${inc?'+':exp?'-':''}${money(t.amount)}</td><td><div class="mini-acc txn-account-cell"><i data-lucide="wallet"></i><div><span>${esc(accountName)}</span>${account&&rowBalances.has(`${t.id}:${t.journalId}:${accountId}`)?`<small class="txn-account-balance ${Number(rowBalances.get(`${t.id}:${t.journalId}:${accountId}`))<0?'neg':''}">Số dư${t.type==='transfer'?` ${esc(account.name)}`:''}: ${money(rowBalances.get(`${t.id}:${t.journalId}:${accountId}`))}</small>`:''}</div></div></td><td class="note-cell">${esc(t.description||'—')}</td><td><div class="txn-row-actions"><button data-txn-action="clone" data-id="${t.id}" data-journal="${t.journalId}" title="Nhân bản"><i data-lucide="copy-plus"></i></button><button data-txn-action="edit" data-id="${t.id}" data-journal="${t.journalId}" title="Chỉnh sửa"><i data-lucide="pencil"></i></button><button data-txn-action="delete" data-id="${t.id}" data-journal="${t.journalId}" title="Xóa"><i data-lucide="trash-2"></i></button></div></td></tr>`; }).join('') || '<tr><td colspan="6" class="api-empty">Không có giao dịch phù hợp.</td></tr>';
    const income=filtered.filter(t=>t.type==='deposit'&&!isDebtMovement(t)).reduce((s,t)=>s+Number(t.amount),0), expense=filtered.filter(t=>t.type==='withdrawal'&&!isDebtMovement(t)).reduce((s,t)=>s+Number(t.amount),0);
    const monthIncome=state.monthTxns.filter(t=>t.type==='deposit'&&!isDebtMovement(t)).reduce((s,t)=>s+Number(t.amount),0), monthExpense=state.monthTxns.filter(t=>t.type==='withdrawal'&&!isDebtMovement(t)).reduce((s,t)=>s+Number(t.amount),0);
    const previousIncome=state.previousTxns.filter(t=>t.type==='deposit'&&!isDebtMovement(t)).reduce((s,t)=>s+Number(t.amount),0), previousExpense=state.previousTxns.filter(t=>t.type==='withdrawal'&&!isDebtMovement(t)).reduce((s,t)=>s+Number(t.amount),0);
    $('#totalIncome').textContent=money(income); $('#totalExpense').textContent=money(expense); $('#netBalance').textContent=money(income-expense);
    $('#txnCount').textContent=String(filtered.length);$('#txnPageRange').textContent=filtered.length?`${start+1} - ${Math.min(start+state.txnPageSize,filtered.length)}`:'0 - 0';['txnFirstPage','txnPrevPage'].forEach(id=>$('#'+id).disabled=state.txnPage===1);['txnNextPage','txnLastPage'].forEach(id=>$('#'+id).disabled=state.txnPage===pages);
    const incomeCard=$('.summary-card.income .card-value'), expenseCard=$('.summary-card.expense .card-value'), savingsCard=$('.summary-card.savings .card-value');
    if(incomeCard)incomeCard.textContent=money(monthIncome); if(expenseCard)expenseCard.textContent=money(monthExpense); if(savingsCard)savingsCard.textContent=money(monthIncome-monthExpense);
    const monthName=Number($('#txnMonth').value.slice(5,7)); $('.summary-card.income .card-label').textContent=`Thu nhập tháng ${monthName}`; $('.summary-card.expense .card-label').textContent=`Chi tiêu tháng ${monthName}`; $('.summary-card.savings .card-label').textContent=`Tiết kiệm tháng ${monthName}`;
    setComparison('income',monthIncome,previousIncome); setComparison('expense',monthExpense,previousExpense,true);
    const savingChange=$('.summary-card.savings .card-change'); if(monthIncome){const ratio=(monthIncome-monthExpense)/monthIncome*100;savingChange.hidden=false;savingChange.className=`card-change ${ratio>=0?'up':'down'}`;savingChange.innerHTML=`<i data-lucide="${ratio>=0?'piggy-bank':'triangle-alert'}"></i> ${ratio.toLocaleString('vi-VN',{maximumFractionDigits:1})}% thu nhập`;}else{savingChange.hidden=true;savingChange.innerHTML='';}
    const recent=$('.txn-card .txn-list');
    if(recent)recent.innerHTML=state.monthTxns.slice(0,5).map(t=>`<div class="txn-row"><div class="txn-icon tone-${transactionIconMeta(t).tone}">${iconTag(transactionIconMeta(t))}</div><div class="txn-info"><span class="txn-name">${esc(t.description)}</span><span class="txn-date">${new Date(t.date).toLocaleDateString('vi-VN')}</span></div><span class="txn-amount ${t.type==='deposit'?'pos':'neg'}">${t.type==='deposit'?'+':'-'}${money(t.amount)}</span></div>`).join('');
    drawChart();
  }
  function drawChart(){
    const canvas=$('#incomeExpenseChart'); if(!canvas||typeof Chart==='undefined')return;
    const rows=state.cashflow.slice(-state.chartMonths), labels=rows.map(row=>{const [year,month]=row.month.split('-');return `T${Number(month)}/${year.slice(2)}`}), income=rows.map(row=>row.income), expense=rows.map(row=>row.expense);
    if(state.chart)state.chart.destroy(); state.chart=new Chart(canvas,{type:'bar',data:{labels,datasets:[{label:'Thu nhập',data:income,backgroundColor:'rgba(16,185,129,.75)',borderRadius:3},{label:'Chi tiêu',data:expense,backgroundColor:'rgba(239,68,68,.7)',borderRadius:3}]},options:{responsive:true,plugins:{legend:{position:'top'},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${money(c.raw)}`}}},scales:{x:{grid:{display:false}},y:{ticks:{callback:v=>`${v/1000000}M`}}}}});
  }
  function renderDebts() {
    if(!state.debtReport)return;
    const renderSection=(key,action,label)=>{const data=state.debtReport[key],prefix=key==='lending'?'lending':'owing',rows=data.rows.map(account=>`<div class="debt-row"><button class="debt-account-link" data-debt-history="${account.id}" title="Xem lịch sử ${esc(account.name)}"><div class="debt-avatar ${key==='lending'?'bg-purple':'bg-orange'}">${esc(account.name.slice(0,2).toUpperCase())}</div><div class="debt-info"><span class="debt-name">${esc(account.name)}</span><span class="debt-row-meta">${account.settled?`${key==='lending'?'Đã thu':'Đã trả'} ${money(account.settled)}`:'Chưa có khoản tất toán trong kỳ'}</span></div></button><span class="debt-amount ${key==='lending'?'pos':'neg'}">${money(account.balance)}</span><button class="debt-quick-action" data-debt-action="${action}" data-id="${account.id}"><i data-lucide="${key==='lending'?'hand-coins':'circle-dollar-sign'}"></i>${label}</button></div>`).join('')||`<div class="api-empty">Không có tài khoản ${key==='lending'?'cần thu':'cần trả'} đang hoạt động.</div>`;$('#'+prefix+'Outstanding').textContent=money(data.outstanding);$('#'+prefix+'Settled').textContent=money(data.settled);$('#'+prefix+'Total').textContent=money(data.total);$('#'+prefix+'Tracked').textContent=`(${money(data.outstanding)})`;$('#'+prefix+'Progress').style.width=`${data.progress}%`;$('#'+prefix+'DebtList').innerHTML=rows};
    renderSection('lending','collect','Thu nợ');renderSection('owing','repay','Trả nợ');lucide.createIcons();
  }
  async function loadDebtReport(force=false){const period=$('#debtPeriod')?.value||'all';$('#lendingDebtList').innerHTML=$('#owingDebtList').innerHTML='<div class="api-empty">Đang tải dữ liệu...</div>';try{const result=await api(`/debt-report?period=${period}${force?'&refresh=1':''}`);state.debtReport=result.data;state.debts=[...result.data.lending.rows,...result.data.owing.rows].map(item=>({...item,active:true,type:'liabilities',typeLabel:'liabilities'}));renderTransactionAccountOptions();renderDebts()}catch(error){const message=`<div class="api-empty api-error">${esc(error.message)}</div>`;$('#lendingDebtList').innerHTML=$('#owingDebtList').innerHTML=message;toast(error.message,true)}}
  function generalReportRange(){const period=$('#reportPeriod')?.value||'year',end=new Date(),start=new Date(end);if(period==='all')return {start:'2000-01-01',end:end.toISOString().slice(0,10)};if(period==='year')start.setMonth(0,1);else start.setDate(start.getDate()-(Number(period)-1));return {start:start.toISOString().slice(0,10),end:end.toISOString().slice(0,10)}}
  function reportCategories(transactions,type){const values=new Map();for(const transaction of transactions){if(transaction.type!==type)continue;const path=transactionCategoryPath(transaction),name=path.category,amount=Number(transaction.amount||0);if(!values.has(name))values.set(name,{amount:0,children:new Map()});const item=values.get(name);item.amount+=amount;if(path.subcategory)item.children.set(path.subcategory,(item.children.get(path.subcategory)||0)+amount)}return [...values].map(([name,item])=>({name,amount:item.amount,children:[...item.children].map(([child,amount])=>({name:child,amount})).sort((a,b)=>b.amount-a.amount)})).sort((a,b)=>b.amount-a.amount)}
  function reportSubcategories(categories){return categories.flatMap(parent=>parent.children.map(child=>({parent:parent.name,name:child.name,amount:child.amount}))).sort((a,b)=>b.amount-a.amount)}
  function renderCategoryRanking(id,totalId,rows,type){const total=rows.reduce((sum,item)=>sum+item.amount,0),container=$('#'+id);$('#'+totalId).textContent=money(total);container.innerHTML=rows.map((item,index)=>{const percent=total?item.amount/total*100:0,children=item.children.map(child=>`<div class="report-subcategory-row"><span>${esc(child.name)}</span><span>${money(child.amount)}</span><span>${item.amount?(child.amount/item.amount*100).toLocaleString('vi-VN',{maximumFractionDigits:1}):0}%</span></div>`).join('');return `<div class="report-category-group"><div class="report-category-row ${type}"><div class="report-category-name"><span class="report-category-rank">${index+1}</span><span>${esc(item.name)}</span></div><div class="report-category-bar"><span style="width:${percent}%"></span></div><span class="report-category-amount">${money(item.amount)}</span><span class="report-category-percent">${percent.toLocaleString('vi-VN',{maximumFractionDigits:1})}%</span></div>${children?`<div class="report-subcategory-list">${children}</div>`:''}</div>`}).join('')||'<div class="api-empty">Chưa có dữ liệu trong khoảng thời gian này.</div>'}
  async function openReportHistory(category,subcategory=''){const period=$('#reportPeriod').value;$('#txnSearch').value='';$('#txnAccountFilter').value='';$('#txnPeriod').value=period;$('#txnTypeFilter').value='withdrawal';$('#txnCategoryFilter').dataset.pending=transactionCategoryValue(category,subcategory);state.loadedAt.transactions=Date.now();$('#nav-transactions').click();await loadHistory();syncTransactionHash()}
  function renderGeneralReports(allTransactions){
    const transactions=allTransactions.filter(item=>!isDebtMovement(item)),income=transactions.filter(item=>item.type==='deposit'),expense=transactions.filter(item=>item.type==='withdrawal'),incomeTotal=income.reduce((sum,item)=>sum+Number(item.amount||0),0),expenseTotal=expense.reduce((sum,item)=>sum+Number(item.amount||0),0),expenseCategories=reportCategories(transactions,'withdrawal'),incomeCategories=reportCategories(transactions,'deposit');
    $('#reportIncome').textContent=money(incomeTotal);$('#reportExpense').textContent=money(expenseTotal);$('#reportNet').textContent=money(incomeTotal-expenseTotal);$('#reportNet').className=incomeTotal-expenseTotal<0?'neg':'pos';$('#reportTransactionCount').textContent=String(income.length+expense.length);renderCategoryRanking('reportExpenseCategories','reportExpenseCategoryTotal',expenseCategories,'expense');renderCategoryRanking('reportIncomeCategories','reportIncomeCategoryTotal',incomeCategories,'income');
    if(state.reportView!=='overview'||typeof Chart==='undefined')return;
    if(state.reportOverviewChart)state.reportOverviewChart.destroy();
    const top=expenseCategories.slice(0,8),colors=['#4f46e5','#0ea5e9','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899','#64748b'],rgba=(hex,alpha)=>{const value=parseInt(hex.slice(1),16);return `rgba(${value>>16},${value>>8&255},${value&255},${alpha})`},children=[];
    top.forEach((parent,parentIndex)=>{const childTotal=parent.children.reduce((sum,item)=>sum+item.amount,0);parent.children.forEach((child,childIndex)=>children.push({parent:parent.name,name:child.name,amount:child.amount,color:rgba(colors[parentIndex],Math.max(.5,.88-childIndex*.08))}));const unclassified=Math.max(0,parent.amount-childTotal);if(unclassified>.001)children.push({parent:parent.name,name:'Chưa phân loại',amount:unclassified,color:rgba(colors[parentIndex],.3)})});
    $('#reportNestedLegend').innerHTML=`<div class="report-legend-section"><div class="report-legend-title">Vòng ngoài · Hạng mục cha</div>${top.map((item,index)=>`<button class="report-legend-item" data-report-category-filter="${esc(transactionCategoryValue(item.name))}"><span class="report-legend-dot" style="background:${colors[index]}"></span><span class="report-legend-name">${esc(item.name)}</span><span class="report-legend-amount">${money(item.amount)}</span></button>`).join('')}</div><div class="report-legend-section"><div class="report-legend-title">Vòng trong · Hạng mục con</div>${children.map(item=>`<button class="report-legend-item report-legend-child" data-report-category-filter="${esc(transactionCategoryValue(item.parent,item.name==='Chưa phân loại'?'':item.name))}"><span class="report-legend-dot" style="background:${item.color}"></span><span class="report-legend-name">${esc(item.parent)} › ${esc(item.name)}</span><span class="report-legend-amount">${money(item.amount)}</span></button>`).join('')}</div>`;
    state.reportOverviewChart=new Chart($('#reportOverviewChart'),{
      type:'doughnut',
      data:{labels:[],datasets:[
        {label:'Hạng mục cha',data:top.map(item=>item.amount),backgroundColor:colors.slice(0,top.length),borderColor:'#fff',borderWidth:2,weight:.9},
        {label:'Hạng mục con',data:children.map(item=>item.amount),backgroundColor:children.map(item=>item.color),borderColor:'#fff',borderWidth:1,weight:1.1}
      ]},
      options:{
        responsive:true,maintainAspectRatio:false,cutout:'34%',
        onClick:(_,elements)=>{const element=elements[0];if(!element)return;if(element.datasetIndex===0){const parent=top[element.index];if(parent)openReportHistory(parent.name)}else{const child=children[element.index];if(child)openReportHistory(child.parent,child.name==='Chưa phân loại'?'':child.name)}},
        onHover:(event,elements)=>{if(event.native?.target)event.native.target.style.cursor=elements.length?'pointer':'default'},
        plugins:{
          legend:{display:false},
          tooltip:{callbacks:{title:items=>{const context=items[0];if(!context)return '';const item=context.datasetIndex===0?top[context.dataIndex]:children[context.dataIndex];return context.datasetIndex===0?item.name:`${item.parent} › ${item.name}`},label:context=>money(context.raw)}}
        }
      }
    });
  }
  async function loadGeneralReport(){const period=$('#reportPeriod')?.value||'year';try{await ensureCategoryTaxonomy();let transactions=state.reportCache[period];if(!transactions){const range=generalReportRange(),result=await api(`/transactions?start=${range.start}&end=${range.end}`);transactions=result.data;state.reportCache[period]=transactions}renderGeneralReports(transactions)}catch(error){toast(`Không tải được báo cáo: ${error.message}`,true)}}
  async function loadCashflowReport(){try{let rows=state.reportCache.cashflow;if(!rows){const month=new Date().toISOString().slice(0,7),result=await api(`/cashflow?end=${month}&months=12`);rows=result.data;state.reportCache.cashflow=rows}if(state.reportCashflowChart)state.reportCashflowChart.destroy();state.reportCashflowChart=new Chart($('#reportCashflowChart'),{type:'bar',data:{labels:rows.map(row=>{const [year,month]=row.month.split('-');return `T${Number(month)}/${year.slice(2)}`}),datasets:[{label:'Thu nhập',data:rows.map(row=>row.income),backgroundColor:'rgba(16,185,129,.78)',borderRadius:5},{label:'Chi tiêu',data:rows.map(row=>row.expense),backgroundColor:'rgba(239,68,68,.72)',borderRadius:5}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'top'},tooltip:{callbacks:{label:context=>`${context.dataset.label}: ${money(context.raw)}`}}},scales:{x:{grid:{display:false}},y:{ticks:{callback:value=>`${Number(value)/1000000}M`}}}}})}catch(error){toast(`Không tải được dòng tiền: ${error.message}`,true)}}
  async function openReportView(view=state.reportView){const allowed=['overview','expense','income','cashflow','budget','debt'];state.reportView=allowed.includes(view)?view:'overview';$$('[data-report-panel]').forEach(panel=>panel.classList.toggle('active',panel.dataset.reportPanel===state.reportView));$$('[data-report-view]').forEach(item=>item.classList.toggle('active',item.dataset.reportView===state.reportView));$('#reportMenuGroup').classList.add('open');const titles={overview:'Tổng quan thu chi',expense:'Chi tiêu theo hạng mục',income:'Thu nhập theo hạng mục',cashflow:'Dòng tiền 12 tháng',budget:'Ngân sách',debt:'Theo dõi nợ'};$('#reportViewTitle').textContent=titles[state.reportView];$('.report-period-filter').hidden=['cashflow','debt','budget'].includes(state.reportView);history.replaceState(null,'',`#reports-${state.reportView}`);if(state.reportView==='debt')await loadDebtReport();else if(state.reportView==='budget')await loadBudgets();else if(state.reportView==='cashflow')await loadCashflowReport();else await loadGeneralReport();lucide.createIcons()}
  async function reloadCurrentReport(){if(state.reportView==='debt')return loadDebtReport(true);if(state.reportView==='budget')return loadBudgets();if(state.reportView==='cashflow'){delete state.reportCache.cashflow;return loadCashflowReport()}delete state.reportCache[$('#reportPeriod')?.value||'year'];return loadGeneralReport()}
  async function reloadActivePanels(){if($('#page-bills').classList.contains('active'))await loadBills();if($('#page-reports').classList.contains('active'))await reloadCurrentReport()}
  async function refreshCurrentReport(){const button=$('#refreshReport');button.disabled=true;button.classList.add('loading');try{await api('/refresh',{method:'POST'});invalidateLoaded();await reloadCurrentReport();toast('Đã làm mới dữ liệu báo cáo.')}catch(error){toast(error.message,true)}finally{button.disabled=false;button.classList.remove('loading')}}
  function historyRange(){const period=$('#txnPeriod')?.value||'30',end=new Date(),start=new Date(end);if(period==='all')return {start:'2000-01-01',end:end.toISOString().slice(0,10)};if(period==='month')start.setDate(1);else if(period==='year')start.setMonth(0,1);else start.setDate(start.getDate()-(Number(period)-1));return {start:start.toISOString().slice(0,10),end:end.toISOString().slice(0,10)}}
  async function loadHistory(){try{const range=historyRange(),accountId=$('#txnAccountFilter').value,[result]=await Promise.all([api(`/transactions?start=${range.start}&end=${range.end}${accountId?`&accountId=${accountId}`:''}`),ensureCategoryTaxonomy()]);state.txns=result.data;state.txnPage=1;state.loadedAt.transactions=Date.now();renderTransactions();lucide.createIcons()}catch(e){toast(e.message,true)}}
  async function openAccountHistory(accountId){$('#txnAccountFilter').value=String(accountId);$('#txnPeriod').value='all';$('#nav-transactions').click();await loadHistory()}
  async function load(force=false) {
    const activePage=$('.page.active')?.id;
    const pageKey=String(activePage||'page-dashboard').replace(/^page-/,'');if(!force&&Date.now()-(state.loadedAt[pageKey]||0)<30_000)return;
    if(activePage==='page-reports'){try{const assets=await api('/accounts?type=asset');state.assets=assets.data;state.loadedAt.reports=Date.now();renderTransactionAccountOptions();lucide.createIcons()}catch(error){toast(`Không kết nối được Firefly: ${error.message}`,true)}return}
    if(activePage==='page-bills'){await loadBills();lucide.createIcons();return}
    if(activePage==='page-transactions'){try{const range=historyRange(),accountId=$('#txnAccountFilter').value,[a,d,h]=await Promise.all([api('/accounts?type=asset'),api('/accounts?type=liabilities'),api(`/transactions?start=${range.start}&end=${range.end}${accountId?`&accountId=${accountId}`:''}`),ensureCategoryTaxonomy()]);state.assets=a.data;state.debts=d.data;state.txns=h.data;state.txnPage=1;state.loadedAt.transactions=Date.now();renderTransactionAccountOptions();renderTransactions();lucide.createIcons()}catch(error){toast(`Không kết nối được Firefly: ${error.message}`,true)}return}
    if(activePage==='page-wallet'){try{const [a,d,s]=await Promise.all([api('/accounts?type=asset'),api('/accounts?type=liabilities'),api('/accounts?type=savings')]);state.assets=a.data;state.debts=d.data;state.savings=s.data;state.loadedAt.wallet=Date.now();renderTransactionAccountOptions();renderAccounts();renderSavings();lucide.createIcons()}catch(error){toast(`Không kết nối được Firefly: ${error.message}`,true)}return}
    try { const month=$('#txnMonth').value,range=historyRange(),[result]=await Promise.all([api(`/dashboard?month=${month}&historyStart=${range.start}&historyEnd=${range.end}`),ensureCategoryTaxonomy()]),dashboard=result.data;state.assets=dashboard.assets;state.debts=dashboard.liabilities;state.savings=dashboard.savings;state.monthTxns=dashboard.monthTransactions;state.txns=dashboard.historyTransactions;state.previousTxns=dashboard.previousTransactions;state.previousNetWorth=dashboard.previousSummary.netWorth;state.cashflow=dashboard.cashflow;state.fullLoaded=true;state.loadedAt.dashboard=state.loadedAt.wallet=state.loadedAt.transactions=Date.now();renderTransactionAccountOptions();if(state.categories.length)renderCategories();renderAccounts();renderSavings();renderTransactions();const net=$('.summary-card.net-worth .card-value');if(net)net.textContent=dashboard.summary.formatted||money(dashboard.summary.netWorth);setComparison('net-worth',dashboard.summary.netWorth,state.previousNetWorth);lucide.createIcons(); }
    catch(e){ toast(`Không kết nối được Firefly: ${e.message}`,true); $$('[data-api-content]').forEach(n=>n.innerHTML=`<div class="api-empty api-error">${esc(e.message)}</div>`); }
  }
  function transactionUiType(transaction){const tag=(transaction.tags||[]).map(String).find(item=>item.startsWith('wallet-ui:'));return tag?tag.split(':')[1]:transaction.type==='deposit'?'income':transaction.type==='withdrawal'?'expense':'transfer'}
  function fillTransactionForm(transaction,editing=false){state.prefillAccountId=null;state.editingTransactionId=editing?transaction.id:null;state.editingJournalId=editing?transaction.journalId:null;state.editingTransactionTags=editing?(transaction.tags||[]):[];selectType(transactionUiType(transaction));setAmountInput(transaction.amount);$('#txnNote').value=transaction.description||'';$('#txnDate').value=formatVietnamDateTime(transaction.date);if(transaction.category){if(!$(`#txnCategory option[value="${transaction.category}"]`))$('#txnCategory').add(new Option(transaction.category,transaction.category));$('#txnCategory').value=transaction.category;renderSubcategories(transaction.subcategory||'')}if(transaction.sourceId)$('#txnSourceAccount').value=String(transaction.sourceId);if(transaction.destinationId)$('#txnDestinationAccount').value=String(transaction.destinationId);const tags=userTags(transaction.tags);$('#txnTags').value=tags.join(', ');$('#txnNotes').value=transaction.notes||'';const budgetSelect=$('#txnBudget'),billSelect=$('#txnBill');if(transaction.budgetId){if(![...budgetSelect.options].some(option=>option.value===String(transaction.budgetId)))budgetSelect.add(new Option(transaction.budgetName||'Ngân sách',String(transaction.budgetId)));budgetSelect.value=String(transaction.budgetId)}else budgetSelect.value='';if(transaction.billId){if(![...billSelect.options].some(option=>option.value===String(transaction.billId)))billSelect.add(new Option(transaction.billName||'Hóa đơn',String(transaction.billId)));billSelect.value=String(transaction.billId)}else billSelect.value='';setAdvancedOpen(Boolean(tags.length||transaction.notes||transaction.budgetId||transaction.billId));$('#saveTxn').lastChild.textContent=editing?' Cập nhật':' Lưu';$('#addTxnModal').classList.add('open')}
  function resetTransactionEdit(){state.editingTransactionId=null;state.editingJournalId=null;state.editingTransactionTags=[];$('#saveTxn').lastChild.textContent=' Lưu';if($('#txnSubcategory'))$('#txnSubcategory').value='';$('#txnTags').value='';$('#txnNotes').value='';$('#txnBudget').value='';$('#txnBill').value='';setAdvancedOpen(false)}
  const AMOUNT_ALLOWED=/[^0-9+\-*/().,\s]/g;
  function evaluateAmountExpression(raw){
    const text=String(raw??'').replace(/,/g,'').replace(/[x×X]/g,'*').replace(/[÷:]/g,'/').replace(/\s+/g,'');
    if(!text)return null;
    if(!/^[0-9+\-*/().]+$/.test(text))return NaN;
    let i=0;
    const peek=()=>text[i];
    const parseAtom=()=>{
      if(peek()==='('){i++;const value=parseExpression();if(peek()!==')')throw new Error('unbalanced');i++;return value}
      const start=i;while(i<text.length&&/[0-9.]/.test(text[i]))i++;
      const number=Number(text.slice(start,i));
      if(i===start||!Number.isFinite(number))throw new Error('number');
      return number;
    };
    const parseUnary=()=>{const op=peek();if(op==='+'||op==='-'){i++;const value=parseUnary();return op==='-'?-value:value}return parseAtom()};
    const parseTerm=()=>{let value=parseUnary();for(;;){const op=peek();if(op!=='*'&&op!=='/')return value;i++;const rhs=parseUnary();value=op==='*'?value*rhs:value/rhs}};
    const parseExpression=()=>{let value=parseTerm();for(;;){const op=peek();if(op!=='+'&&op!=='-')return value;i++;const rhs=parseTerm();value=op==='+'?value+rhs:value-rhs}};
    try{const value=parseExpression();return i===text.length&&Number.isFinite(value)?value:NaN}catch{return NaN}
  }
  const AMOUNT_MAX_DIGITS=12;
  const capAmountDigits=text=>String(text??'').replace(/\d+/g,run=>run.slice(0,AMOUNT_MAX_DIGITS));
  const groupAmountDigits=text=>String(text??'').replace(/,/g,'').replace(/\d+(\.\d*)?/g,match=>{const [whole,decimals]=match.split('.'),grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,',');return decimals===undefined?grouped:`${grouped}.${decimals}`});
  const formatAmountValue=value=>groupAmountDigits(String(Math.round(Number(value)*100)/100));
  const isAmountExpression=text=>/[+\-*/()x×X÷:]/.test(String(text??'').trim().replace(/^-/,''));
  function formatAmountInput(input){
    const before=input.value,caret=input.selectionStart??before.length,typedBefore=before.slice(0,caret).replace(/[,\s]/g,'').length;
    const formatted=groupAmountDigits(capAmountDigits(before.replace(/[x×X]/g,'*').replace(/[÷:]/g,'/').replace(AMOUNT_ALLOWED,'').replace(/[\s,]/g,'')));
    if(formatted===before)return;
    let position=0,seen=0;
    while(position<formatted.length&&seen<typedBefore){if(formatted[position]!==',')seen++;position++}
    input.value=formatted;
    if(document.activeElement===input)input.setSelectionRange(position,position);
  }
  function renderAmountHint(){
    const input=$('#txnAmount'),hint=$('#txnAmountHint');
    if(!input||!hint)return;
    const raw=input.value.trim();
    hint.classList.remove('is-result','is-error');
    if(!raw||!isAmountExpression(raw)){hint.hidden=true;hint.textContent='';return}
    const value=evaluateAmountExpression(raw);
    hint.hidden=false;
    if(value===null||Number.isNaN(value)){hint.textContent='Phép tính chưa hợp lệ';hint.classList.add('is-error');return}
    hint.textContent=`= ${formatAmountValue(value)} đ`;hint.classList.add('is-result');
  }
  const readAmountInput=()=>{const value=evaluateAmountExpression($('#txnAmount').value);return value===null||Number.isNaN(value)?NaN:Math.round(value*100)/100};
  function setAmountInput(value){
    const input=$('#txnAmount');if(!input)return;
    const number=Number(value);
    input.value=Number.isFinite(number)&&value!==''&&value!==null?formatAmountValue(number):'';
    renderAmountHint();
  }
  function commitAmountInput(){
    const input=$('#txnAmount');if(!input)return;
    const raw=input.value.trim();
    if(!raw||!isAmountExpression(raw))return renderAmountHint();
    const value=evaluateAmountExpression(raw);
    if(value===null||Number.isNaN(value))return renderAmountHint();
    setAmountInput(value);
  }
  async function save(closeAfter=true) {
    const parsedDate=parseVietnamDateTime($('#txnDate').value);if(!parsedDate)return toast('Thời gian phải đúng định dạng dd/mm/yyyy HH:mm.',true);$('#txnDate').value=parsedDate.display;
    const c=configs[state.type], amount=readAmountInput(), sourceId=c.source==='fixed'?null:$('#txnSourceAccount').value, destinationId=c.destination==='fixed'?null:$('#txnDestinationAccount').value;
    if(!Number.isFinite(amount)||amount<=0)return toast('Vui lòng nhập số tiền hợp lệ.',true);
    if(c.source!=='fixed'&&!sourceId)return toast('Vui lòng chọn tài khoản nguồn.',true);
    if(c.destination!=='fixed'&&!destinationId)return toast('Vui lòng chọn tài khoản đích.',true);
    if(sourceId&&destinationId&&sourceId===destinationId)return toast('Tài khoản nguồn và đích phải khác nhau.',true);
    const button=$('#saveTxn');button.disabled=true;
    try { const editingId=state.editingTransactionId;await api(editingId?`/transactions/${editingId}`:'/transactions',{method:editingId?'PUT':'POST',body:JSON.stringify({uiType:state.type,amount,date:parsedDate.iso,description:$('#txnNote').value||$('#txnCategory').value||'Giao dịch Wallet UI',category:$('#txnCategoryRow').hidden?null:$('#txnCategory').value,subcategory:$('#txnCategoryRow').hidden?null:$('#txnSubcategory').value,tags:$('#txnTags').value.split(',').map(item=>item.trim()).filter(Boolean),notes:$('#txnNotes').value.trim(),budgetId:state.type==='expense'?$('#txnBudget').value:'',billId:state.type==='expense'?$('#txnBill').value:'',sourceId,destinationId,sourceName:c.sourceName,destinationName:c.destinationName,journalId:state.editingJournalId})}); if(closeAfter)$('#addTxnModal').classList.remove('open');setAmountInput('');$('#txnNote').value='';resetTransactionEdit();toast(editingId?'Đã cập nhật giao dịch.':'Đã lưu giao dịch vào Firefly.');invalidateLoaded();state.budgetOptions=null;await load(true);await reloadActivePanels();if(!closeAfter)$('#txnAmount').focus(); }
    catch(e){toast(e.message,true)} finally{button.disabled=false}
  }

  $$('[data-page]').forEach(n=>n.addEventListener('click',e=>{e.preventDefault();$$('.page').forEach(p=>p.classList.remove('active'));$$('[data-page]').forEach(x=>x.classList.remove('active'));$(`#page-${n.dataset.page}`)?.classList.add('active');$$(`[data-page="${n.dataset.page}"]`).forEach(x=>x.classList.add('active'));history.replaceState(null,'',`#${n.dataset.page}`);if(state.booted&&n.dataset.page!=='reports')load()}));
  $$('.w-select').forEach(wrapper=>wrapper.addEventListener('click',event=>{if(event.target.closest('select'))return;const select=wrapper.querySelector('select');if(!select||select.disabled)return;event.preventDefault();try{if(typeof select.showPicker==='function')select.showPicker();else{select.focus();select.click()}}catch{select.focus()}}));
  $('#collapseBtn').addEventListener('click',()=>$('#sidebar').classList.toggle('collapsed'));
  $('#userBtn').addEventListener('click',event=>{event.stopPropagation();$('#profileMenu').classList.toggle('open')});
  $('#profileMenu').addEventListener('click',event=>event.stopPropagation());
  const openProfileModal=profile=>{state.editingProfileId=profile?.id||null;$('#profileModalTitle').textContent=profile?'Chỉnh sửa kết nối Firefly':'Thêm kết nối Firefly';$('#profileName').value=profile?.name||'';$('#profileToken').value='';$('#profileToken').placeholder=profile?'Để trống nếu không thay đổi token':'Dán token mới từ Firefly';$('#profileTokenHint').textContent=profile?'Token hiện tại được bảo mật và không hiển thị. Chỉ nhập khi muốn thay token mới.':'Tạo token trong Firefly của người dùng cần kết nối.';$('#saveProfileIcon').setAttribute('data-lucide',profile?'save':'link');$('#saveProfileLabel').textContent=profile?'Lưu thay đổi':'Kết nối';$('#profileMenu').classList.remove('open');$('#addProfileModal').classList.add('open');lucide.createIcons();$('#profileName').focus()};
  $('#profileList').addEventListener('click',event=>{const edit=event.target.closest('[data-edit-profile]');if(edit){const profile=state.profiles.find(item=>item.id===edit.dataset.editProfile);if(profile)openProfileModal(profile);return}const button=event.target.closest('[data-select-profile]');if(button)switchProfile(button.dataset.selectProfile)});
  const closeProfileModal=()=>{state.editingProfileId=null;$('#addProfileModal').classList.remove('open');$('#profileName').value='';$('#profileToken').value=''};
  $('#openAddProfile').addEventListener('click',()=>openProfileModal(null));$('#closeAddProfile').addEventListener('click',closeProfileModal);$('#cancelAddProfile').addEventListener('click',closeProfileModal);
  $('#saveProfile').addEventListener('click',async()=>{const name=$('#profileName').value.trim(),token=$('#profileToken').value.trim(),button=$('#saveProfile'),editingId=state.editingProfileId;if(!name||(!editingId&&token.length<100)||(editingId&&token&&token.length<100))return toast(editingId?'Vui lòng nhập tên và token hợp lệ nếu muốn thay token.':'Vui lòng nhập tên hồ sơ và token Firefly hợp lệ.',true);button.disabled=true;try{await api(editingId?`/profiles/${encodeURIComponent(editingId)}`:'/profiles',{method:editingId?'PUT':'POST',body:JSON.stringify({name,token})});$('#profileToken').value='';location.reload()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  let amountComposing=false;
  $('#txnAmount').addEventListener('compositionstart',()=>{amountComposing=true});
  $('#txnAmount').addEventListener('compositionend',event=>{amountComposing=false;formatAmountInput(event.target);renderAmountHint()});
  $('#txnAmount').addEventListener('input',event=>{if(amountComposing||event.isComposing)return;formatAmountInput(event.target);renderAmountHint()});
  $('#txnAmount').addEventListener('blur',commitAmountInput);
  $('#txnAmount').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();commitAmountInput()}});
  $('#addNoteBtn').addEventListener('click',()=>{state.prefillAccountId=null;resetTransactionEdit();selectType('expense');$('#addTxnModal').classList.add('open');$('#txnAmount').focus();ensureCategories()});
  $$('.m-tab').forEach(t=>t.addEventListener('click',()=>{selectType(t.dataset.mtype);if(t.dataset.mtype==='expense'||t.dataset.mtype==='income')ensureCategories()}));
  $('#openAddTxnModal').addEventListener('click',()=>{state.prefillAccountId=null;resetTransactionEdit();selectType('expense');$('#addTxnModal').classList.add('open');ensureCategories()});
  $('#closeAddTxnModal').addEventListener('click',()=>{resetTransactionEdit();$('#addTxnModal').classList.remove('open')}); $('#cancelAddTxn').addEventListener('click',()=>{resetTransactionEdit();$('#addTxnModal').classList.remove('open')}); $('#saveTxn').addEventListener('click',()=>save(true));$('#saveAndAddTxn').addEventListener('click',()=>save(false));
  const updateSavingMaturity=()=>{const start=$('#savingStartDate').value,months=Number($('#savingTerm').value);if(!start)return $('#savingMaturityDate').value='';const date=new Date(`${start}T00:00:00Z`);date.setUTCMonth(date.getUTCMonth()+months);$('#savingMaturityDate').value=date.toISOString().slice(0,10)};
  const updateSavingSourceHint=()=>{const source=state.assets.find(a=>a.id===$('#savingSource').value),amount=Number($('#savingAmount').value)||0;$('#savingSourceHint').textContent=source?`Tạo giao dịch chuyển ${money(amount)} từ ${source.name} sang sổ vào ngày gửi.${amount>Number(source.balance)?` Lưu ý: số dư ví hiện chỉ còn ${money(source.balance)}.`:''}`:'Ghi số tiền gốc làm số dư đầu kỳ của sổ, không trừ ví nào. Chỉ dùng khi tiền đã được trừ khỏi ví ở giao dịch khác.'};
  const matchSavingSource=()=>{const bank=$('#savingBank').value.trim().toLowerCase(),name=a=>a.name.trim().toLowerCase(),accounts=state.assets.filter(a=>a.active&&!['savingAsset','ccAsset'].includes(a.typeLabel)),match=bank&&(accounts.find(a=>name(a)===bank)||accounts.find(a=>bank.startsWith(name(a))||name(a).startsWith(bank)));if(match)$('#savingSource').value=match.id;updateSavingSourceHint()};
  const fillSavingSource=()=>{$('#savingSource').innerHTML=state.assets.filter(a=>a.active&&a.typeLabel!=='savingAsset').map(a=>`<option value="${a.id}">${esc(a.name)} — ${money(a.balance)}</option>`).join('')+'<option value="">Không trừ ví nào (sổ đã mở từ trước)</option>';$('#savingSource').dataset.touched='';matchSavingSource()};
  const openSavingModal=saving=>{const meta=saving?.savingMeta||{},today=new Date().toISOString().slice(0,10);state.editingSavingId=saving?.id||null;$('#savingModalTitle').textContent=saving?'Chỉnh sửa sổ tiết kiệm':'Thêm sổ tiết kiệm';$('#savingName').value=saving?.name||'';if(meta.bank&&![...$('#savingBank').options].some(o=>o.value===meta.bank))$('#savingBank').add(new Option(meta.bank,meta.bank));$('#savingBank').value=meta.bank||'';$('#savingAmount').value=saving?.balance||'';$('#savingAmount').disabled=Boolean(saving);$('#savingAmountLabel').textContent=saving?'Số dư hiện tại (không chỉnh sửa)':'Số tiền gốc';$('#savingInterest').value=saving?.interest||'';$('#savingTerm').value=String(meta.termMonths||6);$('#savingStartDate').value=meta.startDate||today;if(meta.maturityDate)$('#savingMaturityDate').value=meta.maturityDate;else updateSavingMaturity();$('#saveSaving').lastChild.textContent=saving?' Cập nhật':' Lưu';$('#savingSourceRow').hidden=Boolean(saving);$('#deleteSaving').hidden=!saving;if(!saving)fillSavingSource();$('#addSavingModal').classList.add('open')};
  const closeSavingModal=()=>{state.editingSavingId=null;$('#addSavingModal').classList.remove('open')};
  $('#openAddSavingModal').addEventListener('click',()=>openSavingModal(null));$('#closeAddSavingModal').addEventListener('click',closeSavingModal);$('#cancelAddSaving').addEventListener('click',closeSavingModal);$('#savingStartDate').addEventListener('change',updateSavingMaturity);$('#savingTerm').addEventListener('change',updateSavingMaturity);$('#savingBank').addEventListener('change',()=>{if(!$('#savingSource').dataset.touched)matchSavingSource()});$('#savingSource').addEventListener('change',()=>{$('#savingSource').dataset.touched='1';updateSavingSourceHint()});$('#savingAmount').addEventListener('input',updateSavingSourceHint);$('#savingsList').addEventListener('click',event=>{const edit=event.target.closest('[data-edit-saving]'),settle=event.target.closest('[data-settle-saving]'),saving=state.savings.find(item=>item.id===(edit?.dataset.editSaving||settle?.dataset.settleSaving));if(!saving)return;if(edit)openSavingModal(saving);else openSettleModal(saving)});
  $('#deleteSaving').addEventListener('click',async()=>{const button=$('#deleteSaving'),saving=state.savings.find(item=>item.id===state.editingSavingId);if(!saving||!confirm(`Xóa vĩnh viễn sổ “${saving.name}”? Mọi giao dịch gắn với sổ (số dư đầu kỳ, chuyển tiền vào/ra sổ) cũng bị xóa theo, số dư các ví liên quan được hoàn lại. Thao tác này không thể hoàn tác.`))return;button.disabled=true;try{await api(`/accounts/${saving.id}`,{method:'DELETE'});closeSavingModal();toast(`Đã xóa sổ ${saving.name}.`);invalidateLoaded();await load(true);await reloadActivePanels()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#savingViewTabs').addEventListener('click',event=>{const tab=event.target.closest('[data-saving-view]');if(!tab||tab.dataset.savingView===state.savingView)return;state.savingView=tab.dataset.savingView;renderSavings();lucide.createIcons()});
  const settlingSaving=()=>state.savings.find(item=>item.id===state.settlingSavingId);
  const updateSettlement=(recalculate=true)=>{const saving=settlingSaving();if(!saving)return;const result=savingSettlement(saving,$('#settleDate').value,Number($('#settleDemandRate').value)||0);state.settleCalc=result;if(recalculate)$('#settleInterest').value=['manual','invalid'].includes(result.mode)?'':String(result.interest);$('#settleCalc').className=`settle-calc ${result.mode}`;$('#settleCalc').innerHTML=`<span class="settle-mode">${esc(result.label)}</span><p>${esc(result.detail)}</p>${result.warning?`<p class="settle-warning">${esc(result.warning)}</p>`:''}`;$('#settleTotal').textContent=money(Math.max(0,Number(saving.balance)||0)+Math.max(0,Number($('#settleInterest').value)||0))};
  const openSettleModal=saving=>{const meta=saving.savingMeta||{},bank=String(meta.bank||'').trim().toLowerCase(),accounts=state.assets.filter(a=>a.active&&a.id!==saving.id).sort((a,b)=>(a.typeLabel==='savingAsset')-(b.typeLabel==='savingAsset')),preferred=accounts.find(a=>a.typeLabel!=='savingAsset'&&a.name.toLowerCase()===bank)||accounts.find(a=>a.typeLabel!=='savingAsset'&&bank&&a.name.toLowerCase().startsWith(bank))||accounts[0];if(!preferred)return toast('Chưa có tài khoản đang hoạt động để nhận tiền tất toán.',true);state.settlingSavingId=saving.id;$('#settleSummary').innerHTML=`<div><p class="sav-name">${esc(saving.name)}</p><p class="sav-bank">${esc(meta.bank||'Tài khoản tiết kiệm Firefly')}</p></div><dl><div><dt>Tiền gốc</dt><dd>${money(saving.balance)}</dd></div><div><dt>Lãi suất</dt><dd>${saving.interest?`${rateText(saving.interest)}% / năm`:'—'}</dd></div><div><dt>Ngày gửi</dt><dd>${savingDate(meta.startDate)}</dd></div><div><dt>Ngày đáo hạn</dt><dd>${savingDate(meta.maturityDate)}</dd></div></dl>`;$('#settleDestination').innerHTML=accounts.map(a=>`<option value="${a.id}">${esc(a.name)}${a.typeLabel==='savingAsset'?' (sổ tiết kiệm)':''}</option>`).join('');$('#settleDestination').value=preferred.id;$('#settleDate').value=localToday();updateSettlement();$('#settleSavingModal').classList.add('open')};
  const closeSettleModal=()=>{state.settlingSavingId=null;state.settleCalc=null;$('#settleSavingModal').classList.remove('open')};
  $('#closeSettleSavingModal').addEventListener('click',closeSettleModal);$('#cancelSettleSaving').addEventListener('click',closeSettleModal);$('#settleDate').addEventListener('change',()=>updateSettlement());$('#settleDemandRate').addEventListener('input',()=>updateSettlement());$('#settleInterest').addEventListener('input',()=>updateSettlement(false));
  $('#confirmSettleSaving').addEventListener('click',async()=>{const button=$('#confirmSettleSaving'),saving=settlingSaving(),calc=state.settleCalc,date=$('#settleDate').value,interest=Number($('#settleInterest').value||0);if(!saving||!calc)return;if(!date||calc.mode==='invalid')return toast(calc.mode==='invalid'?calc.detail:'Vui lòng chọn ngày tất toán.',true);if(!Number.isFinite(interest)||interest<0)return toast('Tiền lãi không hợp lệ.',true);const note=calc.mode==='manual'?'Tiền lãi nhập tay khi tất toán.':`${calc.label}: ${calc.detail}${Math.round(interest)!==calc.interest?` Số tự tính ${money(calc.interest)}, lãi thực nhận nhập tay.`:''}`;button.disabled=true;try{const result=await api(`/accounts/${saving.id}/settle`,{method:'POST',body:JSON.stringify({date,destinationId:$('#settleDestination').value,interest,mode:calc.mode,note})});closeSettleModal();toast(`Đã tất toán ${saving.name}: nhận ${money(result.data.total)} về ${result.data.destination}.`);invalidateLoaded();await load(true);await reloadActivePanels()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#saveSaving').addEventListener('click',async()=>{const button=$('#saveSaving'),editingId=state.editingSavingId,source=editingId?null:state.assets.find(a=>a.id===$('#savingSource').value),payload={name:$('#savingName').value,bank:$('#savingBank').value,amount:Number($('#savingAmount').value),interest:Number($('#savingInterest').value),termMonths:Number($('#savingTerm').value),startDate:$('#savingStartDate').value,maturityDate:$('#savingMaturityDate').value};if(!payload.name.trim()||!payload.bank||(!editingId&&(payload.amount<0||!Number.isFinite(payload.amount)))||payload.interest<0||!Number.isFinite(payload.interest))return toast('Vui lòng nhập đầy đủ thông tin sổ tiết kiệm.',true);button.disabled=true;try{if(editingId)await api(`/accounts/${editingId}`,{method:'PUT',body:JSON.stringify({...payload,saving:true})});else await api('/accounts',{method:'POST',body:JSON.stringify({...payload,sourceId:source?.id||''})});closeSavingModal();$('#savingName').value='';$('#savingAmount').value='';$('#savingInterest').value='';toast(editingId?'Đã cập nhật sổ tiết kiệm.':source?`Đã tạo sổ tiết kiệm và trừ ${money(payload.amount)} từ ${source.name}.`:'Đã tạo sổ tiết kiệm trong Firefly.');invalidateLoaded();await load(true);await reloadActivePanels()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#txnCategoryChips').addEventListener('click',event=>{const button=event.target.closest('[data-category]');if(!button)return;$('#txnCategory').value=button.dataset.category;renderSubcategories();$$('[data-category]',$('#txnCategoryChips')).forEach(item=>item.classList.toggle('active',item===button))});
  $('#txnCategory').addEventListener('change',()=>{renderSubcategories();$$('[data-category]',$('#txnCategoryChips')).forEach(item=>item.classList.toggle('active',item.dataset.category===$('#txnCategory').value))});
  $$('.modal-overlay').forEach(o=>o.addEventListener('click',e=>{if(e.target===o){if(o.id==='addTxnModal')resetTransactionEdit();if(o.id==='addProfileModal')$('#profileToken').value='';o.classList.remove('open')}}));
  $$('.w-tab').forEach(t=>t.addEventListener('click',()=>{const p=t.closest('.wallet-panel');$$('.w-tab',p).forEach(x=>x.classList.remove('active'));$$('.w-tab-content',p).forEach(x=>x.classList.remove('active'));t.classList.add('active');$(`#wc-${t.dataset.wtarget}`,p)?.classList.add('active')}));
  $$('.debt-subtab').forEach(t=>t.addEventListener('click',()=>{const p=t.closest('.wallet-panel');$$('.debt-subtab',p).forEach(x=>x.classList.remove('active'));$$('.debt-subtab-content',p).forEach(x=>x.classList.remove('active'));t.classList.add('active');$(`#debt-${t.dataset.debttarget}`,p)?.classList.add('active')}));
  $('#nav-reports').addEventListener('click',()=>openReportView(state.reportView));
  $$('.report-subitem').forEach(item=>item.addEventListener('click',()=>{state.reportView=item.dataset.reportView;$('#nav-reports').click()}));
  $('#reportNestedLegend').addEventListener('click',event=>{const item=event.target.closest('[data-report-category-filter]');if(!item)return;const filter=parseTransactionCategoryValue(item.dataset.reportCategoryFilter);if(filter.category)openReportHistory(filter.category,filter.subcategory)});
  $('#reportPeriod').addEventListener('change',loadGeneralReport);$('#debtPeriod').addEventListener('change',()=>loadDebtReport());$('#refreshReport').addEventListener('click',refreshCurrentReport);
  ['lendingDebtList','owingDebtList'].forEach(id=>$('#'+id).addEventListener('click',async event=>{const history=event.target.closest('[data-debt-history]');if(history){await openAccountHistory(history.dataset.debtHistory);return}const action=event.target.closest('[data-debt-action]');if(!action)return;state.prefillAccountId=action.dataset.id;resetTransactionEdit();selectType(action.dataset.debtAction);$('#addTxnModal').classList.add('open');$('#txnAmount').focus()}));
  $$('.debt-list-header').forEach(header=>header.addEventListener('click',()=>{const list=header.nextElementSibling;list.classList.toggle('collapsed');const icon=header.querySelector('i');icon.setAttribute('data-lucide',list.classList.contains('collapsed')?'chevron-down':'chevron-up');lucide.createIcons()}));
  const refreshAccounts=()=>{renderAccounts();lucide.createIcons()};
  $('#walletTableBody').addEventListener('click',async event=>{
    const historyLink=event.target.closest('[data-open-account-history]');
    if(historyLink){await openAccountHistory(historyLink.dataset.openAccountHistory);return}
    const quick=event.target.closest('[data-account-quick]');
    if(quick&&!quick.disabled){resetTransactionEdit();state.prefillAccountId=quick.dataset.id;selectType(quick.dataset.accountQuick);$('#addTxnModal').classList.add('open');$('#txnAmount').focus();return}
    const trigger=event.target.closest('[data-account-menu]');
    if(trigger){event.stopPropagation();const menu=trigger.closest('.account-action-menu');$$('.account-action-menu.open').forEach(item=>{if(item!==menu)item.classList.remove('open')});menu.classList.toggle('open');return}
    const action=event.target.closest('[data-account-action]');if(!action)return;event.stopPropagation();const {id,name}=action.dataset;action.disabled=true;
    try{
      if(action.dataset.accountAction==='edit'){const account=[...state.assets,...state.debts].find(item=>item.id===id);if(!account)throw new Error('Không tìm thấy tài khoản.');state.editingAccountId=id;$('#editAccountName').value=account.name;$('#editAccountType').value=account.typeLabel;$('#editAccountActive').value=String(account.active);$('#editAccountNetWorth').checked=account.includeNetWorth;$('#editAccountModal').classList.add('open');action.disabled=false;action.closest('.account-action-menu').classList.remove('open');return}
      if(action.dataset.accountAction==='toggle'){const active=action.dataset.active==='true';if(!confirm(`${active?'Ẩn':'Hiện'} tài khoản “${name}”? Giao dịch cũ vẫn được giữ lại.`)){action.disabled=false;return}await api(`/accounts/${id}`,{method:'PUT',body:JSON.stringify({active:!active})});toast(active?'Đã ẩn tài khoản.':'Đã kích hoạt lại tài khoản.');}
      if(action.dataset.accountAction==='delete'){if(!confirm(`Xóa vĩnh viễn tài khoản “${name}”? Thao tác này không thể hoàn tác và có thể ảnh hưởng các giao dịch liên quan.`)){action.disabled=false;return}await api(`/accounts/${id}`,{method:'DELETE'});toast('Đã xóa tài khoản.');}
      invalidateLoaded();await load(true);await reloadActivePanels();
    }catch(error){toast(error.message,true);action.disabled=false}
  });
  document.addEventListener('click',()=>{$$('.account-action-menu.open').forEach(menu=>menu.classList.remove('open'));$('#profileMenu').classList.remove('open')});
  const closeEditAccount=()=>{state.editingAccountId=null;$('#editAccountModal').classList.remove('open')};$('#closeEditAccount').addEventListener('click',closeEditAccount);$('#cancelEditAccount').addEventListener('click',closeEditAccount);$('#saveEditAccount').addEventListener('click',async()=>{const id=state.editingAccountId,name=$('#editAccountName').value.trim(),button=$('#saveEditAccount');if(!id||!name)return toast('Tên tài khoản không được để trống.',true);button.disabled=true;try{await api(`/accounts/${id}`,{method:'PUT',body:JSON.stringify({name,active:$('#editAccountActive').value==='true',includeNetWorth:$('#editAccountNetWorth').checked})});closeEditAccount();toast('Đã cập nhật tài khoản trong Firefly.');invalidateLoaded();await load(true);await reloadActivePanels()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('.accounts-card .account-list').addEventListener('click',event=>{const row=event.target.closest('[data-open-dashboard-history]');if(row)openAccountHistory(row.dataset.openDashboardHistory)});
  $('#walletSearch').addEventListener('input',()=>{state.accountPage=1;refreshAccounts()}); $('#walletTypeFilter').addEventListener('change',()=>{state.accountPage=1;refreshAccounts()}); $('#walletStatusFilter').addEventListener('change',()=>{state.accountPage=1;refreshAccounts()});
  $('#walletPageSize').addEventListener('change',e=>{state.accountPageSize=Number(e.target.value);state.accountPage=1;refreshAccounts()}); $('#walletFirstPage').addEventListener('click',()=>{state.accountPage=1;refreshAccounts()}); $('#walletPrevPage').addEventListener('click',()=>{state.accountPage--;refreshAccounts()}); $('#walletNextPage').addEventListener('click',()=>{state.accountPage++;refreshAccounts()}); $('#walletLastPage').addEventListener('click',()=>{state.accountPage=Math.ceil(state.assets.length/state.accountPageSize);refreshAccounts()});
  $$('.chart-btn').forEach(button=>button.addEventListener('click',()=>{state.chartMonths=Number(button.dataset.months);$$('.chart-btn').forEach(item=>item.classList.toggle('active',item===button));drawChart()}));
  $('#txnTableBody').addEventListener('click',async event=>{const button=event.target.closest('[data-txn-action]');if(!button)return;const transaction=[...(state.searchResults||[]),...state.txns].find(item=>String(item.id)===button.dataset.id&&String(item.journalId)===button.dataset.journal);if(!transaction)return toast('Không tìm thấy giao dịch.',true);if(button.dataset.txnAction==='clone'){await ensureCategories();return fillTransactionForm(transaction,false)}if(button.dataset.txnAction==='edit'){await ensureCategories();return fillTransactionForm(transaction,true)}if(button.dataset.txnAction==='delete'){if(!confirm(`Xóa giao dịch “${transaction.description}” (${money(transaction.amount)})? Thao tác này không thể hoàn tác.`))return;button.disabled=true;try{await api(`/transactions/${transaction.id}`,{method:'DELETE'});toast('Đã xóa giao dịch.');invalidateLoaded();state.budgetOptions=null;await load(true);await reloadActivePanels()}catch(error){toast(error.message,true);button.disabled=false}}});
  $('#txnSearch').addEventListener('input',()=>{clearTimeout(state.searchTimer);const query=$('#txnSearch').value.trim();state.txnPage=1;syncTransactionHash();if(query.length<2){clearSearch();return}state.searchTimer=setTimeout(()=>runSearch(1),400)});$('#txnSearch').addEventListener('keydown',event=>{if(event.key==='Enter'){clearTimeout(state.searchTimer);runSearch(1)}if(event.key==='Escape'){$('#txnSearch').value='';clearSearch();syncTransactionHash()}});$('#txnSearchClear').addEventListener('click',()=>{$('#txnSearch').value='';clearSearch();syncTransactionHash()});$('#txnSearchPrev').addEventListener('click',()=>{if(state.searchMeta&&state.searchMeta.page>1)runSearch(state.searchMeta.page-1)});$('#txnSearchNext').addEventListener('click',()=>{if(state.searchMeta&&state.searchMeta.page<state.searchMeta.pages)runSearch(state.searchMeta.page+1)});$('#txnPeriod').addEventListener('change',async()=>{await loadHistory();syncTransactionHash()});$('#txnAccountFilter').addEventListener('change',async()=>{await loadHistory();syncTransactionHash()});$('#txnTypeFilter').addEventListener('change',()=>{state.txnPage=1;renderTransactions();syncTransactionHash();lucide.createIcons()});$('#txnCategoryFilter').addEventListener('change',()=>{state.txnPage=1;renderTransactions();syncTransactionHash();lucide.createIcons()});$('#txnPageSize').addEventListener('change',e=>{state.txnPageSize=Number(e.target.value);state.txnPage=1;renderTransactions();lucide.createIcons()});$('#txnFirstPage').addEventListener('click',()=>{state.txnPage=1;renderTransactions();lucide.createIcons()});$('#txnPrevPage').addEventListener('click',()=>{state.txnPage--;renderTransactions();lucide.createIcons()});$('#txnNextPage').addEventListener('click',()=>{state.txnPage++;renderTransactions();lucide.createIcons()});$('#txnLastPage').addEventListener('click',()=>{state.txnPage=Math.ceil(state.txns.length/state.txnPageSize);renderTransactions();lucide.createIcons()});$$('[data-refresh-page]').forEach(button=>button.addEventListener('click',async()=>{button.disabled=true;button.classList.add('loading');try{await api('/refresh',{method:'POST'});invalidateLoaded();await load(true);toast('Đã làm mới dữ liệu.')}catch(error){toast(error.message,true)}finally{button.disabled=false;button.classList.remove('loading')}}));
  $('#txnMoreDetail').addEventListener('click',()=>{const open=$('#txnAdvanced').hidden;setAdvancedOpen(open);if(open&&state.type==='expense'){ensureBudgetOptions();ensureBillOptions()}});
  $('#budgetMonth').addEventListener('change',loadBudgets);
  $('#budgetList').addEventListener('click',event=>{const button=event.target.closest('[data-budget-save]');if(!button)return;const input=$(`[data-budget-input="${button.dataset.budgetSave}"]`);saveBudgetLimit(button.dataset.budgetSave,input?.value)});
  $('#budgetList').addEventListener('keydown',event=>{const input=event.target.closest('[data-budget-input]');if(input&&event.key==='Enter')saveBudgetLimit(input.dataset.budgetInput,input.value)});
  const closeBudgetModal=()=>{state.editingBudgetId=null;$('#addBudgetModal').classList.remove('open');$('#budgetName').value=''};
  async function fillBudgetNameSuggestions(){
    await ensureCategoryTaxonomy();
    const existing=new Set((state.budgetOptions||[]).map(item=>item.name).filter(name=>name!==$('#budgetName').value));
    const names=[...new Set(state.categoryTaxonomy.flatMap(parent=>[parent.name,...(parent.children||[]).map(child=>child.name)]))].filter(name=>!existing.has(name)).sort((a,b)=>a.localeCompare(b,'vi'));
    $('#budgetNameSuggestions').innerHTML=names.map(name=>`<option value="${esc(name)}"></option>`).join('');
  }
  const openBudgetModal=budget=>{
    state.editingBudgetId=budget?.id||null;
    $('#budgetModalTitle').textContent=budget?'Sửa ngân sách':'Tạo ngân sách';
    $('#saveBudgetLabel').textContent=budget?'Cập nhật':'Tạo';
    $('#budgetName').value=budget?.name||'';
    $('#budgetActiveRow').hidden=!budget;
    $('#budgetActive').value=String(budget?budget.active:true);
    $('#addBudgetModal').classList.add('open');$('#budgetName').focus();fillBudgetNameSuggestions();
  };
  $('#openAddBudget').addEventListener('click',()=>openBudgetModal(null));
  $('#closeAddBudget').addEventListener('click',closeBudgetModal);$('#cancelAddBudget').addEventListener('click',closeBudgetModal);
  $('#saveBudget').addEventListener('click',async()=>{
    const name=$('#budgetName').value.trim(),button=$('#saveBudget'),editingId=state.editingBudgetId;
    if(!name)return toast('Vui lòng nhập tên ngân sách.',true);
    button.disabled=true;
    try{
      if(editingId)await api(`/budgets/${editingId}`,{method:'PUT',body:JSON.stringify({name,active:$('#budgetActive').value==='true'})});
      else await api('/budgets',{method:'POST',body:JSON.stringify({name})});
      toast(editingId?'Đã cập nhật ngân sách.':'Đã tạo ngân sách.');closeBudgetModal();state.budgetOptions=null;await loadBudgets()
    }catch(error){toast(error.message,true)}finally{button.disabled=false}
  });
  $('#budgetList').addEventListener('click',async event=>{
    const action=event.target.closest('[data-budget-action]');if(!action)return;
    const row=state.budgetReport?.rows.find(item=>String(item.id)===action.dataset.id);if(!row)return;
    if(action.dataset.budgetAction==='edit')return openBudgetModal(row);
    if(action.dataset.budgetAction==='delete'){
      if(!confirm(`Xóa ngân sách "${row.name}"? Các ghi chép đã gán ngân sách này sẽ chuyển về trạng thái chưa gán ngân sách.`))return;
      action.disabled=true;
      try{await api(`/budgets/${row.id}`,{method:'DELETE'});toast('Đã xóa ngân sách.');state.budgetOptions=null;await loadBudgets()}
      catch(error){toast(error.message,true);action.disabled=false}
    }
  });
  const openBillModal=bill=>{state.editingBillId=bill?.id||null;$('#billModalTitle').textContent=bill?'Chỉnh sửa hóa đơn định kỳ':'Thêm hóa đơn định kỳ';
    $('#billName').value=bill?.name||'';$('#billAmountMin').value=bill?.amountMin||'';$('#billAmountMax').value=bill?.amountMax||'';
    $('#billDate').value=bill?.date||new Date().toISOString().slice(0,10);$('#billRepeat').value=bill?.repeatFreq||'monthly';
    $('#billSkip').value=bill?.skip??0;$('#billActive').value=String(bill?bill.active:true);$('#billNotes').value=bill?.notes||'';
    $('#addBillModal').classList.add('open');$('#billName').focus()};
  const closeBillModal=()=>{state.editingBillId=null;$('#addBillModal').classList.remove('open')};
  $('#openAddBill').addEventListener('click',()=>openBillModal(null));
  $('#closeAddBill').addEventListener('click',closeBillModal);$('#cancelAddBill').addEventListener('click',closeBillModal);
  $('#billMonth').addEventListener('change',loadBills);
  $('#saveBill').addEventListener('click',async()=>{
    const button=$('#saveBill'),editingId=state.editingBillId;
    const payload={name:$('#billName').value.trim(),amountMin:Number($('#billAmountMin').value),amountMax:Number($('#billAmountMax').value),date:$('#billDate').value,repeatFreq:$('#billRepeat').value,skip:Number($('#billSkip').value)||0,active:$('#billActive').value==='true',notes:$('#billNotes').value.trim()};
    if(!payload.name)return toast('Vui lòng nhập tên hóa đơn.',true);
    if(!(payload.amountMin>0))return toast('Số tiền tối thiểu phải lớn hơn 0.',true);
    if(!(payload.amountMax>=payload.amountMin))return toast('Số tiền tối đa phải lớn hơn hoặc bằng tối thiểu.',true);
    if(!payload.date)return toast('Vui lòng chọn ngày đến hạn.',true);
    button.disabled=true;
    try{await api(editingId?`/bills/${editingId}`:'/bills',{method:editingId?'PUT':'POST',body:JSON.stringify(payload)});toast(editingId?'Đã cập nhật hóa đơn.':'Đã thêm hóa đơn.');closeBillModal();state.billOptions=null;await loadBills()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#billList').addEventListener('click',async event=>{
    const action=event.target.closest('[data-bill-action]');if(!action)return;
    const bill=state.bills.find(item=>String(item.id)===action.dataset.id);if(!bill)return;
    if(action.dataset.billAction==='edit')return openBillModal(bill);
    if(action.dataset.billAction==='pay'){
      resetTransactionEdit();state.prefillAccountId=null;selectType('expense');
      setAmountInput(Math.round(bill.amountAvg||bill.amountMax||bill.amountMin)||'');
      $('#txnNote').value=bill.name;
      await ensureBillOptions();$('#txnBill').value=String(bill.id);setAdvancedOpen(true);
      $('#addTxnModal').classList.add('open');ensureCategories();$('#txnAmount').focus();return;
    }
    if(action.dataset.billAction==='delete'){
      if(!confirm(`Xóa hóa đơn định kỳ “${bill.name}”? Các giao dịch đã ghi vẫn được giữ lại.`))return;
      action.disabled=true;
      try{await api(`/bills/${bill.id}`,{method:'DELETE'});toast('Đã xóa hóa đơn.');state.billOptions=null;await loadBills()}catch(error){toast(error.message,true);action.disabled=false}
    }
  });
  const initialHash=location.hash.slice(1),[initialPage,initialQuery='']=initialHash.split('?'),initialReport=initialPage.match(/^reports-(overview|expense|income|cashflow|budget|debt)$/);if(initialPage==='transactions'&&initialQuery){const params=new URLSearchParams(initialQuery),period=params.get('period'),type=params.get('type'),category=params.get('category')||'',subcategory=params.get('subcategory')||'';if(period&&[...$('#txnPeriod').options].some(option=>option.value===period))$('#txnPeriod').value=period;if(type&&[...$('#txnTypeFilter').options].some(option=>option.value===type))$('#txnTypeFilter').value=type;if(category)$('#txnCategoryFilter').dataset.pending=transactionCategoryValue(category,subcategory);$('#txnSearch').value=params.get('search')||''}if(initialReport){state.reportView=initialReport[1];$('#nav-reports').click()}else if(['dashboard','wallet','transactions','bills','reports'].includes(initialPage))$(`#nav-${initialPage}`)?.click();
  if(initialPage==='add-transaction'){$('#nav-transactions')?.click();selectType('expense');$('#addTxnModal').classList.add('open');ensureCategories()}
  $('#txnDate').addEventListener('blur',()=>{const parsed=parseVietnamDateTime($('#txnDate').value);if(parsed)$('#txnDate').value=parsed.display});
  $('#txnDatePickerBtn').addEventListener('click',()=>{const picker=$('#txnDatePicker'),parsed=parseVietnamDateTime($('#txnDate').value);picker.value=parsed?parsed.iso:formatDateTimeLocal(new Date());try{picker.showPicker()}catch{picker.focus()}});
  $('#txnDatePicker').addEventListener('change',event=>{const match=event.target.value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);if(!match)return;const [year,month,day,hour,minute]=match.slice(1).map(Number);$('#txnDate').value=formatVietnamDateTime(new Date(year,month-1,day,hour,minute))});
  const now=new Date();$('#txnMonth').value=now.toISOString().slice(0,7);$('#budgetMonth').value=currentMonth();$('#billMonth').value=currentMonth();$('#txnDate').value=formatVietnamDateTime(now); lucide.createIcons();state.booted=true;loadProfiles();load();
});
