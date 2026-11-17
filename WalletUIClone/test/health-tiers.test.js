// Chạy: cd WalletUIClone && node --test test/health-tiers.test.js
// Số tháng sống được: tài sản cố định đặt theo tên (accountGroups.fixed, vd. nhà đang ở) chỉ tính vào nhóm 3, kể cả khi có ghi chú đầu tư bất động sản.
const test=require('node:test');
const assert=require('node:assert/strict');
const health=require('../health');
const config=require('../health-config.json');

const account=(id,name,balance,notes='')=>({id:String(id),name,balance,notes,typeLabel:'defaultAsset',type:'asset',active:true,includeNetWorth:true});
function build(fixed){
  const cfg={...config,accountGroups:{...config.accountGroups,fixed}};
  const assets=[account(1,'VCB',100_000_000),account(2,'Nhà HV3',4_000_000_000,'[FINWEALTH_INVEST]{"kind":"realEstate"}'),account(3,'Đất Tây Ninh',1_000_000_000,'[FINWEALTH_INVEST]{"kind":"realEstate"}')];
  const transactions=[{id:'1',type:'withdrawal',date:'2026-10-05T00:00:00+07:00',amount:50_000_000,sourceId:'1',destinationId:'99',category:'Ăn uống',description:'x',tags:[]}];
  return health.buildHealth({today:'2026-11-17',config:cfg,assets,liabilities:[],transactions,budgets:null,prices:{}}).runway.now;
}

test('nhà đang ở (tên trong accountGroups.fixed) rời nhóm 2, vẫn nằm trong nhóm 3; đất đầu tư giữ ở nhóm 2',()=>{
  const before=build(['xe oto']),after=build(['xe oto','Nhà HV3']);
  assert.equal(before.tier2-after.tier2,4_000_000_000);
  assert.equal(after.tier3,before.tier3,'nhóm 3 không đổi');
  assert.equal(after.tier2,after.tier1+1_000_000_000,'đất Tây Ninh vẫn ở nhóm 2');
});

test('cấu hình thật có Nhà HV3 trong nhóm cố định và mục tiêu tỷ lệ tiết kiệm 50%',()=>{
  assert.ok(config.accountGroups.fixed.includes('Nhà HV3'));
  assert.equal(config.savingsRateTarget,50);
});
