# Wallet UI + Firefly III

Giao diện chạy qua một proxy Node nhỏ để API token của Firefly không xuất hiện trong trình duyệt.

## Chạy bằng Docker

Service `wallet-ui` đã được thêm vào `../firefly-iii/docker-compose.yml` và mặc định dùng token tại `../firefly-iii/import/token.txt`.

```bash
cd ../firefly-iii
docker compose up -d --build wallet-ui
```

Mở `http://localhost:8081`.

## Đăng nhập

Phải đăng nhập bằng email + mật khẩu của một user Firefly (kiểm tra qua trang đăng nhập web của Firefly; mật khẩu không được lưu). User phải là chủ token của ít nhất một hồ sơ trong `profiles.json`. Chủ (`owner`) của Firefly thấy mọi hồ sơ; user khác chỉ thấy hồ sơ của chính mình và không dùng được bảo hiểm, nhóm hạng mục chung, quản lý kết nối. Phiên giữ 30 ngày, lưu băm trong SQLite (`auth_sessions`) nên rebuild container không làm đăng xuất.

Nếu token hiện tại không phải Personal Access Token của Firefly, tạo token trong **Options > Profile > OAuth > Personal Access Tokens**, rồi ghi token vào `firefly-iii/import/token.txt` hoặc đổi biến/mount `FIREFLY_TOKEN_FILE` trong Compose.

## Ánh xạ nghiệp vụ

- Chi tiêu: withdrawal, tài khoản đích `chi tiêu khác`.
- Thu nhập: deposit, tài khoản nguồn `Thu nhập khác`.
- Chuyển khoản: chọn cả tài khoản nguồn và đích.
- Cho vay / đi vay / thu nợ / trả nợ: dùng transfer giữa tài khoản tài sản và tài khoản liability; giao dịch có tag `wallet-ui:<nghiệp-vụ>`.

## Cố vấn tài chính (AI)

Trang **Cố vấn tài chính** (menu bên trái) cho hỏi đáp và tư vấn dựa trên toàn bộ số liệu trong app. Một agent điều phối trò chuyện và giao việc cho tối đa 2 chuyên gia mỗi lượt: Chi tiêu & ngân sách, Tài sản & đầu tư, Nợ & thẻ tín dụng, Bảo hiểm & an sinh, Kế hoạch & mục tiêu. Mã nguồn: `advisor.js` (agent, lời nhắc, ngân sách), `advisor-tools.js` (công cụ dữ liệu, cảnh báo, máy tính tài chính), `advisor-reader.js` (đọc dữ liệu có kiểm soát).

### Phân quyền: cố vấn chỉ thấy đúng những gì người hỏi được thấy

- Cố vấn **không có** token Firefly, không mở SQLite, không gọi hàm nội bộ. Mọi số liệu đi qua chính API của app (chỉ `GET`, đường dẫn trong danh sách cho phép) bằng **phiên đăng nhập của người đang hỏi**. Quy tắc chủ/không chủ, hồ sơ, nhóm, hồ sơ quỹ riêng (Quỹ đen)... vẫn do `server.js` quyết ở một chỗ; thêm quy tắc mới ở đó là cố vấn tự tuân theo.
- Phạm vi xem được = danh sách ở `/api/profiles` của phiên. Xin phạm vi ngoài danh sách bị từ chối trước khi gọi API; server trả 403 thì cố vấn nói không xem được, không đoán.
- Cố vấn không có công cụ ghi; kết quả công cụ được bọc là dữ liệu và thoát ký tự `<` (chống lời nhắc độc hại nằm trong diễn giải giao dịch).
- Số tài khoản/thẻ dài bị che (giữ 4 số cuối) trước khi gửi cho model. Bảng `advisor_turns` (nhật ký dùng) chỉ ghi ai hỏi, hồ sơ nào, token, agent và công cụ đã chạy, không có nội dung. Nội dung hội thoại chỉ nằm trong **lịch sử trò chuyện** (mục dưới), do người dùng chọn lưu trên server.

### Lịch sử trò chuyện (lưu trên server)

Nút đồng hồ ở trang Cố vấn mở danh sách các cuộc trò chuyện đã lưu; bấm một cuộc để mở lại và hỏi tiếp, ở bất kỳ thiết bị nào. Đây là chỗ DUY NHẤT server giữ nội dung hội thoại (bảng `advisor_conversations` + `advisor_messages` trong `wallet-ui.db`), nên các ràng buộc sau là một phần của mô hình phân quyền:

