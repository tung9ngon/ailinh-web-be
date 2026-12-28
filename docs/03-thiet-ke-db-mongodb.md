# Thiết kế CSDL MongoDB – Website Ái Linh

| | |
|---|---|
| Phiên bản | 0.4 – nháp (0.4 ngày 24/11/2026: thêm `rate_limits`, `staff_users.session_ver`, `newsletter_subscribers.resubscribe_requested_at` – GĐ B6. 0.2 ngày 22/11/2026: thêm `articles.link`, `event.partner`, `people.job_group`, `people.cta_label`; script nạp nội dung. 0.3 ngày 24/11/2026: thêm trường cho quản trị đợt 2, nạp dữ liệu không ghi đè) |
| Ngày lập | 20/11/2026 |
| CSDL | MongoDB 7.0, database `ailinh_web` |
| Script | `db/init-mongo.js` (tạo collection, validator `$jsonSchema`, index, dữ liệu gốc); `db/seed-noi-dung.js` (nạp bài viết, vị trí tuyển dụng, "Người Ái Linh" từ `db/seed/noi-dung.json`, chạy sau init) |
| Nguồn | Prototype artifact "Ái Linh – Website tổng" (bản 1794827433-e31a) |

**Chạy lại script nạp dữ liệu** (`init-mongo.js`, `seed-noi-dung.js`): mặc định chỉ thêm bản ghi còn thiếu, không ghi đè nội dung đã sửa qua trang quản trị. Muốn đưa về dữ liệu gốc (dev/test): `AILINH_SEED_OVERWRITE=1`.

## 1. Nguyên tắc

1. **ERPNext là nguồn gốc** của hàng hoá, giá, tồn, Lead, Quotation, đơn hàng, tài khoản đối tác. MongoDB **không lưu bản chính** các dữ liệu này, chỉ cache ngắn (`api_cache`).
2. **MongoDB là nguồn gốc** của: nội dung website, bản lưu form người dùng gửi, đăng ký bản tin, tài khoản nhân viên quản trị, nhật ký.
3. **API MBW**: chưa có tài liệu → chỉ chừa `source: 'mbw'` trong `api_cache` và `integration_logs`. Collection nghiệp vụ cho MBW thiết kế sau khi có tài liệu.
4. **Không có collection mật khẩu đối tác.** Đối tác đăng nhập thẳng ERPNext.
5. Mọi collection có **validator `strict` / `error`**: ghi sai cấu trúc bị MongoDB từ chối, không chỉ dựa vào BE.
6. Tiền lưu **VND, số nguyên**; phần trăm lưu **số %** (vd `0.5` = 0,5%); riêng `promotions.rules.rate` giữ dạng **tỉ lệ** (0.36 = 36%) như biến `PROMO` gốc.
7. Thời gian lưu `Date` (UTC); hiển thị theo `Asia/Ho_Chi_Minh` (+07:00).

## 2. Danh sách collection (18)

| Nhóm | Collection | Mục đích | Trang dùng |
|---|---|---|---|
| Cấu hình | `site_settings` | 1 tài liệu `_id: 'main'`: tên công ty, hotline, Zalo, email, thương hiệu phân phối | Mọi trang (footer, Liên hệ) |
| | `pages` | Sổ đăng ký trang: tên, vị trí menu, trạng thái, SEO (thay `PAGES` trong `master.js`) | Header, sitemap |
| | `locations` | Showroom, kho, văn phòng | Liên hệ, Mẫu vật, Thanh lý, Tuyển dụng |
| | `brands` | Thương hiệu phân phối | Về Ái Linh |
| Nội dung | `banners` | Ảnh slider trang chủ | Trang chủ |
| | `people` | Lãnh đạo (`leader`), "Người Ái Linh" (`story`) | Về Ái Linh, Tuyển dụng |
| | `articles` | Bài viết + sự kiện (sự kiện là bài có `event`) | Tin tức |
| | `jobs` | Vị trí tuyển dụng | Tuyển dụng |
| | `membership_tiers` | 5 hạng VIP Benefit theo năm chính sách | KH ưu tiên |
| | `promotions` | Chương trình khuyến mại và quy tắc tính | Khuyến mại |
| Giao dịch | `requests` | **Mọi form gửi lên** (5 loại), kèm trạng thái xử lý và đồng bộ ERP | Liên hệ, Mẫu vật, Thanh lý, Tin tức, Tuyển dụng |
| | `newsletter_subscribers` | Đăng ký nhận bản tin | Tin tức |
| Hệ thống | `staff_users` | Nhân viên quản trị và vai trò | Admin |
| | `counters` | Sinh số thứ tự mã phiếu theo ngày | BE |
| | `api_cache` | Cache dữ liệu ERP/MBW, tự xoá khi hết hạn (TTL) | Thanh lý |
| | `integration_logs` | Nhật ký gọi ERP/MBW, tự xoá sau 90 ngày | BE |
| | `audit_logs` | Nhật ký thao tác quản trị | Admin |
| | `rate_limits` | Bộ đếm giới hạn tần suất form công khai, tự xoá khi hết cửa sổ (TTL) | BE |

