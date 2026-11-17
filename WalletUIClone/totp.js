'use strict';
// Mã một lần theo thời gian (TOTP, RFC 6238: HMAC-SHA1, 6 chữ số, bước 30 giây) — chuẩn của Google/Microsoft Authenticator, 1Password...
// Không phụ thuộc thư viện ngoài. Khóa bí mật 20 byte, mã hóa base32 để nhập vào ứng dụng.
const crypto=require('crypto');
const ALPHABET='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',STEP_SECONDS=30,DIGITS=6;

function base32Encode(buffer){
  let bits=0,value=0,out='';
  for(const byte of buffer){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=ALPHABET[(value>>>(bits-5))&31];bits-=5}}
  if(bits>0)out+=ALPHABET[(value<<(5-bits))&31];
  return out;
}
function base32Decode(text){
  const clean=String(text).toUpperCase().replace(/[\s=-]/g,'');
  let bits=0,value=0;const out=[];
  for(const char of clean){const index=ALPHABET.indexOf(char);if(index<0)throw new Error('Khóa base32 không hợp lệ.');value=(value<<5)|index;bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8}}
  return Buffer.from(out);
}
const generateSecret=()=>base32Encode(crypto.randomBytes(20));
const stepAt=(time=Date.now())=>Math.floor(time/1000/STEP_SECONDS);
function codeAt(secret,step){
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
  const mac=crypto.createHmac('sha1',base32Decode(secret)).update(counter).digest(),offset=mac[mac.length-1]&15;
  return String((mac.readUInt32BE(offset)&0x7fffffff)%10**DIGITS).padStart(DIGITS,'0');
}
// Kiểm mã: chấp nhận lệch ±window bước (đồng hồ điện thoại lệch); không nhận lại bước đã dùng (lastStep) để mã bị nhìn trộm không dùng lại được.
// Trả bước khớp (để lưu làm lastStep) hoặc null.
function verify(secret,code,{time=Date.now(),window=1,lastStep=null}={}){
  const digits=String(code||'').replace(/\s/g,'');
  if(!/^\d{6}$/.test(digits))return null;
  const now=stepAt(time);
  for(let delta=-window;delta<=window;delta++){
    const step=now+delta;if(lastStep!==null&&step<=lastStep)continue;
    const expected=codeAt(secret,step);
    if(crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(digits)))return step;
  }
  return null;
}
// Link cài đặt: điện thoại mở link này thì ứng dụng Authenticator tự thêm tài khoản; trên máy tính thì nhập khóa bằng tay.
const otpauthUri=({secret,account,issuer='Personal Finwealth'})=>`otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
const formatSecret=secret=>secret.replace(/(.{4})/g,'$1 ').trim();

// Chỉ cho đăng nhập bằng mã khi yêu cầu đến từ máy này, mạng nội bộ hoặc Tailscale (100.64.0.0/10, fd7a:115c:a1e0::/48) và không qua proxy
// (có X-Forwarded-For/Forwarded: có thể là Tailscale Funnel hay một reverse proxy đưa app ra Internet).
function isLocalNetwork(remoteAddress,headers={}){
  if(headers['x-forwarded-for']||headers.forwarded||headers['x-real-ip'])return false;
  const address=String(remoteAddress||'').replace(/^::ffff:/i,'').toLowerCase();
  if(address==='::1'||/^fd7a:115c:a1e0:/.test(address))return true;
  const parts=address.split('.').map(Number);
  if(parts.length!==4||parts.some(part=>!Number.isInteger(part)||part<0||part>255))return false;
  const [a,b]=parts;
  return a===127||a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127);
}

module.exports={base32Encode,base32Decode,generateSecret,codeAt,stepAt,verify,otpauthUri,formatSecret,isLocalNetwork,STEP_SECONDS};
