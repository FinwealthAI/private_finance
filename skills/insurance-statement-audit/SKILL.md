---
name: insurance-statement-audit
description: Mỗi năm người dùng gửi sao kê của công ty bảo hiểm (Bảng thông tin thường niên, Bảng kê giao dịch đơn vị quỹ): nhập số liệu vào Finwealth, đối chiếu từng khoản phí/lãi với điều khoản hợp đồng, đối chiếu phí đã đóng với sổ Firefly và báo điểm bất thường. Dùng khi người dùng gửi sao kê bảo hiểm hoặc nhờ rà hợp đồng bảo hiểm có được công ty thực hiện đúng không.
---

# Đối chiếu sao kê bảo hiểm

Mục tiêu của người dùng: **giám sát công ty bảo hiểm có thực hiện đúng hợp đồng không**, dựa trên số dư và chi phí thực tế trên sao kê, không dựa trên bảng minh họa hay ước tính. Mọi phép kiểm tra nằm trong app (`WalletUIClone/insurance.js`, hàm `audit`) nên màn hình **Tài khoản › Bảo hiểm › chi tiết hợp đồng › Đối chiếu sao kê với hợp đồng** và skill này luôn cho cùng kết quả.

## Nguyên tắc

- Số trên sao kê là sự thật. Không sửa tham số hợp đồng (phí ban đầu, phí quản lý, lãi cam kết, bảng phí rủi ro) cho một phép kiểm tra "đạt". Nếu sao kê lệch hợp đồng thì báo lệch.
- Bảo hiểm **không phải tài sản** (quyết định của người dùng): phí đóng ghi chi phí ngay, giá trị tài khoản chỉ để theo dõi. Chi phí công ty trừ (phí ban đầu, phí rủi ro, phí quản lý) đã nằm trong phí đã đóng nên **không ghi thêm chi phí vào Firefly**; chúng được lưu trong app để báo cáo chi phí bảo hiểm khớp từng đồng với sao kê.
- Không thêm xử lý ngoại lệ cho từng giao dịch hay hợp đồng trong code. Sai thì sửa dữ liệu (hạng mục, tài khoản, link) hoặc báo người dùng quyết định.
- Ghi vào Firefly chỉ sau khi người dùng xác nhận bản xem trước. Không in token Firefly.

## Công cụ

`scripts/insurance_statements.py` chạy mã của app trong container `wallet_ui` (cần container đang chạy; không cần đăng nhập). Khi dữ liệu chạy trên máy chủ (finwealth-server), đặt `FINWEALTH_DOCKER_HOST=ssh://bot@100.106.119.10` để `docker exec` chạy trên container `wallet_ui` của máy chủ (cần SSH qua Tailscale và quyền docker). Lệnh `ledger` gọi Firefly ở `--base-url`, mặc định lấy `FIREFLY_BASE_URL` (máy chủ: `http://100.106.119.10:8083`).

```bash
python3 scripts/insurance_statements.py contracts                       # hợp đồng + tham số dùng để đối chiếu
python3 scripts/insurance_statements.py record --file sao-ke.json --dry-run   # kiểm tra, chưa lưu
python3 scripts/insurance_statements.py record --file sao-ke.json       # lưu + in kết quả đối chiếu
python3 scripts/insurance_statements.py audit [--contract ID|SỐ_HĐ]     # xem lại mọi sao kê đã lưu
python3 scripts/insurance_statements.py ledger [--contract ID|SỐ_HĐ]    # phí đã đóng trên sao kê so với giao dịch Firefly
```

Mã thoát 2 khi có mức GẤP (hoặc sổ lệch). Lưu cùng ngày sao kê thì ghi đè (`as_of` duy nhất theo hợp đồng), chạy lại an toàn.

## Quy trình hằng năm

