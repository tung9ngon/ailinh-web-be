# Plan Backend – Website Ái Linh

| | |
|---|---|
| Phiên bản | 0.6 – nháp (0.4 ngày 23/11/2026: lõi API quản trị; 0.5 ngày 24/11/2026: quản trị đợt 2 + xuất Excel; 0.6 ngày 24/11/2026: GĐ B6) |
| Ngày lập | 20/11/2026 (0.2: bổ sung góp ý MBW–AL cùng ngày; 0.3 ngày 21/11/2026: chốt kiến trúc Express + TypeScript, đại lý đặt hàng trong ERPNext) |
| Nguồn | (1) Prototype artifact "Ái Linh – Website tổng" (bản 1794827433-e31a): các khối ghi chú "NỐI DỮ LIỆU", "NGUỒN DỮ LIỆU (ERPNext)", "KẾT NỐI ERPNext" trong mã các trang. (2) Bảng hỏi đáp MBW – AL Reply về hàng thanh lý và góp ý "Luồng lên đơn" (gửi 20/11/2026) |
| Tài liệu đi kèm | `01-plan-frontend.md`, `03-thiet-ke-db-mongodb.md` |

## 0. Giả định và phạm vi

1. **Kiến trúc BE: Express + TypeScript** (chốt 21/11/2026, xem mục 7). FE và BE là 2 thư mục riêng: `frontend/`, `backend/`.
2. **CSDL website: MongoDB** (đã chốt).
3. **Ranh giới dữ liệu** (đã chốt theo phương án đề xuất, có bổ sung API MBW):
   - **ERPNext** (`erp.ailinh.com.vn`) giữ: hàng hoá, giá, tồn kho, Lead, Quotation, đơn hàng, Campaign, tài khoản đối tác.
   - **MongoDB** giữ: nội dung website (tin, sự kiện, tuyển dụng, khuyến mại, hạng thành viên, cài đặt), **bản lưu mọi form gửi lên**, cache ngắn dữ liệu đọc từ ERP/MBW, nhật ký tích hợp.
   - **API do MBW cấp:** lấy thêm dữ liệu. `[thiếu: tài liệu API MBW – danh sách endpoint, dữ liệu trả về, cách xác thực, giới hạn gọi]`. Plan chỉ chừa sẵn lớp tích hợp chung, chưa thiết kế nghiệp vụ cụ thể.
4. Website **không nhận và không lưu mật khẩu đối tác**: trình duyệt gọi thẳng ERPNext (đúng như ghi chú trong `cong-doi-tac.html`).
5. **Phạm vi giai đoạn này (góp ý "Luồng lên đơn"):**
   - **Chỉ làm luồng Đại lý đặt hàng** "như đã thảo luận". **Đại lý đặt hàng trong giao diện ERPNext** (chốt 21/11/2026); website chỉ dẫn link từ Cổng Đối tác, BE không gọi API tạo SO.
   - **Luồng khách lẻ trên website để giai đoạn sau.** Phần chuyển sang giai đoạn sau là phiếu đặt giữ hàng thanh lý không cần tài khoản (`POST /api/thanh-ly/dat-giu`, tạo Lead + Quotation).
   - **Không thay đổi gì tới quy trình Sales Order (SO)** hiện có trên ERP. Website chỉ dùng quy trình SO, không tạo luồng SO riêng.
6. Giả định cần xác nhận: **MBW là đơn vị triển khai ERP** của Ái Linh. Căn cứ là bảng hỏi đáp, trong đó MBW hỏi về SO, giữ lô, duyệt, YCXK. Nếu đúng, "API do MBW cấp" ở mục 0.3 chính là API của ERP do MBW viết thêm.

## 1. Vai trò của BE

```
Trình duyệt ──► Website (Next.js) ──► BE / BFF ──┬──► MongoDB (nội dung, form, cache, log)
     │                                           ├──► ERPNext (API key phía server)
     │                                           └──► API MBW  [thiếu tài liệu]
     └──── đăng nhập Cổng Đối tác ──────────────────► ERPNext (cookie sid)
```

- Là lớp trung gian (BFF): **giấu API key ERPNext/MBW**, chuẩn hoá dữ liệu cho FE.
- Nhận form → **lưu MongoDB trước** → trả mã phiếu ngay → đẩy sang ERPNext ở nền, có thử lại. Không mất yêu cầu khi ERP chậm hoặc lỗi.
- Cung cấp trang quản trị nội dung và hộp thư yêu cầu cho Kinh doanh / Nhân sự.