## 3. Quan hệ

```
pages ─┐
site_settings ── (footer, liên hệ)
locations ◄── jobs.location_slugs[]              (tham chiếu theo slug)
          ◄── requests.payload.recv               (enum chuẩn hoá, xem 4.11)
articles ◄── requests.payload.article_id          (type = event_registration)
jobs     ◄── requests.payload.job_id              (type = job_application)
staff_users ◄── requests.assignee_id, requests.notes[].by, articles.author_id, audit_logs.actor_id
requests.erp.name ──► chứng từ ERPNext (Lead / Quotation / phiếu mẫu vật)
requests.code ◄── integration_logs.request_ref
```

Nhúng (embed) thay vì tách collection: nội dung bài (`body`), thông tin sự kiện (`event`), dòng mẫu vật/dòng hàng (`payload.items`, `payload.lines`), ghi chú xử lý (`notes`), bậc khuyến mại (`rules`). Lý do: luôn đọc cùng tài liệu cha, số phần tử nhỏ và có giới hạn.

## 4. Chi tiết collection

Ký hiệu: **in đậm** = bắt buộc.

### 4.1 `site_settings`
| Trường | Kiểu | Ghi chú |
|---|---|---|
| **`_id`** | `'main'` | Duy nhất 1 tài liệu |
| **`company_name`** | string | `CÔNG TY CỔ PHẦN THƯƠNG MẠI VÀ XNK ÁI LINH` |
| `tagline` | string | `Tổng đại lý An Cường tại miền Bắc` |
| **`hotline`** | `{display, tel}` | `0943.8888.63` / `0943888863` |
| `zalo_url`, `email` | string | `https://zalo.me/0943888863`, `info.srbn@ailinh.com.vn` |
| `distributor_brands` | string[] | An Cường, AConcept, Malloca, Hettich, Imundex, Schneider |
| `erp_base_url` | string | `https://erp.ailinh.com.vn` |
| **`updated_at`** | date | |

### 4.2 `pages`
| Trường | Kiểu | Ghi chú |
|---|---|---|
| **`_id`** | string | slug, vd `hang-thanh-ly` |
| **`name`** | string | |
| `menu` | `'l'` \| `'r'` \| null | null = không nằm trên menu |
| `order` | number | |
| **`status`** | `built` \| `coming_soon` | `coming_soon` → FE dẫn về trang "Sắp ra mắt" |
| `seo` | `{title, description, og_image}` | |
Index: `{menu, order}`.

### 4.3 `locations`
| Trường | Kiểu | Ghi chú |
|---|---|---|
| **`slug`**, **`name`** | string | slug duy nhất |
| **`type`** | `showroom` \| `warehouse` \| `office` | |
| **`status`** | `open` \| `coming_soon` \| `closed` | Hưng Yên = `coming_soon` |
| `address`, `phone`, `email`, `scale_note`, `map_url` | string \| null | |
| `geo` | GeoJSON Point \| null | Index `2dsphere` (sparse) |
| `erp_warehouse` | string \| null | Tên kho ERPNext, vd `Tổng kho Thường Tín - AL` |
| `use_for` | enum[] | `visit`, `pickup`, `sample_pickup`, `recruit` |