- **Theo email + hồ sơ/nhóm**: mỗi cuộc gắn với đúng một tài khoản và một hồ sơ (vd. Boss, Cả nhà, Quỹ đen). Danh sách và `GET /api/advisor/conversations/:id` chỉ trả cuộc của chính phiên đó VÀ của hồ sơ đang chọn (đã được `selectedProfile` kiểm quyền xem); đổi hồ sơ, hay mất quyền xem hồ sơ, thì cuộc cũ không lộ ra. Id của người khác hoặc hồ sơ khác trả 404; gửi nhầm id vào `/chat` thì mở cuộc mới thay vì ghi vào cuộc kia.
- **Chỉ lưu câu hỏi và câu trả lời cuối** (kèm nhãn "Dựa trên số liệu: ..." và tên tệp đính kèm). Không lưu kết quả công cụ, số liệu cố vấn đã đọc, nội dung tài liệu/mật khẩu hay bảng đề xuất ghi sổ; việc đã ghi sổ được lưu thành một dòng "✅ Đã ghi vào sổ ...". Câu trả lời đã được che số tài khoản/thẻ dài. Lưu ý: câu hỏi do chính người dùng gõ được lưu nguyên văn.
- **Xóa**: xóa từng cuộc (`DELETE /api/advisor/conversations/:id`) hoặc toàn bộ của tài khoản ở mọi hồ sơ (`DELETE /api/advisor/conversations`); xóa luôn được phép, kể cả khi tính năng lưu đã tắt. Tự dọn theo `ADVISOR_HISTORY_DAYS` (khi khởi động và 6 giờ một lần). Mỗi cuộc tối đa 400 tin (đầy thì tự mở cuộc mới), mỗi người tối đa 200 cuộc (cuộc cũ nhất bị xóa).
- Dữ liệu nằm trong SQLite không mã hóa như phần còn lại của `wallet-ui.db`: ai đọc được tệp DB (hoặc backup của nó) đọc được lịch sử. Không có thời hạn nào cho bản sao ngoài ý muốn, nên nếu sao lưu DB hãy coi nó nhạy cảm như dữ liệu Firefly.
- Trình duyệt vẫn giữ cuộc đang mở trong `sessionStorage` để tải lại trang không mất; xóa khi đăng xuất.

### Bật cố vấn

1. Tạo `firefly-iii/import/anthropic.env` (đã gitignore, chỉ container `wallet-ui` đọc): `ANTHROPIC_API_KEY=sk-ant-...`
2. `cd firefly-iii && docker compose up -d --build wallet-ui`
3. Kiểm tra khóa và tham số gọi (không đọc dữ liệu ví, tốn chưa tới 1 cent): `docker exec wallet_ui node advisor-selftest.js`

Khi chưa có khóa, trang hiện hướng dẫn và các phần khác của app không bị ảnh hưởng.

### Cấu hình (biến môi trường, đặt trong `anthropic.env`)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `ADVISOR_MODEL` | `claude-opus-5-5` | Model cho mọi agent. Rẻ hơn: `claude-sonnet-5-5`; rẻ nhất: `claude-haiku-5-5` |
| `ADVISOR_EFFORT` | `medium` | Mức suy nghĩ `low`…`max`; để trống để bỏ tham số |
| `ADVISOR_FALLBACKS` | bật | `0` = tắt model dự phòng khi bị từ chối an toàn |
| `ADVISOR_MAX_USD_PER_QUESTION` | `1` | Trần chi phí ước tính cho một câu hỏi (vượt thì ép trả lời bằng dữ liệu đã có) |
| `ADVISOR_MAX_SECONDS` / `ADVISOR_MAX_TOOL_CALLS` | `180` / `30` | Trần thời gian và số lượt tra cứu mỗi câu hỏi |
| `ADVISOR_MAX_QUESTIONS_PER_HOUR` / `ADVISOR_MAX_TOKENS_PER_DAY` | `30` / `3000000` | Giới hạn theo từng tài khoản |
| `ADVISOR_HISTORY_DAYS` | `180` | Lịch sử trò chuyện giữ bao nhiêu ngày kể từ lần hoạt động cuối rồi tự xóa. `0` = tắt hẳn: không lưu nữa và xóa sạch lịch sử cũ khi khởi động |
| `ANTHROPIC_BASE_URL` | (mặc định của SDK) | Chỉ dùng khi thử nghiệm với máy chủ giả |

**Thử với model khác qua OpenRouter** (vd. Nemotron free): đặt `ADVISOR_COMPAT=openrouter`, `OPENROUTER_API_KEY=...` và tùy chọn `ADVISOR_MODEL=...` (mặc định `nvidia/nemotron-3.5-super-vl:free`; đã chạy thử cả bộ agent với model này và với `nvidia/nemotron-3-ultra-550b-a55b:free`). Chế độ này dùng đầu Messages tương thích Anthropic của OpenRouter và bỏ các tham số riêng của Claude (effort, fallback, cache). Chạy thử cả bộ agent trên dữ liệu giả: `OPENROUTER_API_KEY=... node test/live-openrouter.js`. Model free có thể bị nhà cung cấp ghi log hoặc dùng huấn luyện, nên đừng bật chế độ này trên dữ liệu thật.

### Ghi chép và nhập sao kê (có xác nhận)

Cố vấn có thêm chuyên gia **Ghi chép & sao kê** (`bookkeeping`) và kiến thức nghiệp vụ lấy từ các skill thẻ tín dụng, bảo hiểm, ghi chép (`advisor-skills/*.md`, phần trước `<!-- GHI -->` để tư vấn, phần sau để nhập liệu).