## 2. Hệ thống ngoài

| Hệ thống | Dùng gì | Trạng thái |
|---|---|---|
| ERPNext – đăng nhập | `POST /api/method/login {usr: SĐT, pwd}`; ERP đã bật "đăng nhập bằng số điện thoại" | Theo ghi chú prototype. **Cần trên ERP:** `site_config.allow_cors = ["https://ailinh.com.vn","https://www.ailinh.com.vn"]` |
| ERPNext – hàng thanh lý | Method `ailinh_thanh_ly` | Tên có trong prototype. `[thiếu: xác nhận method đã có trên ERP]` |
| ERPNext – đặt giữ | Method `ailinh_dat_giu` → Lead + Quotation nháp, gán nhóm Kinh doanh | **Giai đoạn sau** (luồng khách lẻ) |
| ERPNext – đại lý đặt hàng | Đại lý đặt trong giao diện ERPNext, SO theo quy trình chuẩn | **Giai đoạn này.** Website chỉ dẫn link (chốt 21/11/2026), BE không gọi API tạo SO. Đường dẫn: `[thiếu: FE plan mục 9 câu 4]` |
| ERPNext – mẫu vật | Tạo phiếu mẫu vật | Prototype dẫn "tài liệu bàn giao mục 14". `[thiếu: tài liệu bàn giao]` |
| ERPNext – sự kiện | Lead gắn Campaign của sự kiện | Theo ghi chú `tin-tuc.html` |
| CMS tin tức | Prototype ghi "headless CMS, tài liệu bàn giao mục 12" | Thay bằng MongoDB + trang quản trị (mục 5) |
| MBW | `[thiếu: tài liệu API]` | Chờ MBW cấp |

## 2a. Quy tắc nghiệp vụ hàng thanh lý (AL trả lời MBW)

Ghi lại đúng nội dung AL trả lời; cột phải là việc BE/website phải làm theo.

| # | Chủ đề | AL trả lời | Hệ quả cho BE / website |
|---|---|---|---|
| 1 | Báo giá rồi mới lên SO, hay lên SO luôn? | **Chưa trả lời câu hỏi** ("Chị chưa hiểu chính xác câu hỏi này?"). Chỉ nêu: hàng thanh lý theo dõi bằng **1 kho riêng**, có **số lượng theo từng lô** và **giá bán thanh lý** (file cập nhật) | Còn mở, xem mục 9 câu 7. Nguồn dữ liệu `/api/thanh-ly` đổi theo (mục 3.3) |
| 2 | Giữ lô, giữ tồn, duyệt; thanh toán, đặt cọc, công nợ | Áp dụng **y hệt quy chuẩn**; giữ hàng theo lô như bình thường. **Có giá thanh lý → không qua duyệt.** **Chưa có giá** (mới điều chuyển vào) → **qua luồng duyệt** | Website không tự giữ hàng, không làm luồng duyệt riêng. Tồn hiển thị phải trừ phần đã giữ theo lô. Hàng chưa có giá thanh lý: cách hiển thị `[cần quyết – mục 9 câu 9]` |
| 3 | Có cộng vào tích luỹ không? | **Có**, cộng như khách hàng bình thường | Doanh số xét hạng VIP Benefit (nếu sau này hiện trong Cổng Đối tác) **gồm cả** hàng thanh lý |
| 4 | Có tính hoa hồng NVKD không? | **Có** tính vào doanh số KPI và hoa hồng theo chính sách; **tính cho NVKD lên SO đó** | Đơn từ website phải có NVKD lên SO. Ai được gán và gán thế nào: `[thiếu – mục 9 câu 8]` |
| 5 | Có áp CTKM, coupon, quỹ thưởng tích luỹ? | **Không** áp CTKM, quỹ trừ thưởng, coupon. **Không trừ thêm bất kỳ khoản nào** vào SO thanh lý | BE **không** áp `promotions`, chiết khấu hạng thành viên hay bất kỳ khoản giảm nào lên dòng hàng thanh lý; giá = giá thanh lý |
| 6 | (AL bổ sung) | Sale **tách YCXK riêng** cho hàng ở kho thanh lý, để không ảnh hưởng logic phiếu chuẩn | Nếu đơn đại lý có cả hàng thường và hàng thanh lý: tách thế nào `[thiếu – mục 9 câu 10]` |