Dữ liệu gốc: 5 điểm. **Trụ sở Hà Nội** và **Kho Phú Thọ** chỉ có tên (lấy từ ô "Nơi muốn làm việc" của form tuyển dụng): `address = [thiếu]`.

### 4.4 `brands`, 4.5 `banners`, 4.6 `people`
Cấu trúc đơn giản, xem script. Bổ sung 24/11/2026 (nguồn: prototype): `brands.logo` đổi thành `{src, w, h}` (kích thước gốc file), thêm `caption` (ve-ai-linh.html), `description` (san-pham.html); `banners.variant` (`sky`); `people.cutout` (ảnh lãnh đạo tách nền); `locations.summary`, `locations.map_pos` (PLACES trong ve-ai-linh.html); `site_settings.showroom_line` (chân trang); `promotions.rules.tiers[].qty_label` (bảng giá MDF). `banners.placement` hiện chỉ có `home_hero`; `people.kind` ∈ `leader`, `story`. `people.job_group` (`job` trong prototype tuyen-dung.html) và `people.cta_label` (`go`): khối việc và chữ trên nút của thẻ "Người Ái Linh".

### 4.7 `articles`
| Trường | Kiểu | Ghi chú (tên trường trong prototype) |
|---|---|---|
| **`slug`** | string, mẫu `^[a-z0-9]+(-[a-z0-9]+)*$` | `slug`; duy nhất |
| **`category`** | enum | `tin-ai-linh`, `su-kien`, `cam-nang`, `khuyen-mai`, `noi-bo` (`cat`) |
| **`title`**, `excerpt` | string | `title`, `ex` |
| `body` | `[{type, text?, src?, items?}]` | `body` dạng `[['p', …], ['h', …]]` → đổi thành object; `type` ∈ `p, h, img, quote, list` |
| `cover` | `{src, alt}` \| null | `img` |
| `swatch` | string \| null | `sw` – hoạ tiết thay ảnh |
| `featured` | bool | `featured` |
| `read_minutes` | number | `read` |
| **`status`** | `draft` \| `published` \| `archived` | |
| `published_at` | date | `date` |
| `event` | object \| null | `ev`: `start` (**bắt buộc nếu có event**), `end`, `where`, `audience` (`who`), `capacity`, `erp_campaign`, `registration_open`, `partner` (sự kiện dành cho đối tác) |
| `link` | `{page, label}` \| null | `link` dạng `[id trang, chữ nút]` – nút dẫn tới một trang của site |
| `search_text` | string | Tiêu đề + tóm tắt **đã bỏ dấu, chữ thường**; BE sinh khi lưu |
| `seo` | `{title, description, og_image}` | Nhập ở form soạn bài; ô trống thì dùng tiêu đề, tóm tắt, ảnh bìa của bài |
| `author_id`, `created_at`, `updated_at` | | |

Index: `slug` (unique); `{status, category, published_at:-1}`; `{status, featured, published_at:-1}`; `event.start` (chỉ bài `su-kien`); text index trên `search_text` (`default_language: 'none'`, để không bị bộ tách từ tiếng Anh làm sai).

### 4.8 `jobs`
| Trường | Kiểu | Ghi chú |
|---|---|---|
| **`slug`**, **`title`** | string | |
| **`group`** | enum | `ban, mua, vp, xe, kho, sx` – 6 khối trong `tuyen-dung.html` |
| `summary` | string | `ex` |
| `duties`, `requirements` | string[] | `mt`, `yc` |
| `image` | `{src, focal}` | `img`, `op` |
| `location_slugs` | string[] | → `locations.slug` |
| **`status`** | `open` \| `closed` \| `draft` | |

### 4.9 `membership_tiers`
Một tài liệu cho mỗi hạng, mỗi năm chính sách. Unique `{policy_year, code}`.

Dữ liệu gốc (bảng D.3 "Hạng khách hàng 2026 (chính sách VIP Benefit)", gửi 15/11/2026, theo biến `T` trong `khach-hang-uu-tien.html`). Prototype ghi ngưỡng bằng **triệu đồng**; DB lưu VND theo công thức `VND = triệu × 1.000.000`.

