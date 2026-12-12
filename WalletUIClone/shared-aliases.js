// Bảng bí danh CHUNG của cả 4 dự án, do comm-radar giữ (chủ sửa ở trang /aliases của comm-radar).
// Ở đây chỉ ĐỌC qua API GET /internal/aliases (token chỉ đọc ALIASES_READ_TOKEN bên comm-radar); KHÔNG đọc DB hay file
// của comm-radar. Giữ một bản sao (bộ nhớ + tệp quyền 600) để comm-radar tắt thì việc che tên vẫn chạy với bản cũ.
//
// Biến môi trường (để trống COMM_RADAR_ALIASES_URL = tắt, chỉ dùng MCP_MEMBER_ALIASES như trước):
//   COMM_RADAR_ALIASES_URL    vd. http://100.x.y.z:8710/internal/aliases (ví chạy trong Docker: dùng IP Tailscale của máy)
//   COMM_RADAR_ALIASES_TOKEN  = ALIASES_READ_TOKEN của comm-radar
//   COMM_RADAR_ALIASES_CACHE  tệp bản sao (mặc định: cạnh WALLET_DB_FILE, tên shared-aliases.json)
//   COMM_RADAR_ALIASES_TTL_S  bao lâu hỏi lại một lần (mặc định 60 giây)
// Log chỉ ghi trạng thái / số đếm, không ghi tên người.
'use strict';

const fs=require('node:fs');
const path=require('node:path');

class SharedAliasError extends Error{}

// {entries:[{alias, names:[…]}]} → {tên: bí danh}. Bỏ mục hỏng; một tên thuộc hai bí danh thì giữ cái đầu.
function toAliasMap(body){
  if(!body||!Array.isArray(body.entries))throw new SharedAliasError('dữ liệu bảng bí danh không đúng dạng');
  const out={};
  for(const item of body.entries){
    const alias=String(item?.alias||'').trim();
    if(!alias||alias.length>40||!Array.isArray(item.names))continue;
    for(const raw of item.names){
      const name=String(raw||'').trim();
      if(!name||name.length>100||name.includes(',')||name.includes('='))continue;
      if(!(name in out))out[name]=alias;
    }
  }
  return out;
}

function parseSharedAliasConfig(env=process.env,{dbFile=null}={}){
  const url=String(env.COMM_RADAR_ALIASES_URL||'').trim();
  if(!url)return null;
  let parsed;
  try{parsed=new URL(url)}catch{throw new Error('COMM_RADAR_ALIASES_URL không phải địa chỉ hợp lệ.')}
  if(parsed.protocol!=='http:'&&parsed.protocol!=='https:')throw new Error('COMM_RADAR_ALIASES_URL phải là http:// hoặc https://.');
  const token=String(env.COMM_RADAR_ALIASES_TOKEN||'').trim();
  if(token.length<24)throw new Error('Có COMM_RADAR_ALIASES_URL thì cần COMM_RADAR_ALIASES_TOKEN (ALIASES_READ_TOKEN của comm-radar, ≥ 24 ký tự).');
  const ttl=Number(env.COMM_RADAR_ALIASES_TTL_S);
  const cacheFile=String(env.COMM_RADAR_ALIASES_CACHE||'').trim()||(dbFile?path.join(path.dirname(dbFile),'shared-aliases.json'):null);
  return {url,token,cacheFile,ttlMs:(Number.isFinite(ttl)&&ttl>=5?ttl:60)*1000};
}

function createSharedAliases({url,token,cacheFile=null,ttlMs=60_000,timeoutMs=2_000,fetchImpl=globalThis.fetch,now=Date.now,log=console}){
  let current=null;      // {aliases, version}
  let checkedAt=0;
  let inflight=null;
  let lastState='';

  const note=state=>{if(state!==lastState){lastState=state;log.warn?.(`shared-aliases: ${state}`)}};

  function readCache(){
    if(!cacheFile)return null;
    try{
      const body=JSON.parse(fs.readFileSync(cacheFile,'utf8'));
      return {aliases:toAliasMap(body),version:body.version??null};
    }catch{return null}
  }

  function writeCache(body){
    if(!cacheFile)return;
    const tmp=`${cacheFile}.${process.pid}.tmp`;
    try{
      fs.writeFileSync(tmp,JSON.stringify({entries:body.entries,version:body.version??null}),{mode:0o600});
      fs.renameSync(tmp,cacheFile);
      fs.chmodSync(cacheFile,0o600);
    }catch(error){
      try{fs.unlinkSync(tmp)}catch{}
      note(`không ghi được bản sao (${error.code||'lỗi'})`);
    }
  }

  async function fetchTable(){
    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),timeoutMs);
    try{
      const res=await fetchImpl(url,{headers:{authorization:`Bearer ${token}`,accept:'application/json'},signal:ctrl.signal});
      if(res.status===404)throw new SharedAliasError('comm-radar chưa có bảng bí danh');
      if(!res.ok)throw new SharedAliasError(`comm-radar trả mã ${res.status}`);
      const body=await res.json();
      const aliases=toAliasMap(body);
      return {body,aliases};
    }finally{clearTimeout(timer)}
  }

  async function refresh(){
    try{
      const {body,aliases}=await fetchTable();
      current={aliases,version:body.version??null};
      writeCache(body);
      note(`đã nhận bảng (${Object.keys(aliases).length} tên, phiên bản ${current.version??'?'})`);
    }catch(error){
      if(!current)current=readCache();
      const reason=error instanceof SharedAliasError?error.message:(error.name==='AbortError'?'quá thời gian chờ':'không kết nối được');
      note(`${reason}; ${current?'dùng bản sao cũ':'chưa có bản sao, chỉ dùng MCP_MEMBER_ALIASES (không có thì tên thật)'}`);
    }finally{
      checkedAt=now();
    }
  }

  return {
    // {tên: bí danh} — bản mới nếu hỏi được, không thì bản sao gần nhất, không có gì thì {}.
    async get(){
      if(now()-checkedAt>=ttlMs||!checkedAt){
        inflight=inflight||refresh().finally(()=>{inflight=null});
        await inflight;
      }
      return current?.aliases||{};
    },
    // Gọi khi cần lấy bản mới ngay (vd. sau khi sửa ở comm-radar).
    invalidate(){checkedAt=0},
    status(){return {version:current?.version??null,names:current?Object.keys(current.aliases).length:0,state:lastState}}
  };
}

// Bảng chung + MCP_MEMBER_ALIASES theo khoá tên. Bảng chung thắng khi cùng một tên. (PrivacyGuard nhận hai bảng riêng
// để bảng chung thắng cả mục khoá theo id của MCP_MEMBER_ALIASES.)
function mergeAliases(shared,own){
  return {...(own||{}),...(shared||{})};
}

module.exports={createSharedAliases,parseSharedAliasConfig,toAliasMap,mergeAliases,SharedAliasError};
