---
name: credit-card-statement-audit
description: Người dùng gửi sao kê thẻ tín dụng (PDF sao kê giao dịch và sao kê điểm thưởng, thường có mật khẩu): đọc sao kê, đối chiếu từng khoản chi/phí/thanh toán với sổ Firefly, báo khoản thiếu hoặc lệch, kiểm tra số điểm thưởng khớp quy tắc của thẻ rồi cập nhật sao kê thực tế, số điểm và điều khoản (ngày chốt, hạn trả, hạn mức, lãi suất) vào tab Thẻ tín dụng của Finwealth. Dùng khi người dùng gửi sao kê thẻ (VIB Online Plus 2in1 và thẻ khác) hoặc nhờ kiểm tra chi tiêu thẻ có đúng không, cập nhật điểm thưởng.
---

# Đối chiếu sao kê thẻ tín dụng

Mục tiêu: mỗi khi người dùng gửi sao kê thẻ, (1) **kiểm tra các khoản chi trong sổ có đúng với sao kê không**, (2) **cập nhật điểm thưởng thật** và kiểm tra quy tắc tích điểm của thẻ còn đúng không. Phép đối chiếu nằm trong app (`WalletUIClone/card.js`, hàm `auditStatement`) và chạy trong container `wallet_ui`, nên skill và màn hình **Tài khoản › Thẻ tín dụng** dùng chung một logic; không cần đăng nhập app.

## Nguyên tắc

- Số trên sao kê là sự thật. Không chỉnh quy tắc điểm hay điều khoản cho "đạt"; nếu lệch thì báo lệch và tìm nguyên nhân (từ khóa, mã ngành, làm tròn, trần).
- **Mật khẩu PDF**: chỉ dùng mật khẩu người dùng đưa trong chính cuộc trò chuyện, truyền bằng biến môi trường `CARD_PDF_PASSWORD` cho một lệnh, không lưu vào file, bộ nhớ hay code. Không đoán mật khẩu, không dùng mật khẩu của file khác. Mỗi thẻ/ngân hàng có thể dùng mật khẩu khác nhau: sai thì hỏi lại.
- Ghi sổ Firefly (thêm phí, sửa số tiền) **chỉ sau khi người dùng xem danh sách và đồng ý**. `apply` (lưu sao kê, điểm, điều khoản vào ghi chú thẻ) không đụng giao dịch nên làm được ngay khi người dùng đã nhờ cập nhật.
- Không thêm xử lý ngoại lệ cho từng giao dịch trong code. Lệch do cách người dùng ghi sổ (gộp cuối tháng, làm tròn) thì báo và để người dùng quyết định.
- Không in token Firefly.

## Công cụ

`scripts/card_statements.py` (cần `pdftotext`, `docker`, container `wallet_ui` đang chạy). Chạy từ thư mục skill. Khi dữ liệu chạy trên máy chủ (finwealth-server), đặt `FINWEALTH_DOCKER_HOST=ssh://bot@100.106.119.10` để `docker exec` chạy trên container `wallet_ui` của máy chủ (cần SSH qua Tailscale và quyền docker).

```bash
CARD_PDF_PASSWORD=... python3 scripts/card_statements.py parse "sao-ke.pdf" --out /tmp/…/monthly.json   # sao kê giao dịch
CARD_PDF_PASSWORD=... python3 scripts/card_statements.py parse "diem-thuong.pdf" --out /tmp/…/rewards.json # sao kê điểm (nếu có)
python3 scripts/card_statements.py cards                                   # thẻ trong các hồ sơ + tình trạng thiết lập
python3 scripts/card_statements.py audit --statement monthly.json [--points rewards.json] [--card ID] [--profile ID]
python3 scripts/card_statements.py apply --statement monthly.json [--points rewards.json] --dry-run
python3 scripts/card_statements.py apply --statement monthly.json [--points rewards.json] [--configure] [--preset KEY] [--reset-reward] [--pay-from TÊN|ID] [--add-fees]
python3 scripts/card_statements.py align --statement monthly.json [--points rewards.json] [--skip ID,ID] --dry-run  # đưa khoản đã ghép về đúng số tiền sao kê, ngày thanh toán về ngày ngân hàng
python3 scripts/card_statements.py fix --txn ID --amount N [--date YYYY-MM-DD] [--description "..."] --dry-run   # sửa một giao dịch (sau khi xác nhận)
```