## 3. Danh sách API

Quy ước chung: JSON; lỗi trả `{error: {code, message, fields?}}`; số điện thoại chuẩn hoá về `0xxxxxxxxx` trước khi lưu; mọi POST công khai đều qua giới hạn tần suất (mục 6).

### 3.1 API đọc (công khai)

| Method | Path | Trả về | Nguồn | Ghi chú |
|---|---|---|---|---|
| GET | `/api/thanh-ly` | `{items:[…], meta:{synced}}` | ERPNext → cache Mongo | Hợp đồng từng dòng giữ đúng tên trường ERPNext, xem 3.3 |
| GET | `/api/tin-tuc` | `{items:[…]}` | `articles` | Lọc `cat`, `q` (không dấu), phân trang |
| GET | `/api/tin-tuc/:slug` | 1 bài | `articles` | |
| GET | `/api/viec-lam` | Vị trí đang mở | `jobs` | |
| GET | `/api/hang-thanh-vien` | 5 hạng | `membership_tiers` | |
| GET | `/api/khuyen-mai` | Chương trình | `promotions` | |
| GET | `/api/site` | Cài đặt, điểm đến, trang, thương hiệu | `site_settings`, `locations`, `pages`, `brands` | |
| GET | `/api/nguoi?kind=story\|leader` | "Người Ái Linh" / lãnh đạo | `people` | Thêm 22/11/2026 cho trang Tuyển dụng |

Nếu kiến trúc chốt là Next.js đọc DB trực tiếp ở server component thì các API đọc nội dung (trừ `/api/thanh-ly`) có thể bỏ. Quyết ở mục 7.

### 3.2 API ghi (form công khai)

Mỗi form tạo **một bản ghi** trong collection `requests` (thiết kế ở tài liệu DB).

| Method | Path | Đầu vào | Kiểm tra | Đẩy sang ERPNext | Mã phiếu |
|---|---|---|---|---|---|
| POST | `/api/lien-he/goi-lai` | `{name, tel, need}` | `name` ≥ 2 ký tự; `tel` 10 số; `need` thuộc danh sách | Lead `[thiếu: xác nhận]` | `GL-…` |
| POST | `/api/mau-vat/dang-ky` | `{tel, name, org, role, recv, addr, date, note, items:[{code, kind, qty}]}` | `tel` `^0\d{9}$`; `name` ≥ 2; `recv=ct` thì `addr` ≥ 6 ký tự; `date` ≥ ngày mai; tổng `qty` ≤ 20/phiếu; `qty` 1–10/dòng; `kind` ∈ `chip, tam, cat` | Phiếu mẫu vật (mục 14 tài liệu bàn giao) | `MV-…` (prototype mẫu: `MV-DDMM-xxxx`) |
| POST | `/api/thanh-ly/dat-giu` **(giai đoạn sau – luồng khách lẻ)** | `{ten, dien_thoai, nhan_hang, ghi_chu, dong:[{item_code, qty}]}` | `ten` ≥ 2; SĐT `^(0\|\+84)\d{9,10}$`; `qty` ≤ tồn hiển thị; **giá lấy lại từ ERP, không tin giá client gửi**; không áp khuyến mại (mục 2a) | Lead + Quotation nháp (`ailinh_dat_giu`), theo prototype. Phải đối chiếu lại với mục 2a khi làm | `TL-…` |
| POST | `/api/tin-tuc/dang-ky` | `{slug, name, tel, n}` | Bài tồn tại và là sự kiện chưa kết thúc; `n` 1–20 | Lead gắn Campaign | `SK-…` |
| POST | `/api/tin-tuc/ban-tin` | `{name, contact, topics}` | `contact` là email hoặc SĐT; `topics` ⊂ `su-kien, khuyen-mai, cam-nang, tin-ai-linh` | Không (lưu `newsletter_subscribers`) | – |
| POST | `/api/tuyen-dung/ung-tuyen` | multipart `{name, tel, pos, loc, msg, cv?}` | `name`, `tel` bắt buộc; CV: định dạng `[thiếu: pdf/doc/docx/ảnh?]`, dung lượng `[thiếu]` | `[thiếu: có đẩy sang HRM/ERP không?]` | `UV-…` |

