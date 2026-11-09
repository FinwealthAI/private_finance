// Kiểm tra cố vấn với Anthropic thật (tốn chưa tới 1 cent, không đọc dữ liệu ví):
//   docker exec wallet_ui node advisor-selftest.js
const {loadConfig,createAdvisor}=require('./advisor');
const config=loadConfig();
if(!config.enabled){console.error('Chưa có ANTHROPIC_API_KEY (xem README, mục Cố vấn tài chính).');process.exit(2)}
console.log(`Model: ${config.model} · effort: ${config.effort||'(mặc định)'} · fallback: ${config.fallbacks?'bật':'tắt'}`);
createAdvisor({config,port:0}).selfTest().then(result=>{
  console.log(`Trả lời: ${result.text}\nCông cụ đã gọi: ${result.tools.join(', ')||'(không)'}\nToken vào/ra: ${result.usage.input}/${result.usage.output} · ước tính $${result.usd.toFixed(4)}`);
  console.log(result.tools.includes('calculate')?'ĐẠT: gọi API, vòng công cụ và tham số đều được chấp nhận.':'CHÚ Ý: model không gọi công cụ; vẫn gọi API được.');
}).catch(error=>{console.error(`THẤT BẠI [${error.code||'error'}]: ${error.message}`);process.exit(1)});
