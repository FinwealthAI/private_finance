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

## Mục tiêu tài chính

Menu **Mục tiêu** (và thẻ "Mục tiêu" ở Trang chủ) theo dõi điều bạn muốn đạt. Logic nằm ở `goals.js` (thuần, có test), lưu ở SQLite (bảng `goals`, `goal_entries`, `goal_snapshots`), API `/api/goals*` trong `server.js`.

- **Bốn loại**: *Tiết kiệm / mua sắm* (đạt số tiền X trước ngày Y), *Cho người khác vay / mượn* (chuẩn bị đủ một khoản để cho người khác vay/mượn, xoay vốn giúp người thân; tính tiền đã chuẩn bị y hệt tiết kiệm, đến hạn bấm Hoàn thành thì mặc định ghi bút toán cho vay), *Trả nợ* (giảm dư nợ các khoản vay xuống một mức, thường 0), *Tài sản ròng* (đạt mức tài sản ròng X, số hiện tại lấy từ trang Sức khỏe). Có mẫu chọn nhanh (quỹ khẩn cấp = số tháng chi phí sinh hoạt × chi phí tháng, mua nhà, xe, du lịch, học phí, cưới hỏi, hưu trí...).
- **Mục tiêu số tháng sống được** (loại cũ, ngừng tạo mới từ 16/11/2026, mục tiêu cũ đã chuyển lưu trữ): vẫn hiện đúng, tiến độ tính bằng *tháng* = giá trị nhóm tài sản ÷ chi phí sinh hoạt trung bình mỗi tháng. Nay xem ở báo cáo (mục dưới).
- **Số tháng sống được là báo cáo, không phải mục tiêu** (từ 16/11/2026): Báo cáo › Số tháng sống được (`renderHealthRunway`) theo hồ sơ/nhóm đang xem — xem "Tất cả" thì gồm cả Quỹ đen, "Cả nhà" thì không. Không tạo mục tiêu loại này nữa (`KINDS.runway.retired`, máy chủ từ chối); lúc khởi động, mục tiêu cũ còn theo dõi được chuyển: mốc của nó thành mốc dài hạn của hồ sơ/nhóm rồi lưu trữ (`retireRunwayGoals`). Báo cáo gồm:
  - **Chi phí sinh hoạt** = trung bình nhóm *Chi phí sinh hoạt* của 6 tháng đã qua gần nhất (không gồm tháng đang chạy; `windowMonths` ở `health-config.json`), tự trượt mỗi đầu tháng. Số tháng = tài sản của nhóm ÷ chi phí đó: chi phí tăng thì số tháng giảm.
  - **Mốc dài hạn** (vd. 480 tháng): một mốc cho mỗi hồ sơ/nhóm (`app_settings.runway_targets`, `PUT /api/health/runway-target`, người sửa được phạm vi mới đặt), hiện % đã đạt và còn thiếu bao nhiêu tiền. Ô "Tính trên" chọn nhóm tài sản cho mốc, dòng thời gian và tạm tính; lưu mốc thì lưu luôn nhóm đang chọn.
  - **Dòng thời gian số dư**: đường số dư giảm dần nếu từ hôm nay không còn thu nhập (giá hôm nay, không lãi): *Chỉ số dư hiện có* và *+ BHXH (nếu đóng đủ)* (nét đứt; lương hưu không cộng vào số dư mà giảm phần phải rút mỗi tháng). Vạch mốc nhận lương hưu (kèm số tiền/tháng) và mốc dài hạn, chấm hết tiền; bảng số dư tại các mốc, sau khi hết tiền ghi lương hưu còn thiếu bao nhiêu mỗi tháng. Logic ở `goals.js` (`drawdown`, `balanceAt`).
  - **Tạm tính nếu đóng đủ BHXH**: lương hưu ước tính của những người trong phạm vi đã nhập BHXH (`social.js`: theo từng tháng đóng với mức lương của mốc đang áp dụng, kể cả mốc tăng lương tương lai đã nhập; lương cũ quy về giá hôm nay theo hệ số trượt giá; tỷ lệ hưởng theo số năm đóng). Số dư của nhóm tài sản đang chọn chi dần từng tháng, từ tháng hưởng lương hưu chỉ phải bù phần chi phí còn lại (`runwayWithPensions`): so *số tháng sống được* và *số tiền cần có để đủ mốc dài hạn*, có / không tính BHXH. Chỉ để hoạch định: không cộng vào số dư; giá hôm nay, không lãi, không thu nhập hay tăng lương ngoài các mốc đã nhập; lương hưu chỉ có nếu đóng đủ. Ai cũng tự nhập BHXH ở hồ sơ của chính mình (không ở hồ sơ thành viên khác hay hồ sơ nhóm). Gồm **mọi người trong hồ sơ/nhóm đang xem** đã nhập BHXH (vd. "Cả nhà": Boss và Madam, mỗi người nhập ở hồ sơ của mình), cùng giả định, ai xem được nhóm đều thấy như nhau — cùng phạm vi với trang BHXH (`runwayPlan`). Người dùng ngoài nhóm (hồ sơ/user riêng không thuộc nhóm) không được tính.