**Đặt giữ hàng thanh lý (giai đoạn sau) – kiểm tra tồn đồng bộ:** trước khi nhận phiếu, BE đọc lại tồn từ ERP (hoặc cache còn hạn). Nếu ERP không phản hồi thì vẫn nhận phiếu, gắn cờ `stock_unverified` để Kinh doanh kiểm khi gọi xác nhận (prototype: "Nhân viên kinh doanh kiểm tra lại tồn, chốt tổng tiền").

### 3.3 Hợp đồng dữ liệu `/api/thanh-ly` (lấy từ `hang-thanh-ly.html`)

| Trường | Nguồn ERPNext |
|---|---|
| `item_code`, `item_name` | Item |
| `web_title` | Item, trường tuỳ biến (tên thân thiện cho web) |
| `item_group`, `brand`, `stock_uom` | Item |
| `image` | `Item.image` hoặc `website_image` |
| `price_list_rate` | Item Price, bảng giá "Giá thanh lý" |
| `standard_rate` | Item Price, bảng giá bán lẻ (giá gốc để tính % giảm) |
| `actual_qty`, `reserved_qty` | Bin (cộng các kho bật bán thanh lý); **tồn hiển thị = actual − reserved** |
| `warehouse` | `Bin.warehouse` |
| `batch_no`, `batch_qty` | **Bổ sung theo mục 2a:** số lượng theo từng lô trong kho thanh lý. Doctype/báo cáo lấy số theo lô: `[thiếu: MBW xác nhận]` |
| `ailinh_tinh_trang` | Tuỳ biến: `ton`, `cuoi_lo`, `trung_bay`, `loi_nhe` |
| `ailinh_kich_thuoc`, `ailinh_be_mat`, `ailinh_ghi_chu` | Tuỳ biến |
| `sw` | Gợi ý mẫu màu khi chưa có ảnh |
| `modified` | `Item.modified` |

Điều kiện lọc theo prototype: `ailinh_thanh_ly = 1`, không `disabled`, tồn > 0.

**Điều chỉnh theo mục 2a.** Hàng thanh lý được theo dõi bằng **1 kho riêng**. Đề xuất lọc theo **kho thanh lý** thay cho cờ `ailinh_thanh_ly` trên Item, vì cùng một mã hàng có thể vừa nằm ở kho thường vừa nằm ở kho thanh lý. Các điểm cần MBW xác nhận:
- Tên kho thanh lý trong ERP.
- Giá thanh lý gán **theo mã hàng** (Item Price, bảng giá "Giá thanh lý") hay **theo lô**.
- Tồn hiển thị đã trừ phần giữ theo lô (quy chuẩn ở mục 2a dòng 2) bằng cách nào.

### 3.4 API quản trị (cần đăng nhập nhân viên)

CRUD cho: bài viết/sự kiện, vị trí tuyển dụng, người (lãnh đạo, "Người Ái Linh"), banner, thương hiệu, điểm đến, hạng thành viên, khuyến mại, cài đặt site, trang (SEO, trạng thái).
Hộp thư `requests`: xem, lọc theo loại/trạng thái, nhận việc, ghi chú, đổi trạng thái, đẩy lại sang ERP, xuất Excel.

| Vai trò | Quyền |
|---|---|
| `admin` | Toàn bộ, quản lý tài khoản |
| `editor` | Nội dung: bài viết, banner, trang, khuyến mại, hạng |
| `sales` | `requests` loại gọi lại, mẫu vật, đặt giữ, sự kiện |
| `hr` | `requests` loại ứng tuyển; `jobs`, `people` |

