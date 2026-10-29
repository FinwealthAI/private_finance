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