| Hạng | Ngưỡng DS hàng hoá (VND) | Ngưỡng DS phụ kiện (VND) | CK nguyên vật liệu | CK noline | CK phụ kiện |
|---|---|---|---|---|---|
| Silver | 1.000 × 10⁶ = 1.000.000.000 | 50 × 10⁶ = 50.000.000 | 0,5% | 2% | 37% |
| Gold | 2.000.000.000 | 100.000.000 | 1% | 3% | 37% |
| Ruby | 3.000.000.000 | 150.000.000 | 1,5% | 4% | 38% |
| Platinum | 4.000.000.000 | 200.000.000 | 2% | 5% | 38% |
| Diamond | 5.000.000.000 | 250.000.000 | 3% | 6% | 40% |

Quy tắc xét (trang KH ưu tiên): phải đạt **cả** ngưỡng hàng hoá **và** ngưỡng phụ kiện của hạng.

### 4.10 `promotions`
| Trường | Kiểu | Ghi chú |
|---|---|---|
| **`slug`**, **`title`** | string | |
| **`type`** | enum | `accessory_tiers`, `noline_first_order`, `volume_price` |
| **`status`** | `draft` \| `active` \| `ended` | |
| `valid_from`, `valid_to` | date \| null | Prototype `hieuLuc = null` → `[thiếu: thời gian hiệu lực]` |
| **`rules`** | object | Cấu trúc theo `type` (bên dưới) |
| `erp_refs` | object | Mã nhóm hàng / mã hàng ERPNext |

`rules` theo loại (dữ liệu gốc từ biến `PROMO` trong `khuyen-mai.html`):
- `accessory_tiers`: `basis`, `retail[] {min_vnd, rate, label, free_shipping?}`, `dealer[]`. Khách lẻ có 7 bậc, từ "Dưới 5tr" (0%) đến "Từ 40tr" (40%); đại lý 1 bậc "Từ 7tr" (40%). **Ngưỡng tính trên giá trị đơn sau chiết khấu, trước VAT.** `erp_refs.item_group = '24 - Phụ Kiện'`.
- `noline_first_order`: `rate = 0.05`, điều kiện "Đơn hàng Noline đầu tiên hoặc >3 tháng chưa có đơn Noline".
- `volume_price` (ván MDF 17mm, Item `200000045`): `list_price_vnd = 475000`, 700 tấm/cont, 8 bậc; trừ bậc "Mua lẻ" (475.000đ), các bậc còn lại có `price_vnd = null` → hiện "Liên hệ" (`[thiếu: giá các bậc]`).

### 4.11 `requests` – bản lưu mọi form

Một collection, phân loại bằng `type`. Validator dùng `oneOf`: mỗi `type` bắt buộc đúng cấu trúc `payload` riêng.

**Trường chung**
| Trường | Kiểu | Ghi chú |
|---|---|---|
| **`code`** | string `^(GL\|MV\|TL\|SK)-yyMMdd-nnnn$`, riêng `UV-yyyyMMdd-nnnn` (từ 02/12/2026; mã UV cũ yyMMdd vẫn hợp lệ) | Mã phiếu trả cho khách; unique. Số `nnnn` lấy từ `counters` |
| **`type`** | enum | `callback`, `sample_request`, `clearance_hold`, `event_registration`, `job_application` |
| **`status`** | enum | `moi` → `dang_xu_ly` → `da_lien_he` → `hoan_tat`; hoặc `huy`, `spam` |
| **`contact`** | `{name ≥2 ký tự, phone ^0\d{9}$, email?, org?, role?}` | SĐT chuẩn hoá trước khi lưu (`+84…` → `0…`) |
| **`payload`** | object | Theo `type`, bảng dưới |
| `flags` | enum[] | `stock_unverified`, `duplicate_suspect` |
| `source` | `{page, ref, utm, user_agent, ip_hash}` | Không lưu IP thô |
| `consent` | `{accepted, at, text_version}` | |
| `assignee_id`, `notes[]` | | Người xử lý, ghi chú nội bộ |
| **`erp`** | `{status, doctype, name, attempts, next_try_at, last_error, synced_at}` | Outbox đẩy sang ERPNext; `status` ∈ `pending, synced, failed, skipped` |
| `retain_until` | date \| null | Index TTL: tới hạn MongoDB tự xoá. Thời hạn `[thiếu: chính sách lưu dữ liệu cá nhân]` |

