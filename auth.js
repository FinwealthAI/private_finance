// Đăng nhập Finwealth bằng tài khoản Firefly. Firefly không có API kiểm tra mật khẩu nên email/mật khẩu được thử qua trang đăng nhập web của nó;
// Finwealth chỉ lấy kết quả đúng/sai rồi tự cấp phiên riêng, không lưu mật khẩu.
const crypto=require('crypto');

const SESSION_COOKIE='finwealth_session';
const SESSION_MS=30*24*3600_000;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const newSessionToken=()=>crypto.randomBytes(32).toString('hex');
const sessionCookie=(token,maxAgeSeconds)=>`${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}`;

// Đếm số lần thất bại theo khóa (địa chỉ, email...) trong cửa sổ trượt windowMs; quá max thì khóa tới khi lần thất bại cũ nhất hết hạn.
function createFailureLimiter({max,windowMs}){
  const failures=new Map();
  const recent=(list,now)=>list.filter(time=>now-time<windowMs);
  return {
    // Số giây phải chờ trước khi được thử tiếp; 0 là được thử.
    wait(key,now=Date.now()){
      const mine=recent(failures.get(key)||[],now);
      if(mine.length)failures.set(key,mine);else failures.delete(key);
      return mine.length>=max?Math.max(1,Math.ceil((mine[0]+windowMs-now)/1000)):0;
    },
    fail(key,now=Date.now()){
      if(failures.size>500)for(const [name,list] of failures)if(!recent(list,now).length)failures.delete(name);
      failures.set(key,[...recent(failures.get(key)||[],now),now]);
    },
    reset(key){failures.delete(key)}
  };
}

// Trả {ok:true}, {ok:false} (sai thông tin), {ok:false,mfa:true} (tài khoản bật xác thực 2 lớp) hoặc {ok:false,locked:true}; ném lỗi nếu không nói chuyện được với Firefly.
// Firefly tự khóa một email sau vài lần sai và khi đó cố ý "ngủ" tới hết thời gian khóa mới trả lời, nên POST /login quá timeoutMs được coi là bị khóa.
async function verifyFireflyLogin(fireflyUrl,email,password,timeoutMs=10000){
  const jar=new Map();
  const remember=response=>{for(const line of response.headers.getSetCookie()){const [pair]=line.split(';'),eq=pair.indexOf('=');if(eq>0)jar.set(pair.slice(0,eq).trim(),pair.slice(eq+1).trim())}};
  const call=async(target,options={})=>{
    const response=await fetch(fireflyUrl+target,{redirect:'manual',signal:AbortSignal.timeout(timeoutMs),...options,headers:{Accept:'text/html',Cookie:[...jar].map(([name,value])=>`${name}=${value}`).join('; '),...(options.headers||{})}});
    remember(response);return response;
  };
  const redirectTarget=response=>{const location=response.headers.get('location');if(response.status<300||response.status>=400||!location)return null;const parsed=new URL(location,fireflyUrl);return parsed.pathname+parsed.search};
  const unavailable=status=>Object.assign(new Error(`Firefly không phản hồi đúng (HTTP ${status}).`),{status:502});

  const form=await call('/login');
  if(form.status!==200)throw unavailable(form.status);
  const csrf=(await form.text()).match(/<input[^>]*name="_token"[^>]*value="([^"]+)"/)?.[1];
  if(!csrf)throw Object.assign(new Error('Không đọc được biểu mẫu đăng nhập của Firefly.'),{status:502});
  let posted;
  try{posted=await call('/login',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({_token:csrf,email,password}).toString()})}
  catch(error){if(error.name==='TimeoutError')return {ok:false,locked:true};throw error}
  if(posted.status>=500)throw unavailable(posted.status);
  const after=redirectTarget(posted);
  // Sai thông tin hoặc bị Firefly khóa tạm: Firefly đưa người dùng về lại trang đăng nhập.
  if(!after||/^\/login\b/.test(after))return {ok:false};
  if(/two-factor/.test(after))return {ok:false,mfa:true};
  // Đã qua bước mật khẩu; vào thử trang chủ để chắc là phiên đã đăng nhập thật, không còn bị chặn ở bước xác thực 2 lớp.
  const home=await call(after);
  if(home.status>=500)throw unavailable(home.status);
  const next=redirectTarget(home);
  if(next&&/two-factor/.test(next))return {ok:false,mfa:true};
  if(home.status===401||home.status===403||(next&&/^\/login\b/.test(next)))return {ok:false};
  return {ok:true};
}

module.exports={SESSION_COOKIE,SESSION_MS,hash,newSessionToken,sessionCookie,createFailureLimiter,verifyFireflyLogin};