**Đã làm đợt 23/11/2026 (phần lõi, theo lựa chọn của anh/chị):** đăng nhập nhân viên, 4 vai trò, nhật ký `audit_logs`; hộp thư `requests` (xem, lọc, tìm theo mã/SĐT/tên, nhận việc, ghi chú, đổi trạng thái, đẩy lại ERP phiếu thất bại, tải CV); bài viết/sự kiện và vị trí tuyển dụng (tạo, sửa, đăng, lưu xong báo FE làm mới trang ngay); tải ảnh; quản lý tài khoản. Đường dẫn `/api/quan-tri/*`, giao diện `/quan-tri` trong frontend.
**Đợt 2 (24/11/2026):** người (`hr`), banner trang chủ, trang – SEO và trạng thái, hạng thành viên, khuyến mại (`editor`), thương hiệu, điểm đến, cài đặt site (`admin`), xuất Excel hộp thư theo bộ lọc. Các trang công khai liên quan chuyển sang đọc DB; lưu xong FE làm mới đúng trang (cài đặt site, trang: làm mới toàn site).
Kiểm tra số liệu chính sách khi lưu: ngưỡng hạng thành viên phải tăng dần theo hạng; bậc chiết khấu khuyến mại phải tăng dần, tỉ lệ 0–100%; nhật ký ghi giá trị trước/sau khi sửa hạng thành viên. Khuyến mại chỉ sửa 3 chương trình có sẵn (gắn với máy tính trên trang), không tạo mới.

| Hạng mục | Cách làm | Giá trị TẠM, chờ chốt |
|---|---|---|
| Đăng nhập | Email + mật khẩu băm scrypt; phiên cookie httpOnly, SameSite=Strict, ký HMAC (`SESSION_SECRET`) | Phiên 12 giờ; mật khẩu ≥ 10 ký tự |
| Chặn dò mật khẩu | Khoá tạm theo email và theo IP | 5 lần/email, 20 lần/IP trong 15 phút |
| Tài khoản admin đầu tiên | Lệnh `npm run staff:create` trên máy chủ, mật khẩu nhập ẩn | |
| Ảnh tải lên | jpg/png/webp kiểm theo byte đầu file; lưu đĩa BE, phục vụ `/uploads/…` | ≤ 5 MB; nơi lưu chờ chốt S3/R2 |
| Không xoá | Bài viết chuyển `archived`, vị trí chuyển `closed`, người/thương hiệu/banner tắt `active`; luôn còn ≥ 1 admin đang hoạt động | |
| Xuất Excel | `.xlsx` đúng phiếu người xuất được xem, ghi `audit_logs` | Tối đa 5.000 dòng/lần |

## 4. Luồng xử lý form (outbox)

```
1. Nhận request ──► validate ──► chuẩn hoá SĐT
2. Ghi `requests` {status: "moi", erp.status: "pending"} + sinh mã phiếu (collection `counters`)
3. Trả 201 {id: mã phiếu}                         ◄── người dùng thấy xác nhận ngay
4. Worker nền đọc erp.status = "pending" ──► gọi ERPNext
      thành công ──► erp.status = "synced", erp.name = mã chứng từ ERP
      lỗi        ──► erp.attempts++, erp.last_error; thử lại với độ trễ tăng dần
      quá số lần ──► erp.status = "failed" + báo cho Kinh doanh  [thiếu: kênh báo – Lark/email?]
5. Mọi lần gọi ERP/MBW ghi `integration_logs`
```

Số lần thử lại và độ trễ: **TẠM** 1 lần đầu + 5 lần thử lại sau 1, 5, 15, 60, 240 phút (biến `OUTBOX_RETRY_DELAYS_MIN`, chốt tạm 21/11/2026, chờ chốt chính thức).

Hợp đồng gọi ERP (tên method, dữ liệu gửi/nhận, chống trùng `web_code`): **đề xuất** trong `04-yeu-cau-api-erp.md`, chờ bên ERP xác nhận. Đợt B3 chạy với ERP giả lập theo đúng hợp đồng này.

## 5. Quản trị nội dung

Prototype dự kiến dùng headless CMS cho tin tức (mục 12 tài liệu bàn giao) và ghi "CMS thay sau" cho khuyến mại. Với MongoDB đã chốt, có hai hướng; quyết cùng kiến trúc ở mục 7:

| Hướng | Mô tả |
|---|---|
| A. CMS chạy trên MongoDB (ví dụ Payload CMS) | Có sẵn trang quản trị, phân quyền, upload ảnh, phiên bản nháp. Collection do CMS tạo, phải bám thiết kế DB |
| B. Tự viết trang quản trị | Kiểm soát hoàn toàn; tốn công làm form, upload, phân quyền |

## 6. Bảo mật và dữ liệu cá nhân

