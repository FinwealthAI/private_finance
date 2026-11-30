'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('http');
const fs=require('fs');
const os=require('os');
const path=require('path');
const crypto=require('crypto');
const {spawn}=require('child_process');

const internalLoan=require('../internal-loan');
const provision=require('../provision');
const health=require('../health');
const healthConfig=require('../health-config.json');
const {openDatabase}=require('../db');

const freePort=()=>new Promise(resolve=>{const probe=http.createServer();probe.listen(0,'127.0.0.1',()=>{const port=probe.address().port;probe.close(()=>resolve(port))})});

test('internal-loan: marker, buildLegs 4 chiều và đối soát nhóm',()=>{
  const dockerfilePath=path.join(__dirname,'..','Dockerfile');
  if(fs.existsSync(dockerfilePath))assert.ok(fs.readFileSync(dockerfilePath,'utf8').includes('internal-loan.js'),'Dockerfile phải COPY và kiểm cú pháp internal-loan.js');
  const mark=internalLoan.accountMarker('p-madam');
  assert.deepEqual(internalLoan.parseAccountMarker(`Ghi chú\n${mark}`),{profileId:'p-madam'});
  assert.equal(internalLoan.appendAccountMarker('Ghi chú cũ','p-madam'),`Ghi chú cũ\n${mark}`);
  assert.equal(internalLoan.appendAccountMarker(mark,'p-boss'),internalLoan.accountMarker('p-boss'));

  const pair=crypto.randomUUID();
  const extOut=internalLoan.externalId(pair,'out'),extIn=internalLoan.externalId(pair,'in');
  assert.deepEqual(internalLoan.parseExternalId(extOut),{kind:'loan',pair,leg:'out'});
  assert.equal(internalLoan.partnerExternalId(extOut),extIn);
  assert.equal(internalLoan.partnerExternalId(extIn),extOut);

  const ctx={
    pair,amount:50e6,date:'2026-11-20',description:'Vay mua xe',notes:'',
    currentProfile:{id:'p-boss',name:'Boss',label:'Boss'},
    partnerProfile:{id:'p-madam',name:'Madam',label:'Madam'},
    localAccount:{id:'10'},partnerAccount:{id:'300'},
    localDebt:{id:'501'},partnerDebt:{id:'502'}
  };
  const lend=internalLoan.buildLegs({...ctx,uiType:'lend'});
  assert.equal(lend.local.type,'withdrawal');
  assert.equal(lend.local.source_id,'10');assert.equal(lend.local.destination_id,'501');
  assert.equal(lend.local.category_name,'Cho vay');
  assert.ok(lend.local.tags.includes('wallet-ui:lend')&&lend.local.tags.includes(internalLoan.INTERNAL_LOAN_FLAG));
  assert.equal(lend.partner.type,'deposit');
  assert.equal(lend.partner.source_id,'502');assert.equal(lend.partner.destination_id,'300');
  assert.equal(lend.partner.category_name,'Đi vay');
  assert.ok(lend.partner.tags.includes('wallet-ui:borrow')&&lend.partner.tags.includes(internalLoan.INTERNAL_LOAN_FLAG));
  assert.equal(internalLoan.parseTxnMarker(lend.local.notes).partner,'p-madam');
  assert.equal(internalLoan.parseTxnMarker(lend.partner.notes).partner,'p-boss');

  const repay=internalLoan.buildLegs({...ctx,uiType:'repay'});
  assert.equal(repay.local.type,'withdrawal');assert.equal(repay.local.category_name,'Trả nợ');
  assert.equal(repay.partner.type,'deposit');assert.equal(repay.partner.category_name,'Thu nợ');

  const labels=new Map([['p-boss','Boss'],['p-madam','Madam'],['p-house','Gia đình']]);
  const rec=internalLoan.reconcileGroupInternal([
    {id:'1',profileId:'p-boss',counterpartyProfileId:'p-madam',balance:50e6},
    {id:'2',profileId:'p-madam',counterpartyProfileId:'p-boss',balance:-50e6},
    {id:'3',profileId:'p-boss',counterpartyProfileId:'p-house',balance:10e6},
    {id:'4',profileId:'p-house',counterpartyProfileId:'p-boss',balance:-6e6},
    {id:'5',profileId:'p-madam',counterpartyProfileId:'p-house',balance:0},
    {id:'6',profileId:'p-house',counterpartyProfileId:'p-madam',balance:0}
  ],labels);
  assert.equal(rec.pairs.length,2,'cặp đã tất toán về 0 không hiện');
  assert.equal(rec.totalMatched,50e6);
  assert.equal(rec.unmatchedCount,1);
  assert.equal(rec.pairs[0].matched,true);assert.equal(rec.pairs[0].lenderLabel,'Boss');assert.equal(rec.pairs[0].borrowerLabel,'Madam');
  assert.equal(rec.pairs[1].matched,false);assert.equal(rec.pairs[1].diff,4e6);
});