- Thẻ mới: `apply --statement monthly.json --preset KEY --create-card "Tên thẻ" [--import-lines --category "Hạng mục chi" --payment-txn ID] [--pay-from TÊN] [--limit-group NHÓM]` tạo tài khoản thẻ trong Firefly, điền cấu hình từ mẫu + sao kê, lưu sao kê/điểm, nhập các dòng chi/phí của sao kê vào sổ (thẻ chưa có giao dịch) và chuyển khoản trả thẻ đã ghi nhầm vào thẻ khác về thẻ mới. Luôn `--dry-run` trước và cho người dùng xem.
- `--limit-group NHÓM`: các thẻ cùng nhóm dùng chung một hạn mức (khả dụng tính trên tổng dư nợ cả nhóm). Hai thẻ VIB của người dùng cùng hạn mức 147tr nên cùng nhóm `VIB`; chạy `apply --limit-group` cho từng thẻ.
- Đường dẫn PDF có dấu cách phải để trong dấu nháy. File tạm đặt trong thư mục scratchpad, không để trong repo.
- `parse` dừng với cảnh báo nếu các dòng đọc được không cộng ra đúng tổng "Phát sinh nợ/có" hoặc sao kê không cân (kỳ trước + nợ − có ≠ cuối kỳ). Đừng bỏ qua: `--force` chỉ dùng khi đã tự kiểm số.
- `audit` chỉ đọc. `--configure --reset-reward --preset KEY` xem trước kết quả nếu áp điều khoản/quy tắc mới.
- Thẻ được nhận ra theo số tài khoản thẻ (`ref.accountNo` lưu trong ghi chú thẻ sau lần `apply` đầu); thẻ mới thì chỉ rõ `--card`.
- Mã thoát 2 khi còn phát hiện mức CHÚ Ý/GẤP (không phải lỗi chạy). Đọc báo cáo, đừng dựa vào mã thoát.
- Sau `apply`, app có thể mất tới ~2 phút để hiện số mới (bộ nhớ đệm); bấm làm mới ở tab Thẻ tín dụng.

## Quy trình mỗi lần nhận sao kê

1. Lấy PDF trong Downloads (hoặc đường dẫn người dùng đưa); xin mật khẩu nếu chưa có. Mỗi file `parse` riêng. Sao kê **kỳ trước** gửi kèm giúp xác nhận các khoản sổ ghi bù đầu kỳ.
2. `cards` để biết thẻ đã thiết lập chưa; `audit` với cả hai file. Đọc toàn bộ báo cáo.
3. Báo người dùng bằng ngôn ngữ thường, theo thứ tự: (a) dư nợ sao kê so với sổ và nguyên nhân chênh; (b) khoản thiếu trong sổ (kể cả **phí** như phí giao dịch ngoại tệ), khoản lệch số tiền, khoản chỉ có trong sổ; (c) điểm: tổng và từng dòng có khớp quy tắc không; (d) điều khoản trên sao kê khác cấu hình; (e) điểm sắp hết hạn.
4. `apply --dry-run`, rồi `apply` (kèm `--configure` nếu điều khoản khác hoặc thẻ chưa thiết lập; `--reset-reward --preset` khi muốn áp quy tắc điểm từ mẫu; `--pay-from` khi biết tài khoản trả thẻ). Lưu: sao kê thực tế (dư nợ, thanh toán tối thiểu), mốc điểm (kèm điểm sắp hết hạn), điều khoản.
5. Với từng khoản sổ cần sửa, đưa **danh sách cụ thể** (mã giao dịch, số tiền cũ → mới) cho người dùng xác nhận rồi mới ghi: `apply --add-fees` (thêm phí còn thiếu, ghi theo ngày giao dịch trên sao kê), `align` (sửa số tiền các khoản đã ghép và ngày thanh toán; không thêm/xóa giao dịch, không đổi ngày chi tiêu vì ngày trong sổ là ngày người dùng ghi, đổi có thể chuyển khoản chi sang tháng khác), `fix` (một giao dịch). Luôn chạy `--dry-run` trước, và `--skip` các khoản người dùng bảo bỏ qua (ví dụ khoản đã xử lý bằng tiền mặt). Ghi lại giá trị cũ in ra để hoàn tác.
6. Chạy lại `audit` để xác nhận số mới và báo kết quả cuối.