**`payload` theo loại**
| `type` | Form | Mã | `payload` |
|---|---|---|---|
| `callback` | Liên hệ – gọi lại | `GL` | **`need`** ∈ 5 mục: Tư vấn vật liệu, Báo giá, Hẹn xem showroom, Hợp tác đại lý, Báo tin khai trương Hưng Yên |
| `sample_request` | Đăng ký mẫu vật | `MV` | `role` ∈ Đại lý, Xưởng sản xuất, Kiến trúc sư, Nhà thầu; **`recv`**; `address`; `date_needed`; `note`; **`items[]`** `{code ≤30 ký tự, kind ∈ chip/tam/cat, qty 1–10}`, 1–20 dòng |
| `clearance_hold` | Hàng thanh lý – đặt giữ (**giai đoạn sau** – luồng khách lẻ; cấu trúc giữ sẵn) | `TL` | **`recv`**; `note`; **`lines[]`** `{item_code, item_name, qty > 0, rate, uom}`; `subtotal_vnd` |
| `event_registration` | Tin tức – đăng ký sự kiện | `SK` | **`article_id`**, **`article_slug`**, **`attendees`** 1–20 |
| `job_application` | Tuyển dụng – gửi hồ sơ | `UV` | **`position`**, `location`, `job_id`, `message`, `cv {storage_key, filename, mime, size}` (file nằm ở object storage) |

**Chuẩn hoá nơi nhận (`recv`)** – prototype đang dùng hai bộ mã khác nhau:
| DB | `dang-ky-mau-vat.html` | `hang-thanh-ly.html` |
|---|---|---|
| `showroom_bn` | `sr` | `sr` |
| `kho_thuong_tin` | `kho` | `kho` |
| `cong_trinh` | `ct` | `giao` |

**Ràng buộc BE phải kiểm (validator không làm được):** tổng `qty` mẫu ≤ 20/phiếu (validator chỉ giới hạn 20 dòng); `recv = cong_trinh` thì `address` ≥ 6 ký tự; `date_needed` ≥ ngày mai; `qty` đặt giữ ≤ tồn hiển thị; `rate` lấy từ ERP chứ không lấy từ client.

Index: `code` (unique); `{type, status, created_at:-1}` (hộp thư); `{contact.phone, created_at:-1}` (tra lịch sử khách, phát hiện trùng); `{erp.status, erp.next_try_at}` chỉ cho `pending` (worker); `{assignee_id, status}`; `payload.article_id` (đếm người đăng ký sự kiện); TTL `retain_until`.

### 4.12 `newsletter_subscribers`
`contact` unique (email chữ thường hoặc SĐT `0xxxxxxxxx`), `contact_type`, `name`, `topics[]` ⊂ `su-kien, khuyen-mai, cam-nang, tin-ai-linh` (4 lựa chọn trong form `tin-tuc.html`), `status` (`subscribed`/`unsubscribed`), `consent`. Gửi lại form → upsert theo `contact`. Riêng liên hệ đã `unsubscribed`: không tự bật lại (ai cũng nhập được SĐT/email người khác), chỉ ghi `resubscribe_requested_at` để nhân viên xác nhận với chủ liên hệ (24/11/2026). Chưa có màn quản trị cho việc xác nhận này.

### 4.13 Hệ thống
| Collection | Điểm chính |
|---|---|
| `staff_users` | `email` unique; `roles` ⊂ `admin, editor, sales, hr`; `password_hash` null nếu dùng SSO hoặc CMS tự quản lý user; `session_ver` tăng khi đăng xuất hoặc đổi mật khẩu → mọi phiên cũ hết hiệu lực |
| `counters` | `_id = '<tiền tố>-<yyMMdd>'` (UV: `<yyyyMMdd>`); tăng bằng `findOneAndUpdate({_id}, {$inc: {seq: 1}}, {upsert: true, returnDocument: 'after'})` |
| `api_cache` | `_id` = khoá cache (vd `erp:thanh-ly`); `source` ∈ `erp, mbw`; TTL theo `expires_at`. Thời gian sống: `[thiếu: chốt cùng BE]` |
| `integration_logs` | `source`, `operation`, `request_ref`, `http_status`, `duration_ms`, `ok`, `error`; TTL 90 ngày (đề xuất, chỉnh được) |
| `audit_logs` | `actor_id`, `action`, `collection`, `doc_id`, `changes`, `at` |
| `rate_limits` | `_id` = sha256 của khoá (IP hoặc loại form + SĐT/email, có muối `IP_HASH_SALT`) – không lưu thô; `count`; `expire_at` (TTL). Ngưỡng TẠM: 10 phiếu/15 phút/IP, 3 phiếu/giờ/SĐT/loại form |