1. **Đọc sao kê.** PDF gửi kèm trong chat (hoặc `pdftotext -layout`). Chỉ lấy số in trên sao kê; ngày phát hành khác ngày kỷ niệm: dùng ngày kỷ niệm/ngày cuối kỳ làm `asOf`. File zip "Thông tin hợp đồng" của AIA có mật khẩu: xin người dùng gửi bản PDF đã mở, không đoán mật khẩu.
2. **Lập file JSON** (một phần tử cho mỗi hợp đồng và kỳ), xem bảng ánh xạ bên dưới. Kiểm tra chéo trước khi lưu: đầu kỳ + phân bổ − chi phí + lãi = cuối kỳ; tổng các dòng khấu trừ hằng tháng = phí rủi ro + phí quản lý.
3. `record --dry-run`, đọc kết quả, rồi `record`.
4. `ledger`: phí đã đóng trong kỳ trên sao kê phải bằng tổng giao dịch đã gán vào hợp đồng nằm trong kỳ. Lệch nghĩa là thiếu/thừa bút toán, sai ngày hoặc giao dịch nằm ở hồ sơ không phải hồ sơ ghi sổ của hợp đồng.
5. Với quỹ liên kết đơn vị, thêm bước tay: so ngày công ty phân bổ phí (Bảng kê chi tiết giao dịch đơn vị quỹ) với ngày giao dịch trong sổ; so giá đơn vị quỹ với giá công bố trên website công ty.
6. **Báo cáo** cho người dùng: (a) điểm GẤP/CHÚ Ý kèm số cụ thể và việc cần hỏi công ty bảo hiểm; (b) điểm sổ lệch và cách sửa đề xuất; (c) số liệu còn thiếu (kỳ nào chưa có sao kê). Sửa sổ Firefly nếu cần theo mục Hạch toán, sau khi người dùng đồng ý.

## Ánh xạ sao kê → JSON

Khóa chung: `policyNo` (hoặc `contractId`), `asOf` (ngày cuối kỳ, YYYY-MM-DD), `periodStart`, `value` (giá trị tài khoản cuối kỳ), `opening` (đầu kỳ), `premium` (phí đã đóng trong kỳ), `initialFee`, `allocated` (phí phân bổ vào tài khoản), `riskCost`, `adminCost`, `creditedYear` (lãi ghi có; bỏ trống với quỹ liên kết đơn vị), `unpaid` (khấu trừ chưa thanh toán), `note`.

**AIA liên kết chung** (An Phúc Trọn Đời, Khỏe Trọn Vẹn) – Bảng thông tin thường niên:

| Trên sao kê | Trường |
|---|---|
| Phí bảo hiểm đã đóng từ … đến … (tổng cộng) | `periodStart` = ngày đầu kỳ, `asOf` = ngày cuối kỳ, `premium` |
| Chi phí ban đầu của phí bảo hiểm cơ bản + phí tích lũy | `initialFee` |
| (a) giá trị tài khoản đầu kỳ (cơ bản + tích lũy) | `opening` |
| (b) phí được phân bổ vào hợp đồng | `allocated` |
| (c1) phí bảo hiểm rủi ro / (c2) phí quản lý hợp đồng | `riskCost` / `adminCost` |
| (e1) tiền lãi phát sinh (+ (e2) thưởng duy trì nếu có, ghi vào `note`) | `creditedYear` |
| Giá trị tài khoản cuối kỳ | `value` |
| Khoản khấu trừ hàng tháng chưa thanh toán | `unpaid` |

**AIA InvestA** (liên kết đơn vị) – Bảng thông tin thường niên + Bảng chi tiết giao dịch quỹ: sao kê tách theo quỹ (Thận trọng, Cân bằng); **cộng hai quỹ** cho `opening`, `riskCost`, `adminCost`, `value`. Không có lãi cam kết nên bỏ `creditedYear`; app tính kết quả đầu tư = cuối − đầu − phân bổ + chi phí. Bảng kê giao dịch ngắn hạn (vd. 07–13/07) chỉ lưu `value` ở ngày phát hành kèm `note` (đơn vị × giá, phí phân bổ, khấu trừ gộp).

**Shinhan** (11216739) – "Thông báo tình trạng hợp đồng bảo hiểm liên kết chung" (ảnh chụp 3 trang, năm hợp đồng tính từ ngày kỷ niệm 24/10). Sao kê đầu tiên (23/10/2026) đã nhập theo bảng sau:

| Trên sao kê | Trường |
|---|---|
| Ngày thông báo/cuối năm hợp đồng; đầu năm hợp đồng | `asOf` / `periodStart` |
| 9. Giá trị tài khoản hợp đồng cuối Năm hợp đồng | `value` |
| 1. Giá trị tài khoản đầu Năm hợp đồng | `opening` |
| 2.1 Phí bảo hiểm cơ bản (+ 2.2 phí đóng thêm) | `premium` |
| 4.1 Phí ban đầu | `initialFee` |
| 3. Tổng phí bảo hiểm đầu tư vào Quỹ liên kết chung | `allocated` |
| 4.2 Phí rủi ro / 4.3 Phí quản lý hợp đồng | `riskCost` / `adminCost` |
| 8. Tổng các khoản lãi đã cộng vào giá trị tài khoản | `creditedYear` |

2.3 phí sản phẩm bán kèm (An Thịnh có thêm tai nạn và bệnh hiểm nghèo cho bé) **không vào tài khoản** và không nằm trong `premium`; ghi vào `note`. Hệ quả: `ledger` luôn báo lệch đúng bằng phí bán kèm (năm 1: 1.292.000) vì giao dịch Firefly là tổng phí 6.346.000; đối chiếu bằng tay phí đã đóng (mục 2) với sổ. 4.4 phí quản lý quỹ và lãi suất đầu tư công bố nằm ở báo cáo hoạt động quỹ/website (trang 3 của thông báo), không có trong bảng. Phí quản lý hợp đồng của Shinhan đổi theo năm dương lịch (2025 42.000, 2026 44.000…), nên năm hợp đồng vắt qua hai năm dương lịch cho mức trung bình giữa hai số (năm 1: 3×42.000 + 9×44.000 = 522.000 = 43.500/tháng) và app báo LƯU Ý thấp hơn 44.000; tự kiểm bằng bảng phí ở mục quyền lợi của hợp đồng. App chưa kiểm được lãi cam kết khi số dư đầu kỳ bằng 0 (phí phân bổ vào trong kỳ), nên tự mô phỏng: 3,5%/năm tối thiểu ≈ 69.555 so với 105.635 ghi có.

## Các kiểm tra và cách xử lý

| Mức | Kiểm tra | Việc cần làm |
|---|---|---|
| GẤP | Sao kê không cân; số dư đầu kỳ ≠ cuối kỳ trước | Soát lại số nhập; nếu đúng thì hỏi công ty bảo hiểm |
| GẤP | Phí ban đầu khác bảng hợp đồng (> 0,5 điểm %) | Yêu cầu giải trình, đối chiếu năm đóng phí |
| GẤP | Phí rủi ro cao hơn bảng minh họa > 3% | Hỏi lý do tăng (hợp đồng chỉ cho tăng khi Bộ Tài chính chấp thuận và có thông báo) |
| GẤP | Lãi ghi có thấp hơn mức cam kết tối thiểu | Yêu cầu giải trình, đây là vi phạm điều khoản |
| GẤP | Còn khấu trừ chưa thanh toán sau giai đoạn đóng phí bắt buộc | Nguy cơ mất hiệu lực, cần đóng thêm trong thời gian ân hạn |
| CHÚ Ý | Phí quản lý cao hơn mức ghi trong hợp đồng | Hợp lệ nếu công ty đã thông báo trước (thường 3 tháng) và không vượt mức tối đa; hỏi người dùng có nhận thông báo; nếu hợp lệ thì cập nhật phí quản lý của hợp đồng |
| CHÚ Ý | Khấu trừ chưa thanh toán trong giai đoạn bắt buộc | Hợp đồng vẫn hiệu lực, khoản này trừ khi đóng phí kỳ tới |
| LƯU Ý | Phí rủi ro thấp hơn bảng; kết quả đầu tư; chưa đủ dữ liệu kiểm tra lãi | Chỉ thông tin |