## Cách đọc kết quả

| Mức | Phát hiện | Việc cần làm |
|---|---|---|
| CHÚ Ý | Sao kê có khoản mà sổ không có số tiền tương ứng | Thiếu bút toán hoặc ghi sai số tiền: hỏi người dùng; thiếu **phí** thì `--add-fees` sau khi xác nhận |
| LƯU Ý/CHÚ Ý | Khoản đã ghép nhưng lệch số tiền | Nhỏ (tỷ giá, làm tròn) thì đề xuất sửa theo sao kê bằng `fix`; lớn thì hỏi |
| CHÚ Ý | Khoản chỉ có trong sổ, không có trên sao kê | Có thể là cặp với dòng sao kê bị ghi sai số tiền (cùng nội dung, khác số); chuyển khoản ra khỏi thẻ/cấn bù; hoặc chi bằng thẻ khác |
| LƯU Ý | Khoản trong sổ ghi ngay sau ngày chốt kỳ trước | Thường là ghi bù kỳ trước; kiểm bằng sao kê kỳ trước |
| LƯU Ý | Ngày thanh toán trong sổ lệch ngày ngân hàng ghi | Chỉ thông tin; ảnh hưởng thống kê "đúng hạn" |
| CHÚ Ý | Dư nợ cuối ngày chốt theo sổ khác sao kê | Tổng hợp các điểm trên; sau khi sửa phải khớp (≤ 1.000 đ) |
| CHÚ Ý | Điểm kỳ này lệch quy tắc | Xem từng dòng: sai từ khóa (online/nước ngoài), thiếu mã ngành loại trừ, làm tròn, trần. Sửa **quy tắc** trong cấu hình thẻ/mẫu, không sửa số điểm |
| CHÚ Ý | Điểm sắp hết hạn | Nhắc dùng hoặc quy đổi trước hạn |

Ngày trong sổ thường là ngày **ghi chép** (cả loạt giao dịch có thể ghi cùng một ngày), không phải ngày giao dịch nên đối chiếu ghép theo số tiền rồi mới xét ngày. Khoản người dùng gộp hoặc gõ lệch chỉ có thể gợi ý ghép, quyết định là của người dùng.

## Thêm thẻ mới từ sao kê đầu tiên

Trước khi tạo, soi sổ: (1) khoản **chuyển khoản trả thẻ** có số tiền đúng bằng dư nợ cuối kỳ, ngày gần hạn trả, đang ghi nhầm vào thẻ khác (người dùng chưa có tài khoản riêng cho thẻ mới); (2) các khoản chi của sao kê **chưa từng được ghi** (khi đó chuyển khoản trả thẻ là dấu vết duy nhất, nên phải ghi chi để dư nợ thẻ về 0). Thẻ mới chỉ có một sao kê nên khoản thanh toán của kỳ trước (dư nợ kỳ trước) sẽ báo "thiếu trong sổ": bình thường, sổ của thẻ bắt đầu từ kỳ này. Ghi theo **ngày giao dịch** trên sao kê.

## Ánh xạ sao kê VIB

`parse` đọc hai dạng:

- **Sao kê giao dịch** ("Credit Card Monthly Statement"): ngày sao kê, ngày đến hạn (→ `dueOffset` = số ngày sau ngày chốt), hạn mức, lãi suất mua sắm (%/tháng, lưu %/năm = ×12), dư nợ kỳ trước/cuối kỳ, thanh toán tối thiểu (→ % của dư nợ cuối kỳ), phương thức thanh toán, số tài khoản trích nợ, khối điểm (kỳ trước, tích, đổi, hết hạn, còn lại) và từng giao dịch với **mã ngành (MCC)**. Dòng "Phí …"/"Lãi …" là phí; số âm là thanh toán/hoàn.
- **Sao kê điểm thưởng** ("Reward Monthly Statement"): ngày sao kê **điểm** (khác ngày sao kê thẻ), điểm còn lại, **điểm sắp hết hạn trong 30 ngày**, và điểm từng giao dịch (dùng để hiệu chuẩn quy tắc).

