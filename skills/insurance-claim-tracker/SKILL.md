---
name: insurance-claim-tracker
description: Mỗi khi người dùng gửi kết quả duyệt bồi thường bảo hiểm sức khỏe (thư/thông báo giải quyết bồi thường, PDF hoặc ảnh chụp của PTI, Fullerton Health, Aon, bệnh viện bảo lãnh viện phí): đọc thông báo, ghi hồ sơ bồi thường vào Finwealth (Tài khoản › Bảo hiểm › hợp đồng sức khỏe), tự phân bổ vào đúng quyền lợi và tính hạn mức còn lại trong năm hợp đồng, rồi đối chiếu với điều khoản và báo điểm bất thường. Dùng khi người dùng gửi kết quả bồi thường, hỏi còn bao nhiêu hạn mức nội trú/ngoại trú/răng, hoặc nhờ kiểm tra công ty bảo hiểm có duyệt đúng điều khoản không.
---

# Ghi hồ sơ bồi thường bảo hiểm sức khỏe

Mục tiêu của người dùng: mỗi lần công ty bảo hiểm duyệt bồi thường, người dùng gửi thông báo cho Claude; Claude **tự ghi chép** để app luôn cho biết **hạn mức còn lại** của từng quyền lợi, và phát hiện khi công ty bảo hiểm duyệt khác điều khoản.

Dữ liệu chỉ nằm trong app (SQLite của `wallet_ui`), **không đụng Firefly**, không là tài sản, không vào tổng hợp và báo cáo (loại hợp đồng `health` là "chỉ lưu trữ", cấu hình `insurance.storageOnlyKinds` trong `WalletUIClone/health-config.json`). Mọi phép tính nằm trong `WalletUIClone/insurance.js` (`claimInput`, `limits`, `claimChecks`) nên màn hình **Tài khoản › Bảo hiểm › Nhóm bảo hiểm sức khỏe › chi tiết hợp đồng** (mục "Hạn mức còn lại" và "Hồ sơ bồi thường") và skill này cho cùng một kết quả.

## Nguyên tắc

- Số trên thông báo của công ty bảo hiểm là sự thật. Không sửa hạn mức hợp đồng để cho "khớp"; lệch điều khoản thì báo.
- Chỉ hồ sơ **được duyệt** (`approved`, `partial`) mới trừ hạn mức. `rejected` và `pending` được lưu để theo dõi nhưng không trừ.
- Chỉ ghi số được duyệt vào các dòng phân bổ; phần không được duyệt (giảm trừ, loại trừ, đồng bảo hiểm) ghi lý do ngắn vào `note`.
- Không đoán số. Thiếu người được bảo hiểm, ngày khám hoặc số tiền được duyệt thì hỏi người dùng. Không bịa số hồ sơ: không có thì để trống.
- Người dùng đã giao việc ghi chép cho Claude: chạy thử (`--dry-run`), nếu không có mức GẤP và phân bổ chắc chắn thì **ghi luôn**, rồi báo rõ đã ghi gì (ghi sai thì `delete`/ghi lại cùng số hồ sơ). Có mức GẤP, hoặc không chắc phân bổ, thì hỏi trước.
- Không thêm xử lý ngoại lệ cho một hồ sơ hay một người trong code. Sai thì sửa dữ liệu (phân bổ, hạn mức quyền lợi) hoặc báo người dùng quyết định.
- Tiền bồi thường chuyển về tài khoản (nếu người dùng muốn ghi vào sổ) là việc riêng, làm theo cách ghi chép thông thường khi người dùng yêu cầu; skill này không tự ghi vào Firefly.

## Công cụ

`scripts/insurance_claims.py` chạy mã của app trong container `wallet_ui` (cần container đang chạy; không cần đăng nhập). Khi dữ liệu chạy trên máy chủ (finwealth-server), đặt `FINWEALTH_DOCKER_HOST=ssh://bot@100.106.119.10` để `docker exec` chạy trên container `wallet_ui` của máy chủ (cần SSH qua Tailscale và quyền docker). Mặc định chỉ xét hợp đồng `health` (`--kind` để đổi).

