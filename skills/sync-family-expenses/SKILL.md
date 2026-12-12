---
name: sync-family-expenses
description: ĐÃ NGỪNG DÙNG từ 29/10/2026, không chạy skill này. Nó tạo lại bản sao chi tiêu 'Quỹ gia đình' ở hồ sơ gia đình nên làm hồ sơ tổng hợp 'Cả nhà' đếm trùng thu chi. Chi tiêu ghi một lần ở hồ sơ cá nhân (Boss hoặc Madam); góp vào tài sản chung dùng nút Góp vốn của Finwealth.
---

# Sync Family Expenses

> **ĐÃ NGỪNG DÙNG (29/10/2026). Không chạy lại skill này.**
> Mô hình dữ liệu đã đổi: mỗi khoản chi chỉ ghi **một lần** ở hồ sơ nơi tiền thật sự ra (cá nhân của Boss hoặc Madam), hạng mục thật, không còn hạng mục "Quỹ gia đình".
> Hồ sơ gia đình chỉ giữ tài sản chung (bất động sản, vàng, các quỹ). Tiền góp vào tài sản chung dùng nút **Góp vốn** trong Finwealth (ghi hai bút toán Góp vốn ở hai hồ sơ, không tính thu chi). Số liệu cả nhà xem ở hồ sơ tổng hợp **Cả nhà**.
> Chạy lại skill sẽ tạo lại các bản sao chi tiêu và khoản "Góp quỹ" bên hồ sơ gia đình, làm Cả nhà đếm trùng. Nội dung dưới đây giữ lại chỉ để tham khảo lịch sử.


Use `scripts/family_expense_sync.py` for deterministic Firefly reads, duplicate detection, frozen previews, and writes. It reads tokens from the Finwealth profiles file; never print, copy, or put tokens into a plan.

## Invariants