Thẻ ngân hàng khác: thêm hàm `parse_*` trong script (trả cùng các khóa của `parse_vib_monthly`: `statementDate`, `dueDate`, `endBalance`, `minPayment`, `limit`, `interestMonthly`, `accountNo`, `last4`, `points`, `transactions[{date,postDate,description,mcc,amount}]`, `warnings`) rồi nối vào `parse_pdf`. Thêm mẫu thẻ vào `cardPresets` trong `WalletUIClone/health-config.json`.

## Quy tắc điểm VIB Online Plus 2in1 đã kiểm bằng sao kê 27/10/2026

Tổng điểm tích kỳ (93.688) và từng dòng khớp từng điểm khi:

- Online nước ngoài (ví dụ Anthropic/Claude): **5%**. Online trong nước (Shopee): **3%**.
- Thanh toán qua cổng **Payoo/VNPay** và mọi chi tiêu còn lại (bệnh viện, nhà hàng, mua điện thoại qua Payoo): **0,1%**.
- Mã ngành **4900** (tiện ích, ví dụ thuê pin VinFast): **0 điểm**. Phí giao dịch ngoại tệ 3,5% là phí, không tích điểm.
- Làm tròn **từng giao dịch** (không theo bậc): `rounding: round`. Trần 600.000 điểm mỗi kỳ cho cả thẻ.
- Điểm hết hạn sau **6 tháng**. Ngày sao kê điểm (25) khác ngày sao kê thẻ (27); số điểm kèm ngày của sao kê dùng làm mốc.
- Hạn trả = ngày sao kê + 25 ngày; thanh toán tối thiểu của người dùng = 10% dư nợ cuối kỳ; lãi 2,54%/tháng; trả tự động "Thu Nợ Tối Đa" từ tài khoản trích nợ (nên kiểm tài khoản trả thẻ đủ tiền trước hạn).

Sổ không có mã ngành nên khi ước tính điểm trong app, "online" chỉ nhận ra qua **từ khóa trong diễn giải** (danh sách trong mẫu thẻ, sửa được ở màn hình thiết lập thẻ). Khi `audit` cho thấy dòng nào bị tính sai loại, bổ sung từ khóa tương ứng vào quy tắc rồi chạy lại.

## VIB Max Card (Visa, hạng Starter) đã kiểm bằng sao kê 30/09/2026

- Số tài khoản thẻ bắt đầu bằng chữ V (ví dụ V700007137305), không phải C. Mẫu `vib-max-card`.
- Hạn trả = ngày sao kê + 25 ngày, **dời sang thứ Hai nếu rơi vào Chủ nhật** (30/09 + 25 = 25/10 là Chủ nhật, sao kê ghi 26/10). Đừng lưu 26 ngày: `parse`/`apply` giữ 25 nếu cho đúng ngày trên sao kê.
- Điểm: 0,1% (1 điểm cho 1.000 đ, làm tròn từng giao dịch) với mã ngành 4816; trang VIB nêu hạng Starter 0,5% cho 5 danh mục (mua sắm, du lịch, ẩm thực, giải trí, giao dịch trực tuyến), tối đa 500.000/tháng và 6.000.000/năm. Điểm hết hạn sau 6 tháng. Phí chậm thanh toán 5% (200.000–2.000.000); phí ngoại tệ 4,4% và phí VND ở nước ngoài 1,1%, tối thiểu 10.000; hạng Starter không có phí thường niên và phí hội viên.
- Thanh toán tối thiểu trên sao kê là 50.000 đ, khớp mức sàn cố định hơn tỷ lệ (`minPayFloor`); phương thức trích nợ tự động là "Thu Nợ Tối Thiểu", chỉ trừ mức tối thiểu nên phần còn lại phải tự chuyển. Tài khoản trích nợ trùng thẻ Online Plus (601704060761530).
- Hạn mức 147tr (dự phòng 14,7tr) trùng thẻ Online Plus: coi là dùng chung hạn mức. Đây là suy luận từ số liệu giống nhau, người dùng có thể bỏ nhóm ở màn hình thiết lập thẻ.