## 5. Tài liệu mẫu (`requests`, mẫu vật)

```json
{
  "code": "MV-261120-0001",
  "type": "sample_request",
  "status": "moi",
  "contact": { "name": "Nguyễn Văn A", "phone": "0943888863", "org": "Xưởng ABC", "role": "Xưởng sản xuất" },
  "payload": {
    "role": "Xưởng sản xuất",
    "recv": "cong_trinh",
    "address": "…",
    "date_needed": { "$date": "2026-11-25T00:00:00Z" },
    "items": [ { "code": "101PL", "kind": "chip", "qty": 2 }, { "code": "Catalogue Melamine", "kind": "cat", "qty": 1 } ]
  },
  "source": { "page": "dang-ky-mau-vat", "ip_hash": "…" },
  "consent": { "accepted": true, "at": { "$date": "2026-11-20T03:00:00Z" }, "text_version": "v1" },
  "erp": { "status": "pending", "attempts": 0 },
  "created_at": { "$date": "2026-11-20T03:00:00Z" },
  "updated_at": { "$date": "2026-11-20T03:00:00Z" }
}
```

## 6. Kiểm thử đã chạy (20/11/2026, MongoDB 7.0.26 cục bộ)

- Chạy `db/init-mongo.js` 2 lần liên tiếp trên DB trống: không lỗi. Kết quả 17 collection; dữ liệu gốc gồm 5 hạng, 11 trang, 5 điểm, 6 thương hiệu, 3 khuyến mại.
- 15/15 ca kiểm validator đạt:
  - Chèn được 5 loại `requests` hợp lệ.
  - Từ chối 8 trường hợp sai: `need` ngoài danh sách, SĐT 9 số, `qty` mẫu = 11, 21 dòng mẫu, payload không khớp `type`, mã phiếu sai mẫu, trùng mã phiếu, sự kiện 21 người.
  - Từ chối slug bài viết sai định dạng.
  - Tìm không dấu "trai nghiem" ra đúng bài "Cuối tuần trải nghiệm vật liệu…".

## 7. Việc còn mở

1. Tài liệu API MBW → thiết kế collection nghiệp vụ cho dữ liệu MBW (nếu cần lưu).
2. Thời hạn lưu dữ liệu cá nhân (`retain_until`), thời gian sống cache (`api_cache`).
3. Nếu chọn Payload CMS: Payload tự tạo collection (`users`, `media`…). Cần ánh xạ lại tên trường theo tài liệu này hoặc cấu hình Payload bám theo.
4. Địa chỉ Trụ sở Hà Nội, Kho Phú Thọ; thời gian hiệu lực các chương trình khuyến mại; giá các bậc ván MDF 17mm.
5. Tìm kiếm tiếng Việt nâng cao (gợi ý, sai chính tả): text index hiện tại đủ cho "tìm không dấu". Nếu cần hơn, dùng Atlas Search (chỉ có trên MongoDB Atlas).
6. **Theo góp ý MBW–AL (20/11/2026):**
   - Luồng Đại lý đặt hàng làm ở giai đoạn này. Đơn và SO nằm ở ERP, nên **chưa thêm collection**. Nếu website cần giữ giỏ hàng hoặc nháp đơn của đại lý, thiết kế sau khi có mô tả luồng (plan BE mục 9 câu 8).
   - Cache hàng thanh lý (`api_cache`, khoá `erp:thanh-ly`) phải giữ số lượng **theo lô** của kho thanh lý riêng.
   - Dòng hàng thanh lý **không** áp `promotions` hay chiết khấu `membership_tiers`.
