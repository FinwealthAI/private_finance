# private_finance

Quản lý tài chính gia đình trên Firefly III, có giao diện riêng Finwealth.

| Thư mục | Nội dung |
|---|---|
| `WalletUIClone/` | Finwealth: giao diện và máy chủ Node (đăng nhập bằng tài khoản Firefly, nhiều hồ sơ, nhóm, quỹ riêng, báo cáo sức khỏe tài chính) |
| `firefly-iii/` | Cấu hình docker (Firefly III, cơ sở dữ liệu, wallet-ui) và script nhập dữ liệu |
| `skills/` | Kỹ năng Claude Code: đối chiếu sao kê thẻ, bảo hiểm, nhập chi tiêu gia đình |

## Chạy lại ở máy mới
Các file bí mật và dữ liệu thật **không** nằm trong git (xem `.gitignore`). Tạo thủ công trong `firefly-iii/`:
- `.env`, `.db.env`: cấu hình Firefly III và cơ sở dữ liệu (mẫu: `database.env` và tài liệu Firefly III).
- `import/token.txt`: token Firefly mặc định; `import/profiles.json`: danh sách hồ sơ, token và nhóm; thư mục `import/db/` chứa cơ sở dữ liệu SQLite của Finwealth.

Sau đó `cd firefly-iii && docker compose up -d --build`. Ứng dụng nghe ở `127.0.0.1:8081` và địa chỉ Tailscale của máy, không mở ra mạng LAN.

Bản chính hiện chạy trên finwealth-server (Tailscale `100.106.119.10`: wallet-ui `:8081`, MCP `:8082`, Firefly `:8083`). Từ máy khác, script Python đọc `FIREFLY_BASE_URL=http://100.106.119.10:8083`, còn script của skill gọi `docker exec wallet_ui` thì đặt `FINWEALTH_DOCKER_HOST=ssh://bot@100.106.119.10`.

**Tự deploy:** push lên `main` là server tự cập nhật trong khoảng 1 phút ([deploy/auto-deploy.sh](deploy/auto-deploy.sh), chạy bằng crontab của user `bot`): đổi `WalletUIClone/` thì build lại wallet-ui + wallet-mcp, chạy unit test trong image mới, backup, thay container và tự quay về bản cũ nếu không lên. Xem tình trạng: `ssh bot@100.106.119.10 private_finance/deploy/auto-deploy.sh status`; nhật ký ở `/home/bot/logs/private_finance-deploy.log`.