```bash
python3 scripts/insurance_claims.py contracts                          # hợp đồng, số hiệu quyền lợi (#id), loại hạn mức
python3 scripts/insurance_claims.py limits [--contract ID|TÊN]         # hạn mức còn lại
python3 scripts/insurance_claims.py claims [--contract ID|TÊN]         # hồ sơ đã ghi
python3 scripts/insurance_claims.py record --file ho-so.json --dry-run # chạy thử: kiểm tra + hạn mức sau hồ sơ, chưa lưu
python3 scripts/insurance_claims.py record --file ho-so.json           # lưu
python3 scripts/insurance_claims.py delete --id N [--dry-run]          # xóa hồ sơ ghi nhầm
python3 scripts/insurance_claims.py setup-limits [--contract ID]       # gắn loại hạn mức cho quyền lợi (hợp đồng năm mới)
```

Mã thoát 2 khi có mức GẤP, 1 khi lỗi đầu vào (thông báo lỗi nói rõ). Ghi lại cùng `claimNo` trong một hợp đồng thì **cập nhật** hồ sơ đó (chạy lại an toàn). Không có `claimNo` thì script cảnh báo nếu trùng ngày khám + cơ sở + số tiền được duyệt với hồ sơ có sẵn.

## Quy trình mỗi lần người dùng gửi thông báo