- API key ERPNext/MBW chỉ ở biến môi trường phía server.
- Giới hạn tần suất cho POST công khai theo IP và theo SĐT. **Đã làm 24/11/2026, ngưỡng TẠM** (env `RATE_*`): 10 phiếu/15 phút/IP chung 5 form; 3 phiếu/giờ/SĐT cho từng loại form (bản tin: SĐT hoặc email). Quá ngưỡng → 429 kèm `Retry-After`. Đếm trong `rate_limits`. Chống bot bằng honeypot/captcha: chưa làm (`[cần quyết]`).
- CV lưu ở object storage riêng tư (S3/R2/…), MongoDB chỉ giữ metadata; tải về qua link ký có thời hạn; quét định dạng thật của file.
- Không ghi IP thô; lưu `ip_hash`.
- Lưu `consent` (đồng ý xử lý dữ liệu) kèm phiên bản câu chữ khi người dùng gửi form. Thời hạn lưu dữ liệu cá nhân trong `requests`: `[thiếu: chính sách lưu trữ]`. Cơ sở pháp lý tham chiếu: Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân – **cần pháp chế xác nhận văn bản đang có hiệu lực và điều khoản áp dụng**, tôi chưa kiểm chứng.
- Nhật ký thao tác quản trị: `audit_logs`.
- Sao lưu MongoDB hằng ngày, giữ **TẠM 14 ngày** (env `BACKUP_KEEP_DAYS`, chốt tạm 24/11/2026). `npm run backup`: `mongodump` nén + nén thư mục CV và ảnh tải lên (đang lưu đĩa BE); đặt cron trên máy chủ. `npm run restore -- <file> <DB mới>`: khôi phục ra DB mới, từ chối ghi đè DB đang chạy. Đã thử: khôi phục khớp số bản ghi 17/17 collection.
- **Đã làm thêm ở B6 (24/11/2026):**
  - Header bảo mật trên FE: CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy; tắt `X-Powered-By` ở cả Next và Express.
  - BE chạy thật (`NODE_ENV=production`) dừng ngay khi thiếu `SESSION_SECRET`, `IP_HASH_SALT` hoặc `REVALIDATE_SECRET`. BE mặc định chỉ nghe ở `127.0.0.1` (env `HOST`).
  - Đăng nhập quản trị: khoá theo cặp email + IP (người ngoài không giữ khoá được tài khoản nhân viên); email không tồn tại vẫn băm mật khẩu giả (không lộ email qua thời gian phản hồi); đăng xuất hoặc đổi mật khẩu huỷ mọi phiên cũ của tài khoản đó (`session_ver`).
  - Bản tin: người đã huỷ gửi lại form không tự bật lại, chỉ ghi `resubscribe_requested_at`.
  - Giám sát: `GET /health` (chỉ gọi được trên máy chủ BE) trả tình trạng DB và outbox `{failed, pending, oldest_pending_min}` để công cụ giám sát cảnh báo. Công cụ giám sát và kênh báo: `[thiếu]`.
- **Bắt buộc khi triển khai:** đặt reverse proxy (nginx/CDN) trước Next, ghi đè `X-Forwarded-For` bằng IP thật của khách. Next 16 chuyển tiếp nguyên header khách gửi, BE tin 1 lớp proxy (`trust proxy 1`); thiếu proxy thì giới hạn tần suất và khoá đăng nhập theo IP bị vượt bằng IP giả.

## 7. Quyết định kiến trúc

**Đã chốt 21/11/2026: Next.js FE + Express BE riêng, TypeScript, chỉ dùng MongoDB.** Bảng dưới giữ lại để lưu vết các phương án đã cân nhắc.

| Phương án | Ưu | Nhược |
|---|---|---|
| Next.js Route Handlers + Payload CMS (một repo) | Ít hạ tầng nhất; FE và BE chung kiểu dữ liệu; prototype đã viết theo hướng Next.js | Worker nền phải chạy riêng (cron/queue); BE gắn với FE |
| Next.js FE + NestJS BE riêng | Tách bạch, cấu trúc module rõ, dễ cho đội BE lớn | Hai dự án, hai lần triển khai; phải tự làm admin hoặc thêm CMS |
| Next.js FE + Express BE riêng | Nhẹ, nhanh dựng | Tự lo cấu trúc, validate, admin |

Câu hỏi cần trả lời để chốt: đội BE quen gì; triển khai ở đâu (Vercel / VPS / máy chủ nội bộ cạnh ERP); có cần trang quản trị ngay ở GĐ đầu không.

## 8. Giai đoạn và tiêu chí nghiệm thu