- **Tiền đã có đến từ đâu**: mục tiêu tiết kiệm và cho vay = số đã có ban đầu + các khoản góp/rút ghi tay + số dư các tài khoản Firefly gắn với mục tiêu (toàn bộ số dư, hoặc chia một phần: một tài khoản phục vụ được nhiều mục tiêu, vượt số dư thì báo "chia vượt"). Khoản góp ghi tay là phân bổ trên sổ mục tiêu, **không** tạo giao dịch Firefly; vì số dư tài khoản gắn đã tự tính, tiền chuyển vào tài khoản gắn thì không ghi góp tay nữa (hộp thoại góp tay nhắc điều này khi mục tiêu có tài khoản gắn). Trả nợ và tài sản ròng tự tính, không ghi tay.
- **Sửa mục tiêu**: chỉ tài khoản *mới* gắn được kiểm với Firefly; tài khoản đã gắn mà nay bị xóa vẫn được giữ (hiện "Không còn", tính 0) nên đổi trạng thái/sửa tên không bị chặn. Nếu không tự sửa "giá trị lúc bắt đầu": mục tiêu trả nợ thêm/bỏ khoản nợ theo dõi thì mốc cộng/trừ dư nợ hiện tại của khoản đó, mục tiêu số tháng sống được đổi nhóm tài sản thì mốc dời theo chênh lệch hai nhóm hôm nay, để tiến độ đã có không nhảy (`linkChanges`, `rebasedStart`). Mục tiêu có lạm phát được so với số tiền khi tới hạn (đã nhân lạm phát), cả lúc tạo lẫn lúc sửa.
- **Cách tính** (theo thông lệ Firefly III / YNAB / Monarch): % tiến độ = đã có / mục tiêu; *cần góp mỗi tháng* = phần còn thiếu chia số tháng còn lại (làm tròn lên số tháng nguyên và lên nghìn đồng, có tính lãi kỳ vọng %/năm nếu nhập); *dự kiến đạt* theo mức góp dự định, hoặc theo đà thực tế 90 ngày gần nhất nếu chưa đặt mức góp; *tình trạng* so với đường kế hoạch thẳng từ lúc bắt đầu đến hạn, đo bằng số tháng góp: nhanh hơn từ 1 tháng là **vượt tiến độ**, chậm hơn từ 1 tháng là **chậm tiến độ**, quá hạn là **quá hạn**. Mức góp dự định thấp hơn mức cần để kịp hạn được cảnh báo; ô "Thử mức góp" ở trang chi tiết xem trước ngày đạt, không lưu.
- **Ảnh chụp tiến độ**: mỗi ngày có mở xem, tiến độ của mục tiêu lấy số từ tài khoản/tài sản ròng được ghi một dòng (`goal_snapshots`) để vẽ lịch sử và tính đà; mục tiêu chỉ gồm khoản góp ghi tay dựng lịch sử từ chính các khoản góp. Lần xem nào không lấy được giá vàng/ngoại tệ (tài khoản tạm tính theo sổ sách) hoặc số liệu trang Sức khỏe thì không ghi ảnh chụp cho mục tiêu phụ thuộc nguồn đó, để số tạm không nằm lại trong lịch sử.
- **Xử lý khi đến hạn (popup nhắc việc)**: mỗi ngày mở app, nếu có mục tiêu đang theo đuổi mà hạn còn từ 5 ngày trở lại, đến hạn hôm nay hoặc **đã quá hạn chưa xử lý**, một popup hiện lên (`GET /api/goals/due?days=5`, gom mục tiêu của mọi hồ sơ/nhóm người dùng được ghi, nên hiện ở hồ sơ nào cũng thấy). Mỗi mục có: **Hoàn thành** (mục tiêu tiết kiệm hỏi ghi sổ đi kèm: *chi tiêu*, *cho vay* hoặc *chỉ hoàn thành*; ghi sổ mở sẵn màn hình "Thêm ghi chép" với số tiền, diễn giải, tài khoản gắn kèm, và chỉ đánh dấu hoàn thành sau khi bạn lưu giao dịch, hủy thì mục tiêu vẫn đang theo đuổi; mục tiêu của nhóm hỏi ghi ở hồ sơ thành viên nào và tự chuyển hồ sơ), **Tạm dừng** (không theo dõi nữa, không còn nhắc, mở lại được), **Lưu trữ** (cất đi xem lại sau), **Mở**, **Để sau** (nhắc lại ngày mai, nhớ trong trình duyệt). Popup cũng nhắc **hóa đơn định kỳ chưa tự ghi** (bỏ qua hóa đơn bật tự ghi) kèm nút "Ghi ngay". Mọi thao tác trên mục tiêu của hồ sơ/nhóm khác dùng tham số `?scope=<id>` (quyền kiểm tra lại cho phạm vi đích).
- **Lạm phát cho mục tiêu dài hạn** (chỉ loại tiết kiệm/mua sắm có hạn): mục tiêu chỉ có ô tick "Tính lạm phát"; mức lạm phát là **các mốc chung** ở *Cài đặt › Lạm phát* (bảng "Từ năm, %/năm", lưu ở bảng SQLite `app_settings` khóa `inflation`, chỉ chủ sửa, API `GET/PUT /api/settings/inflation`), nên mọi mục tiêu cùng một giả định và đổi mốc là mọi mục tiêu tự tính lại. Mỗi mốc áp dụng từ 1/1 năm đó tới mốc kế tiếp; các năm trước mốc đầu dùng mức của mốc đầu. Số tiền bạn nhập là giá ở *ngày mốc giá* (`price_date`: ngày tạo, đặt lại mỗi lần đổi số tiền hoặc bật/tắt lạm phát; sửa tên, hạn... giữ mốc cũ); số tiền cần khi tới hạn = số nhập × hệ số ghép từng năm theo các mốc, làm tròn nghìn đồng (`inflationFactor`, `inflatedTarget` trong `goals.js`); trang chi tiết ghi mức bình quân tương đương. Chưa có mốc thì không bật được; mục tiêu đã bật mà Cài đặt bị xóa hết mốc thì tạm không nhân lạm phát. Cột `goals.inflation` nay là cờ (1); bản ghi cũ lưu mức % riêng được hiểu là đang bật. Tiền đang có là tiền hôm nay nên các số **hiện tại** (đã có / còn thiếu, %, thanh tiến độ, mốc 25/50/75%) so với số tiền mục tiêu **theo giá hôm nay** (`view.presentTarget`); số đã nhân lạm phát (`view.goalAmount`, tiền lúc tới hạn) chỉ dùng cho phép tính **tương lai**: cần góp mỗi tháng, dự kiến đạt, nếu không góp thêm, đã đạt hay chưa. Biểu đồ vẽ mục tiêu là đường đi lên theo lạm phát.
- **Tháng … cần góp** (`GET /api/goals/plan`, `monthPlan`): việc cần làm trong tháng, không phải dự báo. Mỗi mục tiêu **góp đều** một dòng: số định góp (mức "Góp đều mỗi tháng" hoặc mức tự động — tự đổi khi bạn đổi mức đó), đã góp trong tháng (tiền vào các tài khoản gắn toàn bộ số dư + khoản góp tay) và trạng thái *đã góp đủ / một phần / chưa góp / tự động ngày D*; dòng đầu là tổng còn phải góp. Cảnh báo khi tổng góp đều vượt số để dành được trung bình (trang Sức khỏe). Mục tiêu góp khi có phát sinh chỉ được đếm. Đủ/thiếu khi tới hạn, mức tối thiểu để kịp hạn (tự tính lại khi đổi số tiền, hạn, lãi, lạm phát) nằm ở trang chi tiết.
- **Cách góp** (trang chi tiết): *tự động* (hóa đơn chuyển khoản của app), *góp đều bạn tự chuyển* (đã đặt "Góp đều mỗi tháng", app không tự chuyển) hoặc *góp khi phát sinh*; kèm tiền thực tế vào các tài khoản gắn (toàn bộ số dư) 3 tháng gần nhất, đọc từ Firefly (`goalInflows` → `goals.monthlyInflows`), so với mức góp đều. Ô đầu trang "Góp đều mỗi tháng" là tổng số bạn góp đều; "cần tối thiểu" là mức thấp nhất để kịp hạn.
- **Góp đều hay chờ tăng giá**: chỉ mục tiêu *góp đều* (điền "Góp đều mỗi tháng" hoặc bật góp tự động; `contributesMonthly`) có "cần góp mỗi tháng", được cộng vào ô "Cần góp mỗi tháng" ở đầu trang và vào Kế hoạch tháng này. Mục tiêu còn lại (góp khi có phát sinh, chờ tài sản tăng giá) hiện "nếu không góp thêm, đến hạn có/thiếu bao nhiêu" (`view.idle`): số đang có tự tăng theo "Lãi / tăng giá kỳ vọng (%/năm)" của mục tiêu tới hạn; chưa đặt mức này thì tính theo giá hôm nay. Mục tiêu có "cần góp" bằng 0 mà chưa đạt nghĩa là số đang có cùng mức lãi / tăng giá kỳ vọng đã tự đủ khi tới hạn; trang chi tiết ghi kèm số cần góp nếu không sinh lời. Cố vấn và MCP nhận cùng phân biệt (`contributes`, `shortfallIfNoMoreContribution`). Mục tiêu không góp đều cũng **không có đường kế hoạch thẳng** (không so "vượt/chậm tiến độ", không có ô "Tiến độ so với kế hoạch"): tình trạng là *Tự đủ khi tới hạn* / *Còn thiếu khi tới hạn* theo số đang có tự tăng theo mức kỳ vọng; dự kiến đạt theo đà thực tế, hoặc theo mức tăng giá kỳ vọng khi chưa đủ dữ liệu đà; biểu đồ vẽ đường "nếu chỉ chờ tăng giá" thay cho đường kế hoạch. Mốc 25/50/75% và đà hiện tại giữ nguyên vì vẫn có nghĩa.
- **Ai đã góp** (mục tiêu của nhóm): tài khoản của hồ sơ chung (gia đình) chia theo thành phần góp vốn (`contribution.js`, giống báo cáo Góp vốn; phần không phải Góp vốn là "Chưa rõ nguồn"); tài khoản của hồ sơ cá nhân thuộc về chính người đó; khoản góp ghi tay chọn "Người góp" (thành viên là một người, không gồm hồ sơ chung) lưu ở cột `goal_entries.contributor`. Hiện thanh tỷ lệ và bảng số tiền/% từng người ở trang chi tiết.
- **Giá thị trường cho vàng và ngoại tệ**: tài khoản vàng/ngoại tệ đã thiết lập số lượng (trang Đầu tư) gắn vào mục tiêu được tính theo giá thị trường hiện tại (giá vàng SJC, tỷ giá Vietcombank), chưa thiết lập thì giữ số dư sổ sách; bảng tài khoản gắn kèm ghi giá vốn và lãi/lỗ. Chứng khoán và bất động sản đã ghi lãi/lỗ vào số dư nên dùng số dư. Mục tiêu tạo trước đây có mốc bắt đầu theo giá sổ sách: nếu vàng/ngoại tệ lệch nhiều so với giá vốn, "tiến độ so với kế hoạch" sẽ lệch tương ứng; sửa "giá trị lúc bắt đầu" ở phần Nâng cao nếu muốn đặt lại mốc.
- **Sổ tiết kiệm và hạn mục tiêu** (`savingsAdvice`): với sổ tiết kiệm chưa tất toán gắn vào mục tiêu có hạn: đã đáo hạn chưa tất toán, đáo hạn *sau* hạn mục tiêu (cảnh báo ở danh sách và trang chi tiết), đáo hạn sớm hơn hạn trên 45 ngày (gợi ý kỳ hạn tái tục dài nhất vẫn kịp hạn trong 1/3/6/9/12/24 tháng), hay khớp hạn. Mục tiêu còn thiếu tiền và còn ít nhất 28 ngày được gợi ý kỳ hạn gửi mới hôm nay. Thẻ "Sắp tới" ghi thêm mục tiêu gắn với sổ đáo hạn và sổ có kịp hạn mục tiêu không.
- **Cách góp đều: tôi tự chuyển hoặc tự động hằng tháng** — chọn ngay trong form sửa mục tiêu (mục "Cách góp đều mỗi tháng", dưới "Tài khoản gắn"; nút "Đổi cách góp" ở trang chi tiết mở thẳng tới đó). Số tiền là ô *Góp đều mỗi tháng*. Nút "Góp tiền" chỉ còn ghi *góp tay* / rút tay từng khoản vào sổ mục tiêu (không tạo giao dịch Firefly). *Tự động hằng tháng* (lưu mục tiêu xong form gọi `PUT /api/goals/:id/contribution`, chỉ mục tiêu tiết kiệm/cho vay, người được chia sẻ không đổi được) tạo một hóa đơn định kỳ kiểu "chuyển khoản" của Firefly (cơ chế tự ghi trong `bills.js`, tab Hóa đơn): mỗi tháng vào ngày 1–31 (tháng không có ngày đó thì ngày cuối tháng, tháng sau lại đúng ngày; ngày bắt đầu hóa đơn neo ở tháng có đủ ngày — `contributionAnchor`), app tự chuyển số tiền đã chọn từ một tài khoản tiền mặt/ngân hàng/quỹ riêng sang tài khoản **đã gắn với mục tiêu (toàn bộ số dư)**, nên tiến độ tự tăng và khớp sổ Firefly. Tài khoản nhận: tiền mặt/ngân hàng, quỹ riêng, chứng khoán hoặc bất động sản; sổ tiết kiệm có kỳ hạn, vàng, ngoại tệ chỉ góp tay. Hai tài khoản phải cùng hồ sơ (mục tiêu của nhóm: hồ sơ thành viên chứa tài khoản nhận). Cấu hình lưu ở `goals.contribution`; hóa đơn bị tắt khi mục tiêu tạm dừng/hoàn thành/lưu trữ (bật lại khi mở lại), bị xóa khi chuyển sang góp tay hoặc xóa mục tiêu (các khoản đã chuyển giữ nguyên). Trang chi tiết mục tiêu có mục "Cách góp" cảnh báo nếu hóa đơn đã bị xóa/tắt hoặc tài khoản nhận không còn gắn đủ số dư.
- **Chia sẻ mục tiêu** (nút "Chia sẻ" ở trang chi tiết, chỉ người sửa được phạm vi chứa mục tiêu): chọn từng người dùng (user Firefly đang giữ token của ít nhất một hồ sơ; `GET /api/goals/share-candidates`, `PUT /api/goals/:id/share {emails}`, lưu ở cột `goals.shared_with`). Mục tiêu vẫn thuộc hồ sơ/nhóm của người tạo và hiện ở trang Mục tiêu của người được chia sẻ ở mọi hồ sơ họ xem, nhãn "Chia sẻ bởi …"; người tạo thấy "Đã chia sẻ: …". Người được chia sẻ **sửa** thông tin, **tạm dừng/tiếp tục** và **góp bằng cách gắn tài khoản trong hồ sơ của chính họ** (số dư cộng vào tiến độ, "Ai đã góp" ghi phần của họ; tài khoản người khác đã gắn bị khóa trong form và máy chủ giữ nguyên — `mergeSharedLinks`); **không** xóa, hoàn thành, lưu trữ, góp tay, bật tự động hay đổi danh sách chia sẻ (máy chủ trả 403). Họ thấy tên và số dư các tài khoản gắn với mục tiêu; tiền vào theo tháng thì chỉ thấy ở tài khoản họ được xem. Quyền kiểm ở máy chủ cho mọi thao tác (`goalAccess`: owner / shared); thôi chia sẻ là mất quyền ngay. Mục tiêu được chia sẻ chưa vào popup nhắc hạn của người được chia sẻ.
- **Phạm vi và quyền**: mỗi hồ sơ và mỗi nhóm (vd. Cả nhà) có danh sách riêng. Khi xem hồ sơ tổng hợp, danh sách gồm mục tiêu chung của nhóm (chỉ chủ tạo/sửa được), **mục tiêu của từng thành viên và của các nhóm nằm trọn trong nhóm đang xem** (vd. mục tiêu của "Cả nhà" hiện ở "Tất cả"; chỉ xem, gắn nhãn tên thành viên, nút "Mở hồ sơ" để sang hồ sơ đó sửa). Hồ sơ thành viên khác chỉ xem, giống các mục khác. Hạn mục tiêu hiện trong thẻ "Sắp tới"; cố vấn và MCP đọc được qua công cụ `get_goals` (chỉ đọc).
- **API**: `GET /api/goals` (danh sách + tổng hợp + tài khoản chia vượt), `GET /api/goals/:id` (kèm chuỗi tiến độ, đường kế hoạch, khoản góp), `GET /api/goals/options` (tài khoản/nợ có thể gắn, mẫu), `GET /api/goals/capacity` (khả năng tiết kiệm trung bình, chi phí sinh hoạt, tài sản ròng), `POST /api/goals`, `PUT /api/goals/:id` (kể cả đổi `status`: active/paused/done/archived), `DELETE /api/goals/:id`, `POST /api/goals/:id/entries`, `DELETE /api/goals/:id/entries/:entryId`.
- **Kiểm thử**: `node --test test/goals.test.js`.