- **Đính kèm tài liệu**: nút kẹp giấy trong ô chat nhận PDF (kể cả có mật khẩu: giao diện hỏi mật khẩu rồi gửi một lần, server không lưu), ảnh PNG/JPG/WEBP và CSV/văn bản, tối đa 12 MB, 3 tệp mỗi cuộc trò chuyện. Server đọc chữ bằng `pdftotext` (poppler-utils, đã cài trong image); PDF quét ảnh được dựng thành ảnh cho model đọc (cần model có khả năng đọc ảnh, `ADVISOR_VISION=0` để tắt). Tài liệu chỉ nằm trong bộ nhớ vài giờ, chỉ chủ của nó lấy được.
- **Quyền nhập liệu = đề xuất rồi người dùng xác nhận**: agent chỉ có công cụ `propose_transactions`, `propose_card_statement`, `propose_insurance_value`, `propose_insurance_claim` (lập đề xuất, không ghi). Giao diện hiện thẻ đề xuất với từng mục để tick chọn; chỉ khi bấm "Ghi vào sổ" server mới ghi, lần lượt qua API của app bằng phiên của người bấm. Vì vậy app vẫn tự chặn: nhóm tổng hợp/hồ sơ thành viên khác chỉ xem, mục bảo hiểm chỉ chủ tài khoản. Khoản nghi trùng sổ được bỏ chọn sẵn, hạng mục lạ hoặc hạng mục chuyển vốn bị từ chối, giao dịch ghi kèm tag `finwealth-source:ai`. Dừng ở lỗi đầu tiên; mục đã ghi bị gỡ khỏi đề xuất để bấm lại không ghi trùng. Mỗi lần xác nhận được ghi vào `advisor_turns` (status `write_ok`/`write_partial`).
- **Sao kê thẻ**: `audit_card_statement` đối chiếu từng dòng với sổ (dùng đúng `auditStatement` của app) và tự kiểm các dòng có cộng ra tổng in trên sao kê, sao kê có cân không; lệch thì từ chối để agent đọc lại. Thẻ phải đã thiết lập trong app.
- **Sao kê bảo hiểm và hồ sơ bồi thường**: xem trước bằng đúng phép kiểm của app (`POST /api/insurance/contracts/:id/values/preview`, `POST /api/insurance/claims/preview`), chỉ chủ tài khoản ghi được.

### Định tuyến bằng model "decisions"

`ADVISOR_DECISION_MODEL=parallel/decisions-fast:free` (cùng `OPENROUTER_API_KEY`) bật bước định tuyến: model này không sinh chữ mà trả lời câu hỏi có kiểu (`choice`) qua `POST https://openrouter.ai/api/alpha/decisions`. Cố vấn hỏi nó "chuyên gia nào nên xử lý câu này" và nếu độ tin cậy ≥ 0,45 thì code chạy ngay chuyên gia đó (chuyên gia phụ chỉ khi xác suất ≥ 0,6), rồi agent điều phối tổng hợp. Cách này không phụ thuộc việc model chat có nhớ gọi chuyên gia không. Có tài liệu đính kèm thì luôn giao cho `bookkeeping`, không hỏi model decisions. Lỗi hoặc quá hạn thì bỏ qua và điều phối tự quyết như cũ. **Quyền riêng tư**: model này tra cứu web dựa trên nội dung gửi lên, nên chỉ nhận câu hỏi của người dùng (kèm câu hỏi liền trước), tuyệt đối không có số liệu tài chính.

### Dữ liệu nào ra ngoài

Chỉ câu hỏi, các **bản tóm tắt số liệu** do công cụ trả về (đã che số tài khoản) và nội dung tài liệu bạn đính kèm được gửi tới model chat (Anthropic hoặc OpenRouter), và chỉ phần thuộc phạm vi mà người hỏi được xem. Tên người vay, tên tài khoản, diễn giải giao dịch vẫn có trong bản tóm tắt vì cần để tư vấn.

### Kiểm thử

```bash
cd WalletUIClone && npm install
node --test test/advisor.test.js test/advisor-write.test.js test/advisor-history.test.js   # Anthropic/decisions giả + API ví giả: phân quyền, định tuyến, đề xuất ghi sổ, đọc PDF (có mật khẩu), lịch sử trò chuyện theo email/hồ sơ
```
Kiểm thử đầu-cuối trên dữ liệu thật trong container (Anthropic vẫn là máy chủ giả): xem hướng dẫn đầu `test/e2e-container.js`.

### Mở rộng

- Thêm công cụ: khai báo trong `TOOLS` (`advisor-tools.js`) với `input_schema` chặt; dữ liệu phải lấy bằng `reader.get(<đường dẫn GET có sẵn>)` và đường dẫn phải nằm trong `READ_PATHS` của `advisor-reader.js`.
- Thêm chuyên gia: thêm mục vào `SPECIALISTS` (`advisor.js`) với danh sách công cụ và dữ liệu nạp sẵn.
