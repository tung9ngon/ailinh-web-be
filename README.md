# Website Ái Linh

| Thư mục | Nội dung |
|---|---|
| `frontend/` | Next.js 16 + TypeScript – giao diện chuyển từ prototype |
| `backend/` | Express 5 + TypeScript – API, MongoDB |
| `db/init-mongo.js` | Tạo collection, validator, index, dữ liệu gốc MongoDB |
| `db/seed-noi-dung.js` | Nạp bài viết, việc làm, "Người Ái Linh" ban đầu (từ prototype) |
| `docs/` | Plan FE, plan BE, thiết kế DB, yêu cầu API gửi ERP |

## Chạy trên máy (cần Node 22, MongoDB đang chạy ở 127.0.0.1:27017)

```bash
cd backend && npm install && cp .env.example .env && npm run db:init && npm run db:seed && npm run dev   # http://localhost:4000
cd frontend && npm install && npm run dev                                           # http://localhost:3000
```

Chạy lại `db:init`/`db:seed` không ghi đè nội dung đã sửa trong trang quản trị; muốn đưa về dữ liệu gốc (chỉ dev): `AILINH_SEED_OVERWRITE=1 npm run db:init && AILINH_SEED_OVERWRITE=1 npm run db:seed`.

FE chuyển tiếp `/api/*` sang BE (biến `BACKEND_URL`, mặc định `http://localhost:4000`).

Worker đẩy phiếu sang ERP (chạy riêng). Chưa có ERP thật thì dùng ERP giả lập:

```bash
cd backend && npm run fake-erp   # http://localhost:8001
cd backend && npm run worker     # đọc ERP_BASE_URL trong .env
```

Thử đăng nhập Cổng Đối tác không cần ERP thật (tài khoản giả lập 0900000000 / gia-lap):

```bash
cd backend && FAKE_ERP_CORS_ORIGIN=http://localhost:3000 npm run fake-erp
cd frontend && NEXT_PUBLIC_ERP_URL=http://localhost:8001 npm run dev
```

## Trang quản trị `/quan-tri`

Tạo tài khoản admin đầu tiên (mật khẩu nhập ẩn, ≥ 10 ký tự):

```bash
cd backend && npm run staff:create -- admin@ailinh.com.vn "Tên quản trị" admin
```

Bản chạy thật cần đặt `SESSION_SECRET` (backend) và `REVALIDATE_SECRET` giống nhau ở cả backend và frontend.

## Chạy thật – bắt buộc

Chi tiết và lý do: `docs/05-kiem-tra-truoc-khi-len.md` mục 4.2 và 6.

- BE: `NODE_ENV=production`, đủ `SESSION_SECRET` (≥ 32 ký tự), `IP_HASH_SALT`, `REVALIDATE_SECRET`. Thiếu biến nào thì BE dừng ngay khi khởi động.
- FE: `REVALIDATE_SECRET` trùng với BE; build khi BE đang chạy.
- Đặt reverse proxy (nginx/CDN) trước Next, **ghi đè** `X-Forwarded-For` bằng IP thật của khách. BE mặc định chỉ nghe `127.0.0.1` (`HOST`).
- Sao lưu hằng ngày bằng cron. Ví dụ cron chạy lúc 02:30:

  ```bash
  30 2 * * * cd /duong-dan/backend && npm run backup >> storage/backup.log 2>&1
  ```

  - Script sao lưu DB cùng thư mục CV và ảnh, giữ `BACKUP_KEEP_DAYS` ngày (TẠM 14).
  - Khôi phục ra DB mới để kiểm tra: `npm run restore -- storage/backup/<file>.archive.gz ailinh_web_kiemtra`.
- Giám sát: `curl http://127.0.0.1:4000/health` trên máy chủ BE. Kết quả gồm tình trạng DB và số phiếu kẹt đẩy ERP (`outbox.failed`, `outbox.oldest_pending_min`).

## Kiểm thử

```bash
cd backend && npm test   # dùng DB riêng ailinh_web_test
```