## Báo cáo chi tiêu theo hạng mục

- **Chi tiêu theo tháng** (cột chồng): mỗi cột một tháng trong kỳ đang chọn (tháng không chi vẫn có cột 0), chia theo **hạng mục cha** (7 hạng mục lớn nhất của kỳ, còn lại gộp "Khác") hoặc theo **nhóm** (nhóm hạng mục ở Cài đặt). Tooltip ghi từng phần, % và tổng tháng; bấm một đoạn cột mở ghi chép của hạng mục đó; "Xem bảng" hiện bảng số tháng × hạng mục. Phụ đề ghi chi trung bình mỗi tháng, chỉ tính các tháng đủ (tháng hiện tại và tháng đầu bắt đầu giữa tháng bị loại). Tính ở trình duyệt từ cùng danh sách giao dịch của báo cáo (đã bỏ giao dịch vay/nợ), nên tổng các cột bằng tổng chi của trang.
- **Màu theo hạng mục, không theo thứ hạng**: biểu đồ cột và biểu đồ cha – con dùng cùng màu cho cùng hạng mục; đổi kỳ thì hạng mục vẫn còn trên biểu đồ giữ màu cũ (trong phiên). Bảng 7 màu + xám "Khác" đã kiểm bằng công cụ kiểm bảng màu (phân biệt được kể cả khi mù màu với các đoạn kề nhau theo thứ tự xếp chồng); vài màu nhạt dưới 3:1 so với nền nên luôn có bảng số đi kèm. Biểu đồ cha – con cũng gộp phần ngoài 7 hạng mục vào "Khác" để vòng ngoài cộng đúng tổng chi.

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

## MCP cho nền tảng chat

Dịch vụ `wallet-mcp` đưa bộ công cụ của cố vấn ra giao thức MCP để nối Claude, ChatGPT, Cursor, VS Code... (Streamable HTTP + OAuth + cầu nối stdio). Mặc định chỉ đọc, giới hạn hồ sơ theo từng kết nối, thu hồi ngay; claude.ai/ChatGPT cần URL công khai nên chỉ mở khi bạn quyết định. Cách bật, tạo token, nối từng nền tảng và mô hình an toàn: xem [MCP.md](MCP.md). Kiểm thử: `node --test test/mcp.test.js`.