test('provision & health: miễn dự phòng vay nội bộ và loại trừ công nợ nội bộ trong nhóm',()=>{
  const cfg=provision.settings(healthConfig);
  const internalDebtor={id:'100',name:'Madam',counterpartyProfileId:'p-madam',events:[{date:'2024-01-01',delta:50e6}],override:null};
  const externalDebtor={id:'101',name:'Bạn ngoài',counterpartyProfileId:null,events:[{date:'2024-01-01',delta:50e6}],override:null};
  assert.equal(provision.isExcluded(internalDebtor,cfg),true);
  assert.equal(provision.isExcluded(externalDebtor,cfg),false);
  const steps=provision.planProvisions({debtors:[internalDebtor,externalDebtor],existing:[],today:'2026-11-30',cfg});
  assert.ok(steps.every(step=>step.debtor==='101'),'không trích lập dự phòng cho khoản vay nội bộ dù quá 12 tháng');
  assert.ok(steps.some(step=>step.debtor==='101'&&step.amount===50e6),'khách nợ ngoài quá 12 tháng vẫn trích lập 100%');

  const assets=[
    {id:'1',name:'VCB Boss',type:'asset',typeLabel:'defaultAsset',group:'cash',balance:50e6,active:true,includeNetWorth:true,notes:''},
    {id:'2',name:'VCB Madam',type:'asset',typeLabel:'defaultAsset',group:'cash',balance:50e6,active:true,includeNetWorth:true,notes:''}
  ];
  const liabilities=[
    {id:'10',name:'Madam',type:'liability',group:'liability',balance:50e6,active:true,includeNetWorth:true,profileId:'p-boss',counterpartyProfileId:'p-madam',notes:internalLoan.accountMarker('p-madam')},
    {id:'11',name:'Boss',type:'liability',group:'liability',balance:-50e6,active:true,includeNetWorth:true,profileId:'p-madam',counterpartyProfileId:'p-boss',notes:internalLoan.accountMarker('p-boss')},
    {id:'12',name:'Quỹ đen',type:'liability',group:'liability',balance:20e6,active:true,includeNetWorth:true,profileId:'p-boss',counterpartyProfileId:'p-fund',notes:internalLoan.accountMarker('p-fund')},
    {id:'13',name:'Ngân hàng ABC',type:'liability',group:'liability',balance:-10e6,active:true,includeNetWorth:true,profileId:'p-boss',counterpartyProfileId:null,notes:''}
  ];
  const pair=crypto.randomUUID();
  const transactions=[
    {id:'t1',type:'deposit',date:'2026-10-05',amount:100e6,category:'Lương',sourceId:'999',destinationId:'1',tags:[]},
    {id:'t2',type:'withdrawal',date:'2026-10-10',amount:10e6,category:'Trả nợ',sourceId:'2',destinationId:'11',tags:['wallet-ui:repay',internalLoan.INTERNAL_LOAN_FLAG],notes:internalLoan.txnMarker({pair,leg:'out',action:'repay',owner:'p-madam',partner:'p-boss'}),internalLoan:{pair,leg:'out',action:'repay',owner:'p-madam',partner:'p-boss'}},
    {id:'t3',type:'withdrawal',date:'2026-10-15',amount:5e6,category:'Trả nợ',sourceId:'1',destinationId:'13',tags:['wallet-ui:repay'],notes:''}
  ];

  // Cả nhà (gồm Boss + Madam, KHÔNG gồm Quỹ đen): loại trừ Boss↔Madam, giữ Boss→Quỹ đen (ngoài nhóm) và Ngân hàng ABC.
  const family=health.buildHealth({today:'2026-11-30',config:healthConfig,assets,liabilities,transactions,budgets:null,prices:{},members:['Boss','Madam'],memberIds:['p-boss','p-madam']});
  assert.equal(family.debt.receivables,20e6,'chỉ tính khoản cho Quỹ đen (ngoài Cả nhà), không cộng 50tr Boss cho Madam vay');
  assert.equal(family.debt.total,10e6,'chỉ tính nợ ngoài Ngân hàng ABC, không cộng 50tr Madam nợ Boss');
  assert.equal(family.netWorth.current,110e6,'100tr tiền mặt + 20tr phải thu ngoài - 10tr nợ ngoài = 110tr');
  assert.equal(Math.round(family.debt.monthlyRepay*6),5e6,'trả nợ nội bộ Madam→Boss không đội tỷ lệ Trả nợ/Thu nhập của nhóm');

  // Tất cả (gồm thêm Quỹ đen): loại trừ luôn khoản Boss→Quỹ đen!
  const all=health.buildHealth({today:'2026-11-30',config:healthConfig,assets,liabilities,transactions,budgets:null,prices:{},members:['Boss','Madam','Quỹ đen'],memberIds:['p-boss','p-madam','p-fund']});
  assert.equal(all.debt.receivables,0,'khi Quỹ đen cùng nhóm thì khoản Boss→Quỹ đen cũng được loại trừ');
  assert.equal(all.debt.total,10e6);
});