- Source profile defaults to `primary`; accept only withdrawal transactions whose category is `Quỹ gia đình` after accent/case normalization.
- Target profile defaults to `Tài khoản Gia đình` and target asset account to `cash boss`.
- Preserve the source transaction's exact date/time, amount, and description. Ordinary rows become withdrawals from `cash boss` to `Chi tiêu khác`.
- A source row whose normalized description matches a key in `family-sync.local.json` (`special_transfers`, in the private config folder next to `category-rules.local.json`) is an established recurring internal movement (for example a child's education fund): create an internal transfer from `cash boss` to the configured destination account, regardless of the amount. Do not apply this rule to other descriptions merely because their amount is similar. No file means no such rule.
- Infer the parent and child categories from the description, using labeled `cash boss` history from 2025–2026. Never infer either level from amount alone.
- The child category must come from `WalletUIClone/category-taxonomy.json`, which reflects the actual parent-child pairs in `TK gia đình.xlsx`. Store the parent in Firefly `category_name` and the child in a `finwealth-subcategory:<name>` tag. An empty child is valid after review when the Excel taxonomy has children but the description is ambiguous.
- Scope work to 2025–2026 unless the user explicitly chooses another period in a later request. Do not interpret “sync” as permission to backfill both years.
- Every created transaction must carry `external_id=finwealth-family-sync-primary-<source journal id>`. Repeated runs skip this ID.

## Specific Classification Rules

Luật từ khóa nằm ở `WalletUIClone/category-rules.json`, dùng chung với app (gợi ý hạng mục khi nhập tay, rà soát hằng tháng, cố vấn/MCP). Sửa luật ở file đó, không viết cứng trong script. Luật xét theo thứ tự, luật đầu tiên khớp thắng. Các quyết định chính (cập nhật 19/11/2026):

- **Tiền đi đám người khác, theo dịp** (chốt 19/11/2026): đám cưới, đám hỏi → `Lễ nghĩa` ➔ `Weddings`; đám tang, viếng, phúng điếu, đi giỗ nhà người khác, thăm ốm → `Lễ nghĩa` ➔ `Thăm hỏi`; thôi nôi, đầy tháng, tân gia, mừng thọ → `Lễ nghĩa` ➔ `Biếu tặng`. Riêng **kỉ niệm ngày cưới** của hai vợ chồng vào `Tình yêu`. "Cuối năm/cuối tuần" không phải "cưới".
- **Thờ cúng là việc nhà mình**: cúng rằm, mùng một, giỗ nhà mình, đồ cúng → `Nhà cửa` ➔ `Thờ cúng` (không còn thuộc Lễ nghĩa). Chi phí tổ chức dịp của nhà mình theo đối tượng (thôi nôi của con → `Con cái`). Xe, thuê đồ đi đám giữ ở `Đi lại` / `Trang phục`.
- **Đãi cả nhà** (mời đại gia đình): `Lễ nghĩa` ➔ `Big Family`. `Lễ nghĩa` là tên mới của `Hiếu hỉ` (đổi ngày 18/11/2026).
- **Cả nhà đi ăn ngoài** ("cả nhà ăn ...", "ăn chay cả nhà", "ăn dimsum cùng gia đình"): `Ăn tiệm`, KHÔNG phải `Lễ nghĩa`.
- **Khám, tiêm vắc xin, chích ngừa, thuốc của con**: `Con cái` (để trống hạng mục con; luật này đứng trước luật `Sức khỏe`).
- **Điện thoại, laptop, máy tính bảng, PC, màn hình, tai nghe, chuột, bàn phím**: `Đồ công nghệ`. Quà cho ba mẹ vẫn vào `Phụng dưỡng ba mẹ` (luật Phụng dưỡng đứng trước).
- **Mọi khoản chi cho ba mẹ hai bên** (ba mẹ ruột, ba mẹ vợ/chồng; tiền gửi, khám bệnh, quà, lì xì, tiền điện / chi phí nhà ở quê, điện thoại cho ba mẹ; tên gọi riêng khai trong `category-rules.local.json`): `Phụng dưỡng ba mẹ` (không có hạng mục con). Bảo hiểm cho ba mẹ vẫn để `Bảo hiểm`; cho ba mẹ vay / trả nợ ba mẹ vẫn là vay nợ.
- **Từ thiện, cúng dường, vé số, việc tốt chung chung** (trước đây "Pay it forward"): `Từ thiện`. Nhậu / ăn với bạn bè: `Phát triển bản thân` ➔ `Giao lưu, quan hệ`.
- **Phí tài khoản AI / công cụ AI** (Claude AI, ChatGPT...): `Phát triển bản thân` ➔ `Học hành`.
- **Đãi ăn trưa / liên hoan team / nhân viên / đồng nghiệp**: `Phát triển bản thân` ➔ `Giao lưu, quan hệ`.
- **Ăn ngoài (nhà hàng, quán, bún bò, ăn trưa/tối bên ngoài)**: `Ăn tiệm` (cafe bên ngoài: `Ăn tiệm` ➔ `Cafe`). Đi chợ/siêu thị, thực phẩm, đồ ăn mua về: `Ăn ở nhà` (tên mới của `Ăn uống`, đổi ngày 18/11/2026).
- **Phí giữ xe / gửi xe ô tô, xe máy**: `Đi lại` ➔ `Gửi xe`. **Đi metro**: `Đi lại`. **Đăng kiểm**: `Đi lại` ➔ `Sửa chữa, bảo dưỡng xe`.
- **Nạp tiền điện thoại**: `Dịch vụ sinh hoạt` ➔ `Điện thoại di động`. **Phí quản lý chung cư**: `Dịch vụ sinh hoạt`.
- **Vé concert**: `Hưởng thụ` ➔ `Phim ảnh ca nhạc`. **Cắt tóc, mỹ phẩm**: `Trang phục` ➔ `Làm đẹp`.
- **Thanh toán tín dụng / trả thẻ**: KHÔNG phải chi tiêu. Có tài khoản thẻ tín dụng thì ghi chuyển khoản từ ngân hàng sang thẻ; không có thì ghi `Trả nợ` (nhóm nợ, không tính chi sinh hoạt). Script đánh dấu `low` để buộc người duyệt xem lại.

## Workflow

1. Resolve the requested selection. Require explicit journal IDs, a bounded occurrence date range (`--from-date` / `--to-date`), or a bounded entry date range (`--from-created-date` / `--to-created-date` khi người dùng muốn đồng bộ các bút toán vừa nhập bổ sung trong một tháng cụ thể). If none is given, run only `observe`; do not prepare the whole history for import.
2. Run a read-only preview:

   ```bash
   python3 scripts/family_expense_sync.py preview \
     --from-date YYYY-MM-DD --to-date YYYY-MM-DD \
     --output /tmp/family-expense-plan.json
   ```
   (hoặc dùng `--from-created-date YYYY-MM-DD --to-created-date YYYY-MM-DD` nếu lọc theo ngày nhập `created_at`).

3. Review the summary and every row whose `confidence` or `subcategory_confidence` is `low`. The script suggests both levels from exact historical descriptions, domain keywords, then similar labeled descriptions. Use judgment on the description and update `category` or `subcategory` only with values present in the taxonomy. Mark each manually decided confidence as `reviewed`.
4. Validate the reviewed plan without writing:

   ```bash
   python3 scripts/family_expense_sync.py validate \
     --plan /tmp/family-expense-plan.json
   ```

5. Report the bounded period, candidate count, skipped duplicates, total amount, expense/transfer counts and totals, parent-category totals, child-category totals, and any deliberately blank child categories. Obtain explicit user authorization immediately before writing to Firefly.
6. Execute only the reviewed frozen plan:

   ```bash
   python3 scripts/family_expense_sync.py execute \
     --plan /tmp/family-expense-plan.json --confirm
   ```

7. Report created/skipped/failed counts. If any failure occurs, stop; a rerun of the same plan is safe because completed rows are detected by external ID.

When a previously imported row matching a configured `special_transfers` description must be corrected from an expense to the established transfer, reconcile only explicitly reviewed source journal IDs:

```bash
python3 scripts/family_expense_sync.py reconcile-transfers \
  --journal-id SOURCE_ID --confirm
```

This operation must preserve the external ID, date, amount, and description; remove expense/category metadata; and verify the destination `quỹ khuyến học`. Repeated runs skip transfers already corrected.

Use `observe` when learning or explaining the relationship without importing:

```bash
python3 scripts/family_expense_sync.py observe
```

Do not delete, rewrite, or bulk-correct source transactions. Do not execute a plan if the source amount, date, or description changed after preview; regenerate it instead.
