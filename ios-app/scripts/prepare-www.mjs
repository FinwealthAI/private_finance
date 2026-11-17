// Tạo thư mục www/ (thứ duy nhất nằm trong app): trang báo lỗi cục bộ, điền địa chỉ máy chủ từ capacitor.config.json.
// Toàn bộ giao diện Personal Finwealth được tải từ máy chủ đó, không đóng gói vào app, nên sửa giao diện không cần build lại app.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(join(root, 'capacitor.config.json'), 'utf8'));
const url = config.server?.url;
if (!/^https?:\/\/[^\s'"<>]+$/.test(url || '')) throw new Error('capacitor.config.json: server.url không hợp lệ.');
const html = readFileSync(join(root, 'web/offline.html'), 'utf8').replace('__SERVER_URL__', url);
mkdirSync(join(root, 'www'), { recursive: true });
writeFileSync(join(root, config.webDir, 'offline.html'), html);
// Capacitor yêu cầu webDir có index.html; app không dùng tới vì server.url đã chiếm màn hình khởi động.
writeFileSync(join(root, config.webDir, 'index.html'), html);
console.log(`www/ sẵn sàng, máy chủ: ${url}`);