// ---- Firefly giả hỗ trợ đầy đủ asset + liability + transaction search/delete/put cho integration test ----
function startLoanFakeFirefly(){
  const OWNER='owner@example.test',MADAM='madam@example.test';
  const T={boss:'b'.repeat(64),madam:'m'.repeat(64),house:'h'.repeat(64),fund:'f'.repeat(64),other:'o'.repeat(64)};
  const users={[T.boss]:{email:OWNER,role:'owner'},[T.house]:{email:OWNER,role:'owner'},[T.fund]:{email:OWNER,role:'owner'},[T.other]:{email:OWNER,role:'owner'},[T.madam]:{email:MADAM,role:'user'}};
  const accounts=new Map(),txns=new Map();
  let nextAcc=500,nextTx=9000;
  const add=(token,id,name,balance,type='asset',extra={})=>accounts.set(String(id),{token,id:String(id),name,balance,type,role:type==='asset'?(extra.role||'defaultAsset'):'debt',liabilityDirection:extra.liabilityDirection||null,notes:extra.notes||'',active:true});
  add(T.boss,10,'Ví VPB Boss',100e6);
  add(T.madam,20,'Ví TCB Madam',30e6);
  add(T.house,30,'Ví Gia đình',40e6);
  add(T.fund,40,'Ví Quỹ đen',25e6);
  add(T.other,50,'Ví Ngoài nhóm',15e6);

  const viewAcc=item=>({id:item.id,type:'accounts',attributes:{name:item.name,type:item.type,account_role:item.role,liability_direction:item.liabilityDirection,current_balance:String(item.balance),active:item.active,include_net_worth:true,notes:item.notes,currency_code:'VND'}});
  const viewTx=item=>({id:item.id,type:'transactions',attributes:{transactions:[{transaction_journal_id:item.journalId,type:item.type,date:item.date,amount:String(item.amount),description:item.description,category_name:item.category_name||'',source_id:item.source_id,destination_id:item.destination_id,source_name:accounts.get(item.source_id)?.name||'',destination_name:accounts.get(item.destination_id)?.name||'',tags:item.tags||[],external_id:item.external_id||null,notes:item.notes||''}]}});
  const json=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body))};

  const server=http.createServer((req,res)=>{
    let raw='';req.on('data',chunk=>raw+=chunk);
    req.on('end',()=>{
      const token=String(req.headers.authorization||'').replace(/^Bearer /,''),url=new URL(req.url,'http://x'),route=url.pathname.replace(/^\/api\/v1/,''),body=raw?JSON.parse(raw):null;
      if(!users[token])return json(res,401,{message:'Unauthenticated.'});
      if(route==='/about/user')return json(res,200,{data:{attributes:users[token]}});
      if(req.method==='GET'&&route==='/accounts'){
        const wanted=url.searchParams.get('type');
        const matchType=item=>wanted==='liabilities'?item.type==='liability':wanted==='asset'?item.type==='asset':true;
        return json(res,200,{data:[...accounts.values()].filter(item=>item.token===token&&matchType(item)).map(viewAcc),meta:{pagination:{total_pages:1}}});
      }
      const accOne=route.match(/^\/accounts\/(\d+)$/);
      if(accOne){
        const item=accounts.get(accOne[1]);if(!item||item.token!==token)return json(res,404,{message:'Not found'});
        if(req.method==='GET')return json(res,200,{data:viewAcc(item)});
        if(req.method==='PUT'){item.name=body.name||item.name;if(body.notes!==undefined)item.notes=body.notes;if(body.active!==undefined)item.active=body.active;return json(res,200,{data:viewAcc(item)})}
      }
      const accTx=route.match(/^\/accounts\/(\d+)\/transactions$/);
      if(accTx&&req.method==='GET'){
        const id=accTx[1];
        const list=[...txns.values()].filter(t=>t.token===token&&(t.source_id===id||t.destination_id===id)).map(viewTx);
        return json(res,200,{data:list,meta:{pagination:{total_pages:1}}});
      }
      if(req.method==='POST'&&route==='/accounts'){
        const id=String(nextAcc++);
        accounts.set(id,{token,id,name:body.name,balance:0,type:body.type==='liability'?'liability':'asset',role:body.account_role||'debt',liabilityDirection:body.liability_direction||null,notes:body.notes||'',active:true});
        return json(res,200,{data:viewAcc(accounts.get(id))});
      }
      if(req.method==='GET'&&route==='/transactions'){
        return json(res,200,{data:[...txns.values()].filter(t=>t.token===token).map(viewTx),meta:{pagination:{total_pages:1}}});
      }
      if(req.method==='GET'&&route==='/search/transactions'){
        const q=url.searchParams.get('query')||'';
        const match=q.match(/external_id_is:"([^"]+)"/);
        const ext=match?match[1]:'';
        const list=[...txns.values()].filter(t=>t.token===token&&t.external_id===ext).map(viewTx);
        return json(res,200,{data:list,meta:{pagination:{total_pages:1}}});
      }
      const txOne=route.match(/^\/transactions\/(\d+)$/);
      if(txOne){
        const item=txns.get(txOne[1]);if(!item||item.token!==token)return json(res,404,{message:'Not found'});
        if(req.method==='GET')return json(res,200,{data:viewTx(item)});
        if(req.method==='DELETE'){
          const src=accounts.get(item.source_id),dst=accounts.get(item.destination_id);
          if(src)src.balance+=item.amount;
          if(dst)dst.balance-=item.amount;
          txns.delete(txOne[1]);
          res.writeHead(204);return res.end();
        }
      }
      if(req.method==='POST'&&route==='/transactions'){
        const txn=body.transactions[0];
        if(String(txn.description||'').includes('LỖI_CHÂN_2')&&token===T.madam)return json(res,422,{message:'Từ chối chân 2 (giả).'});
        const src=accounts.get(String(txn.source_id)),dst=accounts.get(String(txn.destination_id));
        if(!src||src.token!==token||!dst||dst.token!==token)return json(res,422,{message:'Tài khoản không thuộc user này.'});
        const amount=Number(txn.amount);
        src.balance-=amount;dst.balance+=amount;
        const id=String(nextTx++),journalId=String(Number(id)+10000);
        txns.set(id,{token,id,journalId,type:txn.type,date:txn.date,amount,description:txn.description,category_name:txn.category_name,source_id:String(txn.source_id),destination_id:String(txn.destination_id),tags:txn.tags||[],external_id:txn.external_id||null,notes:txn.notes||''});
        return json(res,200,{data:viewTx(txns.get(id))});
      }
      return json(res,200,{data:[],meta:{pagination:{total_pages:1}}});
    });
  });
  return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve({url:`http://127.0.0.1:${server.address().port}`,accounts,txns,T,OWNER,MADAM,close:()=>new Promise(done=>server.close(done))})));
}