Phí rủi ro được so với bảng minh họa theo hai cách tính tuổi (đầu kỳ và theo sinh nhật) vì mỗi sản phẩm tính một kiểu: InvestA tính theo tuổi tại ngày kỷ niệm hợp đồng, An Phúc đổi theo sinh nhật. Ngoài khoảng đó +3% mới báo.

## Hạch toán cho khớp sao kê

- Hồ sơ ghi sổ của hợp đồng (`profileId`) là nơi có bút toán phí. Hợp đồng của người dùng, vợ và con ghi ở hồ sơ **gia đình**: chi từ `cash boss`, hạng mục **Bảo hiểm**, ngày và số tiền đúng ngày công ty nhận phí. Giao dịch cá nhân hạng mục Quỹ gia đình chỉ là khoản góp quỹ, không gán vào hợp đồng.
- Thiếu bút toán gia đình: tạo bằng skill `sync-family-expenses` (cần người dùng chọn năm cũ rõ ràng vì skill chặn ngoài 2025–2026; từng chạy qua một script bọc nới giới hạn).
- Mỗi khoản chi ghi thẳng vào `cash boss`/`cash madam` ngoài app sẽ bị cơ chế góp quỹ tự động bù vào khoản "Góp quỹ" của tháng trước. Thêm khoản nạp `Boss → cash boss` (hạng mục Góp quỹ) cùng ngày, cùng số tiền, sớm hơn 1 phút trong cùng bước, rồi restart `wallet_ui` để cân lại.
- Ghi chi phí **đúng ngày từng kỳ phí**, không gộp nhiều kỳ vào một khoản: kỳ nào trên sao kê thì bút toán chi nằm đúng kỳ đó. Phí đi qua tài khoản "bảo hiểm" thì khoản chuyển vào giữ nguyên, thêm một khoản chi từ tài khoản đó cùng ngày, cùng số tiền (gán loại `fee`) để số dư tài khoản về 0.
- Ngày bút toán theo ngày công ty bảo hiểm phân bổ/nhận phí trên sao kê (người dùng chọn quy ước này 29/10/2026, ví dụ phí 25tr InvestA: sao kê 12/07/2026, đã đổi từ 29/07). Phí cơ bản gán loại `premium`, chỉ phí đóng thêm ngoài phí định kỳ mới là `topup`.
- Gán/bỏ gán giao dịch bằng màn hình hợp đồng hoặc API `/api/insurance/contracts/:id/links`; phí tính tổng dùng loại `premium`, `topup`.

## Tham số hợp đồng (nguồn: PDF hợp đồng ở thư mục home)

Sửa trong màn hình hợp đồng khi có căn cứ trên văn bản hợp đồng hoặc thông báo thay đổi của công ty:

- Phí ban đầu theo năm đóng phí: An Phúc 90/80/30/20/1,5%; Khỏe Trọn Vẹn 85/80/35/0%; InvestA phí cơ bản 80/70/30/20/2,5% (phí tích lũy 4%); Shinhan 50/30/20/20/20/0%.
- Phí quản lý theo hợp đồng: InvestA và An Phúc 25.000 (tối đa 60.000), Khỏe Trọn Vẹn 30.000 (2022–24), 40.000 (2025–29), 50.000, 60.000. AIA đã nâng InvestA và An Phúc lên 30.000/tháng và người dùng xác nhận đã nhận thông báo (29/10/2026), nên tham số của hai hợp đồng này là 30.000. Khi sao kê sau cho thấy mức khác nữa thì vẫn báo CHÚ Ý và hỏi lại về thông báo trước khi đổi tham số.
- Lãi cam kết tối thiểu theo năm hợp đồng và bảng phí rủi ro theo tuổi (lấy từ bảng minh họa, không phải điều khoản; đã khớp đúng đồng với khấu trừ thật của InvestA 2025–26).
- Khi nhận hợp đồng mới: nhập tham số từ PDF (Điều khoản về phí ban đầu, chi phí quản lý hợp đồng, lãi cam kết tối thiểu), chạy `contracts` để kiểm tra, rồi mới nhận sao kê.
