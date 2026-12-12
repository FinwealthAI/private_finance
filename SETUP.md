# Cài home-wallet từ đầu

Đi từ lúc clone code đến lúc chạy được, kèm cách nối với 3 dự án còn lại. Chi tiết từng phần: giao diện ví ở
[WalletUIClone/README.md](WalletUIClone/README.md), MCP ở [WalletUIClone/MCP.md](WalletUIClone/MCP.md). Cài cả hệ 4 dự
án theo đúng thứ tự thì xem `docs/SYSTEM.md` trong repo central-brain.

home-wallet gồm 3 phần chạy bằng Docker Compose trong `firefly-iii/`:

| Phần | Container | Cổng trên máy (mặc định chỉ 127.0.0.1) |
|---|---|---|
| Firefly III (sổ sách) + MariaDB | `firefly_iii_core`, `firefly_iii_db` | `80` |
| Giao diện ví (wallet-ui) | `wallet_ui` | `8081` |
| MCP của ví (wallet-mcp) | `wallet_mcp` | `8082` (trong container là `8090`) |

Ví là nơi **duy nhất** ghi bảo hiểm. health_finwealth và central-brain chỉ đọc (hoặc đề xuất ghi) qua MCP của ví, bằng
token riêng; không ai mở DB của ví.

## 0. Cần gì

| Thứ | Để làm gì | Bắt buộc? |
|---|---|---|
| Linux hoặc macOS, git | máy chạy | có |
| Docker Engine + compose plugin | chạy Firefly, ví, MCP | có (chạy thật) |
| Node 22+ | thử nhanh bằng dữ liệu mẫu, chạy test | có (thử nhanh) |
| Tailscale | mở ví từ điện thoại, cho máy khác gọi MCP | nên có |
| Khoá Anthropic API, tài khoản SMTP | cố vấn AI, thư quên mật khẩu | tuỳ chọn |

## 1. Clone

```bash
mkdir -p ~/workspace && cd ~/workspace
git clone https://github.com/FinwealthAI/private_finance.git home-wallet
cd home-wallet
```

Repo trên GitHub còn tên `private_finance` cho tới khi đổi tên sang `home-wallet`; sau đó GitHub tự chuyển địa chỉ cũ
sang tên mới, nên lệnh trên vẫn dùng được. Nhánh có tách phần cấu hình
cá nhân đang là `tach-cau-hinh-ca-nhan`. Chưa gộp vào `main` thì thêm `-b tach-cau-hinh-ca-nhan` vào lệnh clone.

## 2. Tạo file riêng (không commit)

```bash
firefly-iii/init-local.sh
```

Script không ghi đè tệp đã có. Nó tạo:

| Tệp | Có gì | Cần làm thêm |
|---|---|---|
| `firefly-iii/.env`, `firefly-iii/.db.env` | cấu hình Firefly, khoá `APP_KEY`, mật khẩu DB (đã sinh ngẫu nhiên) | sửa `SITE_OWNER` thành email của bạn |
| `firefly-iii/import/token.txt` | trống | dán Personal Access Token của Firefly (mục 4) |
| `firefly-iii/import/profiles.json` | trống | để nguyên: app tự tạo hồ sơ "Tài khoản chính" |
| `firefly-iii/import/db/`, `import/config/` | thư mục trống | |

Tệp tuỳ chọn, chép tay rồi `chmod 600`:

| Tệp | Chép từ | Khi nào |
|---|---|---|
| `firefly-iii/docker-compose.override.yml` | `docker-compose.override.example.yml` | mở ví/MCP trên IP Tailscale: thay `100.64.0.1`, `ten-may`, `ten-tailnet` |
| `firefly-iii/import/anthropic.env` | `import.example/anthropic.env.example` | dùng cố vấn AI |
| `firefly-iii/import/wallet-mail.env` | `import.example/wallet-mail.env.example` | gửi thư quên mật khẩu |
| `firefly-iii/import/config/*.local.json` | `import.example/config/` | đổi ví nguồn góp, luật hạng mục (xem README) |

## 3. Thử nhanh bằng dữ liệu mẫu (không cần Docker, không cần tài khoản)

Dữ liệu bịa, có một Firefly giả chạy trong bộ nhớ. Không đụng `firefly-iii/import/`.

```bash
cd WalletUIClone
npm ci                                                         # chỉ cần cho cố vấn AI; bỏ qua vẫn chạy được phần còn lại
node scripts/sample-data.js --out /tmp/vi-mau --serve          # Firefly giả ở cổng 8099, để cửa sổ này chạy
```

Cửa sổ thứ hai (giao diện ví):

```bash
cd WalletUIClone
(set -a; . /tmp/vi-mau/sample.env; set +a; PORT=18081 node server.js)
```

Mở `http://127.0.0.1:18081`, đăng nhập `a@example.com` / `mat-khau-mau-a-123` (chủ hộ mẫu).

Cửa sổ thứ ba (MCP của ví):

```bash
cd WalletUIClone
(set -a; . /tmp/vi-mau/sample.env; set +a; PORT=18082 WALLET_UI_URL=http://127.0.0.1:18081 node mcp-server.js)
```

Cửa sổ thứ tư, kiểm tra:

```bash
. /tmp/vi-mau/sample.env
curl -s http://127.0.0.1:18082/healthz; echo
curl -s -H "Authorization: Bearer $MCP_TOKEN_STRICT" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' http://127.0.0.1:18082/mcp \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"thu","version":"0"}}}' | head -c 300; echo
# token dịch vụ cho health_finwealth, tạo trên DB mẫu:
(cd WalletUIClone && WALLET_DB_FILE=/tmp/vi-mau/wallet-ui.db node mcp-admin.js service --email a@example.com \
  --label "Health Finwealth" --tools get_health_insurance_data)
```