1. **Đọc thông báo.** PDF/ảnh/thư gửi kèm trong chat. Cần lấy: người được bảo hiểm; số hồ sơ; ngày khám hoặc nhập viện và ngày ra viện; cơ sở y tế; chẩn đoán; số tiền yêu cầu; số tiền được duyệt; từng khoản được/không được duyệt và lý do; ngày duyệt. Một thư có thể gồm nhiều hồ sơ: mỗi hồ sơ một phần tử JSON. PDF có mật khẩu: xin bản đã mở, không đoán mật khẩu.
2. **Chọn hợp đồng** bằng `contracts`: mỗi người một hợp đồng (Phan Huy Tín, Phan Tấn Vinh (ba), Lê Thị Lệ Ảnh (mẹ), Phan Hà Thiện Khôi (Sonic)); năm hợp đồng 01/10–30/09, riêng ba (Phan Tấn Vinh, hợp đồng #6, PJICO) là 01/12–30/11 và đã gia hạn cùng điều khoản đến 30/11/2027 ngay trong hợp đồng đó. Ngày khám ngoài hiệu lực thì không thuộc hợp đồng đó (hồ sơ vẫn ghi được nhưng không trừ hạn mức; script báo GẤP): hỏi người dùng hoặc nhập hợp đồng của năm tương ứng.
3. **Phân bổ số được duyệt vào quyền lợi** (`lines`, tổng không vượt số được duyệt). Dùng tên quyền lợi hoặc `#id` từ `contracts`:

   | Khoản trên thông báo | Quyền lợi | `days` |
   |---|---|---|
   | Tiền giường, ăn, thuốc, xét nghiệm, chẩn đoán hình ảnh, chăm sóc khi nằm viện (kể cả điều trị trong ngày) | Viện phí | số ngày tiền giường |
   | Phòng ICU/HDU/CCU | Phòng chăm sóc đặc biệt / ICU | số ngày |
   | Phòng mổ, gây mê, phẫu thuật viên, thủ thuật | Phẫu thuật / thủ thuật | |
   | Phòng cấp cứu | Điều trị tại phòng cấp cứu | |
   | Xe cứu thương, taxi cấp cứu | Vận chuyển cấp cứu nội địa | |
   | Khám, xét nghiệm trong 30 ngày trước nhập viện | Chi phí trước nhập viện | |
   | Tái khám, thuốc trong 30 ngày sau xuất viện | Điều trị sau xuất viện | |
   | Y tá tại nhà trong 15 ngày sau xuất viện | Y tá chăm sóc tại nhà | |
   | Trợ cấp nằm viện mỗi ngày (chọn đúng mức theo loại bệnh viện: tư/quốc tế/khoa dịch vụ; công; khám dùng BHYT) | Trợ cấp nằm viện: … | số đêm nằm viện |
   | Khám ngoại trú: khám, xét nghiệm, thuốc, Đông y, vật lý trị liệu | Một lần khám và điều trị ngoại trú (mỗi lần khám một dòng) | |
   | Nha khoa (không thẩm mỹ) | Chăm sóc răng | |
   | Vitamin/thuốc bổ kê kèm thuốc điều trị; nước muối, men vi sinh; vớ y khoa, miếng cao dán | các dòng tương ứng trong nhóm Điều khoản mở rộng chính | |
   | Chi phí y tế do tai nạn | Chi phí y tế do tai nạn | |
   | Nhân viên: nghỉ điều trị tai nạn/ốm đau | Trợ cấp lương… | số ngày |

   Thông báo chỉ có tổng, không có chi tiết: phân bổ vào quyền lợi chính của loại điều trị (nội trú: Viện phí; ngoại trú: Một lần khám), ghi `note` "phân bổ theo tổng, chưa có bảng kê", và nói với người dùng nếu cần bảng kê để chính xác hơn.
4. **Lập file JSON** (đặt ở thư mục tạm, không đặt trong repo):

   ```json
   {
     "contract": "Phan Huy Tín",
     "claimNo": "số hồ sơ trên thông báo (bỏ trống nếu không có)",
     "treatmentDate": "2026-11-02", "endDate": "2026-11-04", "approvedDate": "2026-11-20",
     "facility": "Tên cơ sở y tế", "diagnosis": "Chẩn đoán",
     "claimed": 30000000, "approved": 26000000,
     "note": "Lý do phần không được duyệt, đồng bảo hiểm 20%…",
     "source": "Tên file/thư gốc",
     "lines": [
       {"benefit": "Viện phí", "amount": 16000000, "days": 2},
       {"benefit": "Phẫu thuật / thủ thuật", "amount": 9000000}
     ]
   }
   ```
   `status` bỏ trống thì tự suy ra (duyệt hết = `approved`, duyệt một phần = `partial`, 0 đồng = `rejected`); thông báo "đang xem xét" thì đặt `"status": "pending"`. Một thư nhiều hồ sơ: mảng JSON.
5. `record --dry-run`, đọc kiểm tra và hạn mức sau hồ sơ; rồi `record`. Chạy `limits --contract …` nếu cần số tổng thể.
6. **Đối chiếu điều khoản** (script chỉ tự kiểm giới hạn mỗi lần/ngày/ca, hạn mức còn lại và số ngày; các điểm dưới đây Claude kiểm bằng tay với `notes` của hợp đồng và tóm tắt chương trình):

   | Điểm | Điều khoản |
   |---|---|
   | Đồng bảo hiểm | Người thân (không phải nhân viên): ngoại trú đồng bảo hiểm 20% tại các cơ sở trong danh sách (Vinmec, Việt Pháp HN, Hồng Ngọc HN, Thu Cúc, Pháp Việt, Phụ Sản Quốc Tế Sài Gòn, Vũ Anh, Columbia, Hạnh Phúc BD, Phương Châu, Hoàn Mỹ Sài Gòn, An Sinh, Raffles Medical, Victoria Healthcare): số được duyệt phải bằng 80% phần được bồi thường. Nhân viên: không áp dụng |
   | Tiền phòng | Tối đa mỗi ngày: nhân viên 1.800.000, người thân 1.300.000 (Nhóm 4) |
   | Khám ngoại trú | Cần có chẩn đoán và hướng điều trị; chỉ theo dõi/tái khám không thuốc thì không bồi thường (trừ ngoại lệ trẻ em, thai phụ, lần khám đầu) |
   | Loại trừ chính | Khám sức khỏe tổng quát/tầm soát, thẩm mỹ, tiêm chủng, tật khúc xạ mắt, bệnh có sẵn khi chưa qua thời gian chờ, vitamin/thực phẩm chức năng quá hạn mức, điều trị theo yêu cầu ở bệnh viện nhà nước (khám nhanh, chọn bác sĩ), thai sản/vô sinh ngoài điều khoản |
   | Thời gian chờ | Chỉ với người mới tham gia hoặc chưa đủ 365 ngày liên tục: bệnh đặc biệt/có sẵn 180 ngày (người thân), tử vong/thương tật do bệnh đặc biệt 365 ngày. Đọc ghi chú hợp đồng: nếu người dùng đã xác nhận thời gian chờ đã qua (ba, 09/11/2026: đã đủ 365 ngày) thì không áp dụng nữa, và hồ sơ bị từ chối/giảm vì thời gian chờ là lệch điều khoản, báo để khiếu nại |
   | Hạn nộp | Thông báo trong 180 ngày, nộp hồ sơ trong 365 ngày từ ngày điều trị cuối |
   | Thời hạn giải quyết | Hồ sơ đủ: dưới 1 triệu 3 ngày làm việc, dưới 5 triệu 5 ngày, dưới 20 triệu 7 ngày, 20–100 triệu 10–15 ngày, trên 100 triệu 15–20 ngày; chuyển khoản trong 5 ngày làm việc sau thông báo |

   Phần không được duyệt phải có lý do trong thông báo; nếu lý do không khớp điều khoản (hoặc thông báo không nêu lý do) thì báo người dùng để khiếu nại qua Aon (1900 2072) hoặc PTI (1900 545475).
7. **Báo cáo cho người dùng** (ngắn, tiếng Việt): (a) đã ghi hồ sơ nào (người, ngày khám, cơ sở, yêu cầu → duyệt, phần không được duyệt và lý do); (b) hạn mức còn lại của các mục chính (nội trú, ngoại trú và răng, số ngày viện phí, trợ cấp nằm viện) kèm hạn mức chung nếu thực tế còn ít hơn hạn mức riêng; (c) điểm GẤP/CHÚ Ý và việc cần hỏi công ty bảo hiểm; (d) hợp đồng còn bao nhiêu ngày hiệu lực nếu gần hết.

## Loại hạn mức của quyền lợi (`limitType`)

| Loại | Ý nghĩa | Còn lại tính thế nào |
|---|---|---|
| `year` | Tổng cả năm hợp đồng (ví dụ răng 2–3 triệu, trước nhập viện 6 triệu) | Hạn mức trừ tổng số tiền đã được duyệt vào quyền lợi đó |
| `pool` | Hạn mức chung chứa các quyền lợi khác qua `poolId` (nội trú, ngoại trú và răng; trợ cấp nằm viện chỉ giới hạn số ngày) | Hạn mức trừ tổng của chính nó và mọi quyền lợi con; "thực tế còn dùng được" của quyền lợi con là số nhỏ hơn giữa hạn mức riêng và hạn mức chung |
| `day` | Số tiền mỗi ngày (viện phí, trợ cấp nằm viện); `maxCount` là số ngày tối đa trong năm | Số ngày còn lại = tối đa − tổng `days` trên các dòng hồ sơ; script cảnh báo nếu duyệt vượt tiền/ngày |
| `visit` | Mỗi lần khám (3 triệu nhân viên, 2 triệu người thân) | Không có "còn lại"; chỉ kiểm duyệt có vượt giới hạn mỗi lần không |
| `event` | Mỗi ca/lần (phẫu thuật theo yêu cầu 5 triệu/ca, mai táng 4,2 triệu) | Như `visit`; các quyền lợi này vẫn trừ vào hạn mức chung nội trú |

Hạn mức tính theo **năm hợp đồng** (mốc là ngày hiệu lực, hàm `policyYear` trong `insurance.js`): chỉ hồ sơ có ngày khám nằm trong năm hợp đồng chứa ngày đó mới trừ; hợp đồng gia hạn nhiều năm cùng điều khoản tự làm mới hạn mức mỗi năm.

## Gia hạn và năm hợp đồng mới

Gia hạn với điều khoản y nguyên: chỉ kéo dài ngày hết hạn của hợp đồng hiện có (và `endDate` của các quyền lợi), không tạo hợp đồng mới; hạn mức tự làm mới theo `policyYear`. Điều khoản đổi: nhập hợp đồng mới như dưới đây.

### Từ 01/10/2027 (chương trình HSC mới)

Nhập hợp đồng và quyền lợi của năm mới theo tài liệu mới (không tự sao chép số cũ vì mức quyền lợi và nhóm Band có thể đổi), rồi chạy `setup-limits` để gắn loại hạn mức và hạn mức chung theo tên quyền lợi; quyền lợi nào script báo "không có trong hợp đồng này" thì bỏ qua nếu đúng là không có, còn nếu tên khác thì gắn tay bằng cách sửa tên cho khớp mẫu. Hồ sơ của năm cũ giữ nguyên ở hợp đồng cũ.

## Gỡ rối

- "Không tìm thấy hợp đồng": tên người phải khớp một phần tên trong `contracts` (mặc định chỉ hợp đồng `health`); nhiều hợp đồng cùng người thì dùng số hợp đồng.
- "Quyền lợi … khớp nhiều dòng": dùng `#id` hoặc tên đầy đủ trong `contracts`.
- "Tổng số tiền phân bổ vượt số tiền được duyệt": các dòng `lines` phải cộng không quá `approved`; phần dư không phân bổ được cứ để trống.
- Hạn mức không đổi sau khi ghi: kiểm tra ngày khám có nằm trong hiệu lực hợp đồng và trạng thái hồ sơ có phải `approved`/`partial`.