test('Vay nội bộ qua HTTP server: phân quyền theo nhóm, tự tạo sổ nợ 2 bên, loại trừ báo cáo nhóm, sửa/xóa đồng bộ và rollback',{timeout:120_000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fw-loan-')),dbFile=path.join(dir,'wallet.db'),profilesFile=path.join(dir,'profiles.json');
  const firefly=await startLoanFakeFirefly(),port=await freePort();
  const {T,OWNER,MADAM}=firefly;
  const P={boss:'p-boss',madam:'p-madam',house:'p-house',fund:'p-fund',other:'p-other',family:'g-family',all:'g-all'};
  fs.writeFileSync(profilesFile,JSON.stringify({
    profiles:[
      {id:P.boss,name:'Boss',token:T.boss,contributor:'Boss'},
      {id:P.madam,name:'Madam',token:T.madam,contributor:'Madam'},
      {id:P.house,name:'Gia đình Sonic',token:T.house,common:true,contributor:'Gia đình Sonic'},
      {id:P.fund,name:'Quỹ đen',token:T.fund,fund:true,fundOwner:P.boss,contributor:'Quỹ đen'},
      {id:P.other,name:'Ngoài nhóm',token:T.other,contributor:'Ngoài nhóm'}
    ],
    groups:[
      {id:P.family,name:'Cả nhà',members:[P.boss,P.madam,P.house],anyMember:true},
      {id:P.all,name:'Tất cả',members:[P.boss,P.madam,P.house,P.fund]}
    ]
  }));
  for(const name of ['gold-price.json','fx-rates.json'])fs.writeFileSync(path.join(dir,name),'{}');

  const store=openDatabase(dbFile);
  const hash=token=>crypto.createHash('sha256').update(token).digest('hex');
  const sessions={boss:crypto.randomBytes(32).toString('hex'),madam:crypto.randomBytes(32).toString('hex')};
  const expiresAt=new Date(Date.now()+3600_000).toISOString();
  store.createAuthSession({tokenHash:hash(sessions.boss),email:OWNER,owner:true,profileIds:[],expiresAt});
  store.createAuthSession({tokenHash:hash(sessions.madam),email:MADAM,owner:false,profileIds:[P.madam],expiresAt});

  const server=spawn(process.execPath,[path.join(__dirname,'..','server.js')],{
    env:{...process.env,PORT:String(port),FIREFLY_URL:firefly.url,FIREFLY_TOKEN:T.boss,FIREFLY_PROFILES_FILE:profilesFile,WALLET_DB_FILE:dbFile,GOLD_PRICE_CACHE_FILE:path.join(dir,'gold-price.json'),FX_RATES_CACHE_FILE:path.join(dir,'fx-rates.json'),ALLOWED_HOSTS:'localhost,127.0.0.1',ANTHROPIC_API_KEY:'',MAIL_SINK_PORT:'',SMTP_HOST:''},
    stdio:['ignore','pipe','pipe']
  });
  t.after(async()=>{server.kill();await firefly.close();fs.rmSync(dir,{recursive:true,force:true})});

  const call=(method,url,{session='boss',profile=P.boss,body}={})=>new Promise((resolve,reject)=>{
    const payload=body?JSON.stringify(body):null;
    const req=http.request({host:'127.0.0.1',port,path:url,method,headers:{Host:'localhost','Content-Type':'application/json',Cookie:`finwealth_session=${sessions[session]}; finwealth_profile=${profile}`,...(payload?{'Content-Length':Buffer.byteLength(payload)}:{})}},res=>{
      let raw='';res.on('data',chunk=>raw+=chunk);res.on('end',()=>{let parsed=null;try{parsed=JSON.parse(raw)}catch{}resolve({status:res.statusCode,body:parsed,raw})});
    });
    req.on('error',reject);if(payload)req.write(payload);req.end();
  });
  for(let i=0;i<100;i++){try{const res=await call('GET','/api/profiles');if(res.status===200)break}catch{}await new Promise(resolve=>setTimeout(resolve,100))}

  await t.test('Danh sách đối tượng Nội bộ chỉ hiện user cùng nhóm mà user đang login được phép xem',async()=>{
    const bossOpts=await call('GET','/api/internal-loan/options',{session:'boss',profile:P.boss});
    assert.equal(bossOpts.status,200,bossOpts.raw);
    const bossPartnerIds=bossOpts.body.data.partners.map(p=>p.profileId).sort();
    assert.deepEqual(bossPartnerIds,[P.fund,P.house,P.madam],'Boss thấy Madam, Gia đình Sonic và Quỹ đen; không thấy chính mình và Ngoài nhóm');

    const madamOpts=await call('GET','/api/internal-loan/options',{session:'madam',profile:P.madam});
    assert.equal(madamOpts.status,200,madamOpts.raw);
    const madamPartnerIds=madamOpts.body.data.partners.map(p=>p.profileId).sort();
    assert.deepEqual(madamPartnerIds,[P.boss,P.house],'Madam chỉ thấy Boss và Gia đình Sonic, tuyệt đối không thấy Quỹ đen hay Ngoài nhóm');

    // Madam cố gửi yêu cầu vay nội bộ tới Quỹ đen → bị chặn 400
    const forbidden=await call('POST','/api/internal-loan',{session:'madam',profile:P.madam,body:{uiType:'lend',partnerProfileId:P.fund,localAccountId:'20',partnerAccountId:'40',amount:1e6,date:'2026-11-20'}});
    assert.equal(forbidden.status,400);
  });

  let legBossId=null,legMadamId=null;
  await t.test('Boss cho Madam vay 50tr: tự tạo sổ nợ 2 bên, ghi 2 chân, loại trừ đúng trong Cả nhà',async()=>{
    const created=await call('POST','/api/internal-loan',{session:'boss',profile:P.boss,body:{uiType:'lend',partnerProfileId:P.madam,localAccountId:'10',partnerAccountId:'20',amount:50e6,date:'2026-11-20T10:00',description:'Boss cho Madam vay'}});
    assert.equal(created.status,201,created.raw);
    legBossId=created.body.data.from.id;
    legMadamId=created.body.data.to.id;
    assert.equal(firefly.accounts.get('10').balance,50e6,'Ví Boss giảm 50tr');
    assert.equal(firefly.accounts.get('20').balance,80e6,'Ví Madam tăng 50tr');
    assert.equal(firefly.accounts.get(created.body.data.from.debtId).balance,50e6,'Sổ nợ Madam bên Boss +50tr');
    assert.equal(firefly.accounts.get(created.body.data.to.debtId).balance,-50e6,'Sổ nợ Boss bên Madam -50tr');

    // Báo cáo nợ hồ sơ Boss: hiện Madam 50tr (nội bộ, miễn dự phòng)
    const bossDebt=await call('GET','/api/debt-report?refresh=1',{session:'boss',profile:P.boss});
    assert.equal(bossDebt.status,200);
    assert.equal(bossDebt.body.data.lending.outstanding,50e6);
    assert.equal(bossDebt.body.data.lending.rows[0].internal,true);
    assert.equal(bossDebt.body.data.lending.rows[0].excluded,true);
    assert.equal(bossDebt.body.data.lending.rows[0].provision,0);

    // Báo cáo nợ hồ sơ Cả nhà: loại trừ khỏi lending/owing, tách sang internal khớp 2 hồ sơ
    const familyDebt=await call('GET','/api/debt-report?refresh=1',{session:'boss',profile:P.family});
    assert.equal(familyDebt.status,200);
    assert.equal(familyDebt.body.data.lending.outstanding,0,'Cả nhà không phồng phải thu');
    assert.equal(familyDebt.body.data.owing.outstanding,0,'Cả nhà không phồng nợ phải trả');
    assert.equal(familyDebt.body.data.internal.pairs.length,1);
    assert.equal(familyDebt.body.data.internal.pairs[0].matched,true);
    assert.equal(familyDebt.body.data.internal.pairs[0].amount,50e6);
    assert.equal(familyDebt.body.data.internal.pairs[0].lenderLabel,'Boss');
    assert.equal(familyDebt.body.data.internal.pairs[0].borrowerLabel,'Madam');
  });

  await t.test('Madam trả nợ Boss 20tr: dùng lại sổ nợ đã tạo, cập nhật còn 30tr ở cả 2 bên',async()=>{
    const repay=await call('POST','/api/internal-loan',{session:'madam',profile:P.madam,body:{uiType:'repay',partnerProfileId:P.boss,localAccountId:'20',partnerAccountId:'10',amount:20e6,date:'2026-11-25',description:'Madam trả bớt'}});
    assert.equal(repay.status,201,repay.raw);
    assert.equal(firefly.accounts.get('10').balance,70e6);
    assert.equal(firefly.accounts.get('20').balance,60e6);
    const familyDebt=await call('GET','/api/debt-report?refresh=1',{session:'boss',profile:P.family});
    assert.equal(familyDebt.body.data.internal.pairs[0].amount,30e6);
    assert.equal(familyDebt.body.data.internal.pairs[0].matched,true);
  });

  await t.test('Chặn sửa từng chân (409), xóa 1 chân tự động xóa chân kia, lỗi chân 2 rollback chân 1',async()=>{
    const editRes=await call('PUT',`/api/transactions/${legBossId}`,{session:'boss',profile:P.boss,body:{uiType:'lend',amount:1e6,date:'2026-11-20'}});
    assert.equal(editRes.status,409,'không cho sửa 1 chân riêng lẻ');

    // Lỗi ở chân 2 → rollback chân 1, số dư không đổi
    const bossBalBefore=firefly.accounts.get('10').balance;
    const failRes=await call('POST','/api/internal-loan',{session:'boss',profile:P.boss,body:{uiType:'lend',partnerProfileId:P.madam,localAccountId:'10',partnerAccountId:'20',amount:5e6,date:'2026-11-26',description:'LỖI_CHÂN_2'}});
    assert.equal(failRes.status,422);
    assert.equal(firefly.accounts.get('10').balance,bossBalBefore,'chân 1 đã được rollback hoàn toàn');

    // Xóa chân bên Boss → chân bên Madam cũng tự xóa theo
    assert.ok(firefly.txns.has(legBossId)&&firefly.txns.has(legMadamId));
    const delRes=await call('DELETE',`/api/transactions/${legBossId}`,{session:'boss',profile:P.boss});
    assert.equal(delRes.status,204);
    assert.equal(firefly.txns.has(legBossId),false);
    assert.equal(firefly.txns.has(legMadamId),false,'chân đối ứng bên Madam đã bị xóa đồng bộ');
  });

  await t.test('Sửa bút toán: lấy chi tiết chân đối ứng, sửa 2 chân và nâng cấp bút toán nợ cũ (1 chân) sang vay nội bộ (2 chân)',async()=>{
    // 1. Tạo bút toán nợ cũ 1 chân (Đi vay từ "Vợ" 60tr)
    const oldDebt=await call('POST','/api/debt-accounts',{session:'boss',profile:P.boss,body:{name:'Vợ',direction:'debit'}});
    assert.equal(oldDebt.status,201,oldDebt.raw);
    const oldDebtId=String(oldDebt.body.data.id);
    const legacy=await call('POST','/api/transactions',{session:'boss',profile:P.boss,body:{uiType:'borrow',amount:60e6,date:'2026-11-19T15:24',description:'Tạm mượn',sourceId:oldDebtId,destinationId:'10'}});
    assert.equal(legacy.status,201,legacy.raw);
    const legacyId=String(legacy.body.data.id);
    assert.equal(firefly.accounts.get(oldDebtId).balance,-60e6);

    // 2. Nâng cấp bút toán cũ sang vay nội bộ 2 chân (Boss đi vay Madam 60tr)
    const upgraded=await call('PUT',`/api/internal-loan/${legacyId}`,{session:'boss',profile:P.boss,body:{uiType:'borrow',partnerProfileId:P.madam,localAccountId:'10',partnerAccountId:'20',amount:60e6,date:'2026-11-19T15:24',description:'Tạm mượn'}});
    assert.equal(upgraded.status,200,upgraded.raw);
    assert.equal(upgraded.body.data.upgradedFromLegacy,true);
    assert.equal(firefly.txns.has(legacyId),false,'bút toán cũ 1 chân đã bị thay thế');
    assert.equal(firefly.accounts.get(oldDebtId).balance,0,'sổ nợ cũ "Vợ" đã về 0');

    // 3. Lấy chi tiết chân đối ứng khi mở form sửa (GET /api/internal-loan/:id)
    const newId=upgraded.body.data.from.id;
    const detail=await call('GET',`/api/internal-loan/${newId}`,{session:'boss',profile:P.boss});
    assert.equal(detail.status,200,detail.raw);
    assert.equal(detail.body.data.isInternalLoan,true);
    assert.equal(detail.body.data.partnerProfileId,P.madam);
    assert.equal(detail.body.data.partnerAccountId,'20');

    // 4. Sửa số tiền 60tr -> 45tr đồng bộ cả 2 hồ sơ
    const edited=await call('PUT',`/api/internal-loan/${newId}`,{session:'boss',profile:P.boss,body:{uiType:'borrow',partnerProfileId:P.madam,localAccountId:'10',partnerAccountId:'20',amount:45e6,date:'2026-11-19T15:24',description:'Tạm mượn (đã sửa)'}});
    assert.equal(edited.status,200,edited.raw);
    assert.equal(edited.body.data.upgradedFromLegacy,false);
    assert.equal(firefly.txns.has(newId),false,'chân cũ bên Boss đã được thay');
    assert.equal(firefly.txns.has(upgraded.body.data.to.id),false,'chân cũ bên Madam đã được thay');
  });

  await t.test('Tạo tài khoản thanh khoản mới (POST /api/asset-accounts) ở hồ sơ chung Sonic House và chặn trùng tên',async()=>{
    const res=await call('POST','/api/asset-accounts',{session:'boss',profile:P.house,body:{name:'Quỹ chi tiêu gia đình',accountRole:'defaultAsset',openingBalance:0,openingDate:'2026-11-30',includeNetWorth:true}});
    assert.equal(res.status,201,res.raw);
    assert.equal(res.body.data.name,'Quỹ chi tiêu gia đình');
    const dup=await call('POST','/api/asset-accounts',{session:'boss',profile:P.house,body:{name:'Quỹ chi tiêu gia đình',accountRole:'defaultAsset'}});
    assert.equal(dup.status,400,'chặn trùng tên tài khoản');
  });
});