Chạy test: `cd WalletUIClone && node --test`.

## 4. Chạy thật

```bash
cd firefly-iii
docker compose up -d app db
```

1. Mở `http://localhost` (cổng 80), đăng ký tài khoản đầu tiên: tài khoản này là **chủ** (owner) của Firefly.
2. Trong Firefly: **Options › Profile › OAuth › Personal Access Tokens** › tạo token, dán vào `import/token.txt`.
3. Bật phần còn lại:

```bash
docker compose up -d --build
```

4. Mở `http://localhost:8081`, đăng nhập bằng email và mật khẩu Firefly. Đăng nhập web một lần là điều kiện để tạo
   token MCP cho email đó (mục 6).

Máy chủ chạy tự cập nhật khi push lên `main` dùng `deploy/auto-deploy.sh` (xem README); máy cá nhân không cần.

## 5. Kiểm tra chạy đúng

```bash
docker compose ps                                                   # 5 container chạy, wallet_mcp "healthy"
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8081/     # 200
curl -s http://127.0.0.1:8082/healthz; echo                         # MCP sống
docker exec -it wallet_mcp node mcp-admin.js list                   # danh sách kết nối MCP
```

Lệnh `curl … /mcp` ở mục 3 (đổi cổng thành 8082, dùng token thật) trả về `instructions` là token dùng được.

## 6. Nối với các dự án khác

Mọi token tạo bằng `mcp-admin.js` trong container `wallet_mcp`, **in ra một lần**: chép ngay vào `.env` bên kia.
Email dùng phải đã đăng nhập web ví ít nhất một lần.

| Ai dùng | Lệnh tạo token | Dán vào |
|---|---|---|
| health_finwealth (nhập bảo hiểm, chỉ đọc) | `docker exec -it wallet_mcp node mcp-admin.js service --email <email-chủ> --label "Health Finwealth" --tools get_health_insurance_data` | `WALLET_MCP_TOKEN` trong `health_finwealth/mcp/.env` |
| central-brain, đọc | `docker exec -it wallet_mcp node mcp-admin.js token --email <email-chủ> --label central-brain` | `WALLET_MCP_TOKEN` trong `central-brain/.env` |
| central-brain, ghi (thẻ duyệt mỗi lần) | `docker exec -it wallet_mcp node mcp-admin.js token --email <email-chủ> --label central-brain-ghi --write --privacy off` | `WALLET_WRITE_MCP_TOKEN` trong `central-brain/.env` |

URL MCP bên kia điền:

- cùng máy: `http://127.0.0.1:8082/mcp`;
- máy khác qua Tailscale: `http://<IP Tailscale máy ví>:8082/mcp`, sau khi thêm cổng `"<IP>:8082:8090"` và host đó vào
  `ALLOWED_HOSTS` của `wallet-mcp` trong `docker-compose.override.yml`.

**Bảng bí danh chung (tuỳ chọn).** Bí danh của cả 4 dự án nằm ở comm-radar, sửa ở trang `/aliases` bên đó. Để MCP của
ví che tên theo cùng bảng: điền `COMM_RADAR_ALIASES_URL=http://<IP Tailscale máy comm-radar>:8710/internal/aliases` và
`COMM_RADAR_ALIASES_TOKEN=<ALIASES_READ_TOKEN của comm-radar>` vào `firefly-iii/.env`, rồi `docker compose up -d wallet-mcp`.
Ví hỏi lại mỗi phút và giữ bản sao `import/db/shared-aliases.json` khi comm-radar tắt. Bí danh cũ trong
`MCP_MEMBER_ALIASES`: dán nguyên giá trị vào ô "Nhập danh sách có sẵn" ở `/aliases` của comm-radar (mục khoá bằng id cứ
để lại trong biến này). Thứ tự che tên: 1) bảng bí danh chung; 2) không có trong bảng thì `MCP_MEMBER_ALIASES`; 3) không ai đặt bí danh thì giữ tên thật. **Tên không có bí danh được gửi nguyên văn tới AI trên mây** (Claude, ChatGPT, Gemini…) khi bạn nối MCP vào đó; muốn che tên nào thì đặt bí danh cho tên đó. Trùng tên thì bảng chung thắng. Các lớp che khác (ngày sinh, email, số thẻ/tài khoản, số hợp đồng) vẫn giữ.

Token dịch vụ không bị "Đăng xuất mọi thiết bị" hay khởi động lại thu hồi; hết hạn (mặc định 365 ngày) thì tạo lại.
Thu hồi: `docker exec -it wallet_mcp node mcp-admin.js revoke <id>`.

## 7. Sự cố hay gặp

- Ví báo không đọc được Firefly: `import/token.txt` trống hoặc token đã bị xoá trong Firefly. Tạo lại token, rồi
  `docker compose up -d wallet-ui wallet-mcp`.
- `403 Host không được phép`: thêm tên hoặc IP đang dùng vào `ALLOWED_HOSTS` của `wallet-ui` hoặc `wallet-mcp`.
- `mcp-admin.js` báo email chưa đăng nhập: đăng nhập web ví bằng email đó một lần rồi chạy lại.
- Docker tạo nhầm thư mục `gold-price.json`: xoá thư mục đó, chạy lại `init-local.sh`.
- Thêm: mục "Sự cố thường gặp" trong `WalletUIClone/MCP.md`.