| GĐ | Nội dung | Kiểm bằng cách nào |
|---|---|---|
| B0 | Chốt kiến trúc (mục 7); xin tài liệu API MBW; xác nhận các method ERP | Có biên bản chốt; gọi thử được `ailinh_thanh_ly` trên ERP test |
| B1 | Khởi tạo MongoDB theo `db/init-mongo.js` (collection, validator, index, dữ liệu gốc) | Chạy script trên DB trống không lỗi; chèn bản ghi sai schema bị từ chối |
| B2 | API đọc nội dung + trang quản trị | Biên tập đăng bài → trang Tin tức hiện bài sau revalidate |
| B3 | 6 API form + outbox + worker | Tắt ERP giả lập: form vẫn trả mã phiếu, `erp.status = pending`; bật lại: chuyển `synced` |
| B4 | `/api/thanh-ly` (chỉ đọc) + cache: lấy từ kho thanh lý, theo lô | Danh sách chỉ gồm hàng trong kho thanh lý; số lượng khớp ERP theo từng lô; không hiện bất kỳ giá khuyến mại/chiết khấu nào |
| B5 | **Luồng Đại lý đặt hàng** + tích hợp MBW | `[thiếu: mô tả luồng đã thảo luận và tài liệu API MBW]`. Tiêu chí tối thiểu từ mục 2a: SO đi đúng quy trình chuẩn; NVKD lên SO được ghi nhận; dòng hàng thanh lý không bị áp CTKM/coupon/quỹ thưởng |
| GĐ sau | Luồng khách lẻ: phiếu đặt giữ hàng thanh lý | Như bản 0.1: đặt quá tồn bị từ chối; giá client gửi sai bị bỏ qua |
| B6 | Bảo mật, giới hạn tần suất, sao lưu, giám sát | Gửi quá ngưỡng bị 429; khôi phục được bản sao lưu ra DB mới |

Ước lượng công chưa đưa vào vì `[thiếu: quy mô đội BE, kiến trúc]`.

## 9. Điểm cần anh/chị quyết hoặc cung cấp

1. Tài liệu API MBW, và MBW cung cấp **dữ liệu gì** cho website (hàng hoá, đơn, công nợ, hạng khách hàng…?). Danh sách website cần: `04-yeu-cau-api-erp.md` (21/11/2026).
2. Tài liệu bàn giao mục 12 (CMS) và mục 14 (phiếu mẫu vật trong ERPNext).
3. Form gọi lại và ứng tuyển có đẩy sang ERPNext (Lead / Job Applicant) không?
4. Kênh báo cho Kinh doanh khi có yêu cầu mới hoặc đẩy ERP thất bại (Lark, email, Zalo?).
5. Chính sách lưu dữ liệu cá nhân và thời hạn xoá.
6. Hạng thành viên "chính thức" của từng đối tác: lấy từ ERP/MBW để hiện trong Cổng Đối tác, hay chỉ có công cụ ước tính như hiện tại?

**Bổ sung sau góp ý MBW–AL (20/11/2026):**

7. **Câu MBW hỏi chưa được trả lời:** hàng thanh lý đi qua **báo giá (Quotation) rồi mới lên SO**, hay **lên SO luôn**? AL mới trả lời về kho/lô/giá, chưa trả lời câu này. Câu trả lời quyết định website tạo chứng từ gì.
8. **Luồng Đại lý đặt hàng "như đã thảo luận":** cần biên bản hoặc mô tả để đưa vào plan. Cụ thể:
   - ~~Đại lý đặt trên website hay trong giao diện ERP?~~ **Đã trả lời 21/11/2026: trong giao diện ERPNext**, website chỉ dẫn link.
   - **NVKD nào lên SO** cho đơn của đại lý: NVKD phụ trách đại lý trên ERP, hay NVKD nhận đơn sau?
9. **Hàng thanh lý chưa có giá** (mới điều chuyển vào kho, đang chờ duyệt): website **ẩn**, hay hiện **"Liên hệ"**?
10. **Đơn có cả hàng thường và hàng thanh lý:** tách **2 SO**, hay **1 SO + 2 YCXK**? AL nêu "tách YCXK riêng", và câu "không trừ thêm khoản nào vào SO thanh lý" gợi ý có SO thanh lý riêng.
11. Xác nhận MBW là đơn vị triển khai ERP (mục 0.6).
