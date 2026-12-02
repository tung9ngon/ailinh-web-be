# Yêu cầu API ERPNext cho website Ái Linh

| | |
|---|---|
| Phiên bản | 0.3 – gọi lại, sự kiện, ứng tuyển chuyển sang API chuẩn (website đã sửa 26/11/2026); chờ MBW phản hồi |
| Ngày lập | 21/11/2026 · cập nhật 26/11/2026 |
| Gửi | MBW – đơn vị triển khai ERP của Ái Linh (hệ thống là **MBW Next**, bản ERPNext của MBW – xác nhận khi khảo sát 25/11/2026) |
| Hệ thống | MBW Next ↔ website Ái Linh (BE Express, MongoDB). Ba site: **chính thức** `erp.ailinh.com.vn` · **test** `ailinh.mbwnext.com` · **dev** `dev.mbwnext.com:8016` |
| Tài liệu liên quan | `02-plan-backend.md` (mục 2, 2a, 3, 4), `03-thiet-ke-db-mongodb.md` |

## 0. Mục đích

Website nhận form của khách (gọi lại, mẫu vật, đăng ký sự kiện, ứng tuyển), lưu ngay vào CSDL website rồi **đẩy sang ERPNext bằng tiến trình nền** (thử lại khi ERP lỗi). Website cũng đọc hàng thanh lý từ ERP. Tài liệu này liệt kê **những gì website cần ERP cung cấp**. Tên method và cấu trúc dữ liệu dưới đây là **đề xuất của phía website**; bên ERP có thể đổi, chỉ cần báo lại để hai bên thống nhất.

Phạm vi giai đoạn này (góp ý 20–21/11/2026):
- Đại lý **đặt hàng trong giao diện ERPNext**; website chỉ dẫn link, **không** gọi API tạo Sales Order.
- Phiếu đặt giữ hàng thanh lý cho khách lẻ (`ailinh_dat_giu`) để **giai đoạn sau**, không cần làm ở đợt này.

### Hiện trạng ERP (khảo sát 25–26/11/2026)

Phía website đã đọc cấu hình trên cả ba site. Chỉ đọc, không tạo hay sửa bản ghi nào. Chỗ nào không ghi tên site nghĩa là đã kiểm trên cả site test và site chính thức. Riêng danh sách Lead Source và Job Applicant Source mới kiểm trên site test.

- **Chưa có API nào phục vụ website.** Không có Server Script hay Webhook nào. App `mbwnext_ailinh` chỉ có hàm cho nghiệp vụ nội bộ (giữ lô, xét hạng khách, khách hàng 360…). App `mbwnext_ailinh_integration` mới có trên site dev, chưa có DocType nào, và **chưa cài** trên site test lẫn site chính thức.
- **Một phần việc làm được bằng API chuẩn của Frappe** (`/api/resource/<DocType>`), không cần MBW viết method riêng. Mức độ cho từng hạng mục:

| Hạng mục | Mục | Lấy được bằng API có sẵn? | Còn cần MBW |
|---|---|---|---|
| Gọi lại | 3.1 | **Được** – Lead chuẩn | Trường `web_code`; chỗ ghi `need` |
| Đăng ký sự kiện | 3.3 | **Được** – Lead + Campaign chuẩn | Trường `web_code`; tạo Campaign |
| Ứng tuyển | 3.4 | **Được, có điều kiện** – Job Applicant (HRMS đã cài) | `email_id` đang bắt buộc mà form không thu email; trường `web_code` |
| Mẫu vật | 3.2 | **Không** – chưa có DocType phiếu mẫu vật | DocType + method ghi |
| Hàng thanh lý | 4.1 | **Một phần** – có kho, tồn, lô, giá, vài trường | Bảng giá thanh lý, trường tuỳ biến, nên có 1 method đọc gộp |
| Đăng nhập bằng số điện thoại | 5.1 | **Có sẵn** – đã bật trên cả 3 site | – |
| CORS | 1.6 | **Chưa** – site chỉ cho phép chính tên miền của nó | Sửa `site_config` |
| Hạng thành viên | 5.4 | **Dữ liệu có sẵn** – `Customer.custom_customer_category` | Xác nhận đối tác có quyền đọc |

**Chốt 26/11/2026:** gọi lại, đăng ký sự kiện và ứng tuyển đi qua **API chuẩn**, website đã sửa code theo hướng này. Chỉ mẫu vật (3.2) và hàng thanh lý (4.1) còn dùng method riêng.

**Chống trùng khi dùng API chuẩn:** API chuẩn không tự chống trùng, nên website làm như sau:
1. Tìm bản ghi theo mã phiếu trước: `GET /api/resource/Lead?filters=[["custom_web_code","=","…"]]`.
2. Có rồi thì trả lại bản ghi đó, chưa có thì mới tạo.

**Cần MBW:** thêm Custom Field nhãn `web_code`, kiểu Data, đặt *Unique*, trên **Lead** và **Job Applicant**, ở cả site test và site chính thức. Làm bằng Customize Form, không cần viết code. Frappe v15 sẽ tự đặt tên trường là **`custom_web_code`**, và code website đang dùng đúng tên này. Nếu MBW đặt tên khác thì phải báo lại để website sửa.

## 1. Thông tin chung cần cung cấp

| # | Nội dung | Ghi chú |
|---|---|---|
| 1.1 | **Site thử nghiệm (staging)** và site chính thức | **Đã có:** test `ailinh.mbwnext.com`, chính thức `erp.ailinh.com.vn` (Ái Linh xác nhận 26/11/2026). Website test trên site test trước. Các mục cấu hình dưới đây (CORS, trường tuỳ biến, method) cần làm trên **cả hai site** |
| 1.2 | **Tài khoản tích hợp** riêng cho website + **API Key / API Secret** | Xác thực chuẩn Frappe: `Authorization: token <api_key>:<api_secret>`. Chỉ cấp quyền tối thiểu: tạo/đọc **Lead**, **Job Applicant**; tạo **File** (tải CV bằng `upload_file`); đọc **Campaign** (cho mục 3.1, 3.3, 3.4); và quyền gọi các method ở mục 3.2, 4.1. Cần tài khoản trên cả site test và site chính thức |
| 1.3 | Phiên bản ERPNext/Frappe; tên app tuỳ biến chứa các method | **Đã biết:** site test và site chính thức chạy Frappe 15.123.1, ERPNext 15.112.0, HRMS 15.61.0; app riêng là `mbwnext_ailinh`. Cần MBW cho biết method cho website sẽ đặt trong app nào (`mbwnext_ailinh_integration` mới có trên dev) và đường dẫn đầy đủ của method |
| 1.4 | Giới hạn tần suất gọi (nếu có); có cần đăng ký IP máy chủ website không | IP máy chủ website: `[thiếu: chưa chốt hạ tầng]` |
| 1.5 | Đầu mối kỹ thuật phía ERP | |
| 1.6 | **Bật CORS** cho Cổng Đối tác: `site_config.allow_cors = ["https://ailinh.com.vn","https://www.ailinh.com.vn"]` | Đối tác đăng nhập thẳng ERP từ trình duyệt (mục 5). **Hiện trạng 25/11/2026:** chưa bật, cả hai site chỉ trả `Access-Control-Allow-Origin` là chính tên miền của site. Site test cần cho phép tên miền staging của website: `[thiếu: chưa chốt tên miền staging]` |

## 2. Quy ước chung cho các method ghi (đề xuất)

Từ 26/11/2026, quy ước ở mục này chỉ áp dụng cho method riêng `ailinh_mau_vat` (3.2). Các mục 3.1, 3.3, 3.4 đi qua API chuẩn và chống trùng theo cách ghi ở mục 0. Thời gian chờ và cách thử lại vẫn như dưới đây.

- Gọi `POST https://<site>/api/method/<tên method>`, thân JSON, header xác thực ở mục 1.2.
- **Chống trùng:** mỗi phiếu có mã `web_code` duy nhất (vd `GL-261121-0001`). Website **có thể gửi lại cùng một phiếu** khi mạng lỗi hoặc ERP phản hồi chậm. ERP cần: nếu `web_code` đã có thì **trả lại chứng từ đã tạo, không tạo mới**. Đề xuất lưu `web_code` vào một trường tuỳ biến, đặt duy nhất.
- **Thành công:** HTTP 200, thân `{"message": {"doctype": "<doctype đã tạo>", "name": "<mã chứng từ>"}}`. Website lưu hai giá trị này để tra ngược.
- **Lỗi:** HTTP ≠ 2xx. Xin dùng 4xx khi dữ liệu sai (ghi rõ lý do), 5xx khi lỗi hệ thống.
- **Thời gian chờ:** website ngắt sau 15 giây và coi là lỗi.
- **Thử lại phía website (TẠM, chờ chốt):** 1 lần đầu + 5 lần thử lại sau 1, 5, 15, 60, 240 phút. Hết lượt thì đánh dấu thất bại để Kinh doanh xử lý tay.

Trường chung có trong **mọi** method ghi:

| Trường | Kiểu | Ví dụ | Ghi chú |
|---|---|---|---|
| `web_code` | chuỗi | `GL-261121-0001` | Khoá chống trùng. Tiền tố: GL gọi lại, MV mẫu vật, SK sự kiện, UV ứng tuyển |
| `web_type` | chuỗi | `callback` | `callback`, `sample_request`, `event_registration`, `job_application` |
| `created_at` | ISO 8601 (UTC) | `2026-11-21T08:15:00.000Z` | Thời điểm khách gửi |
| `contact.name` | chuỗi | `Nguyễn Văn A` | |
| `contact.phone` | chuỗi | `0943888863` | Đã chuẩn hoá: 10 số, bắt đầu bằng 0 |
| `contact.email` | chuỗi / null | | Các form hiện tại chưa thu email |
| `contact.org` | chuỗi / null | `Công ty A` | Chỉ form mẫu vật |
| `contact.role` | chuỗi / null | `Đại lý` | Chỉ form mẫu vật |

## 3. Các method ghi

### 3.1 `ailinh_goi_lai` – khách để lại số, nhờ gọi lại

| Trường riêng | Kiểu | Giá trị |
|---|---|---|
| `need` | chuỗi | Một trong: `Tư vấn vật liệu`, `Báo giá`, `Hẹn xem showroom`, `Hợp tác đại lý`, `Báo tin khai trương Hưng Yên` |

**Cần ERP trả lời:** tạo chứng từ gì (đề xuất: **Lead**), `need` ghi vào trường nào, gán cho nhóm/người Kinh doanh nào.

**Hiện trạng ERP → dùng API chuẩn, không cần method riêng (website đã làm 26/11/2026).** DocType **Lead** chuẩn đã có, nhưng chưa được dùng: 0 bản ghi trên cả ba site. Trường bắt buộc duy nhất là `status`, mặc định `Lead`.

Website gọi `POST /api/resource/Lead` và gửi:

| Trường Lead | Lấy từ |
|---|---|
| `first_name` | `contact.name` |
| `mobile_no` | `contact.phone` |
| `email_id`, `company_name` | `contact.email`, `contact.org`; chỉ gửi khi có |
| `notes[0].note` (bảng CRM Note) | `Website – khách nhờ gọi lại. Nhu cầu: <need>` + mã phiếu + giờ gửi (giờ Việt Nam) |
| `custom_web_code` | mã phiếu, vd `GL-261121-0001` |

- Trên ERP còn thiếu:
  - Trường `custom_web_code` (mục 0).
  - Lead Source cho website. Danh sách hiện có 10 nguồn chuẩn (Walk In, Campaign, Advertisement…), chưa có nguồn nào cho website. **Website chưa gửi `source`**: nếu gửi một nguồn chưa có, ERP sẽ từ chối. Khi MBW tạo nguồn (đề xuất tên `Website`) thì website bổ sung.
  - Chỗ ghi `need`: hiện **ghi vào bảng ghi chú `notes`**, vì trường chuẩn `request_type` chỉ có 4 giá trị cố định (Product Enquiry, Request for Information, Suggestions, Other), không khớp 5 giá trị của form. Nếu Kinh doanh cần lọc theo nhu cầu, MBW thêm 1 Custom Field kiểu Select và báo tên trường để website gửi vào đó.
- Việc gán cho Kinh doanh có thể cấu hình bằng **Assignment Rule** chuẩn, không cần code.
- Trên Customer đang có trường `custom_ma_crm`. **Cần MBW cho biết** Ái Linh có dùng một hệ CRM khác không. Nếu có, lead có thể phải đẩy sang hệ đó thay vì vào ERP.

### 3.2 `ailinh_mau_vat` – đăng ký mẫu vật

| Trường riêng | Kiểu | Giá trị |
|---|---|---|
| `recv` | chuỗi | `showroom_bn` (Showroom Bắc Ninh), `kho_thuong_tin` (Tổng kho Thường Tín), `cong_trinh` (gửi đến công trình) |
| `address` | chuỗi / null | Địa chỉ công trình, chỉ khi `recv = cong_trinh` |
| `date_needed` | `yyyy-mm-dd` / null | Ngày cần nhận, từ ngày mai trở đi |
| `note` | chuỗi / null | |
| `items[]` | mảng 1–20 dòng | `{code, kind, qty}` – `code` mã mẫu khách nhập (≤ 30 ký tự), `kind` ∈ `chip` (mẫu nhỏ), `tam` (mẫu tấm), `cat` (catalogue), `qty` 1–10; tổng `qty` ≤ 20/phiếu |

**Cần ERP trả lời:** doctype "phiếu mẫu vật" (prototype dẫn *tài liệu bàn giao mục 14* – website chưa có tài liệu này); `code` có phải mã Item không, khách nhập sai mã thì ERP xử lý thế nào; `recv` ứng với kho nào trong ERP.

**Hiện trạng ERP → chưa có, MBW phải làm.** Không site nào có DocType phiếu mẫu vật. `Quality Certificate Request` trong app `mbwnext_ailinh` là việc khác.
- **Opportunity** chuẩn có bảng mặt hàng, nhưng không thay được phiếu mẫu vật. Lý do:
  - Dòng hàng bắt buộc là mã Item có trong ERP, trong khi khách gõ mã tự do.
  - Phải tạo Lead trước để gắn vào Opportunity.
- **Đề xuất:** MBW tạo DocType phiếu mẫu vật và method `ailinh_mau_vat`.
- Kho cho `recv`: trên site dev, tìm theo tên không ra kho nào có chữ "Showroom" hay "Thường Tín". Chỉ có kho "Kho Ái Linh Bắc Ninh (test) - ALBN". MBW cho biết kho tương ứng.

### 3.3 `ailinh_dang_ky_su_kien` – đăng ký tham dự sự kiện

| Trường riêng | Kiểu | Giá trị |
|---|---|---|
| `article_slug` | chuỗi | Mã bài sự kiện trên website |
| `event_title` | chuỗi | Tên sự kiện |
| `event_start` | ISO 8601 | Thời điểm bắt đầu |
| `erp_campaign` | chuỗi / null | Mã **Campaign** trong ERP, biên tập viên gắn vào bài sự kiện |
| `attendees` | số nguyên 1–20 | Số người tham dự |

**Cần ERP trả lời:** tạo **Lead gắn Campaign** như ghi chú trong prototype có đúng không; ai tạo Campaign và đặt mã thế nào để biên tập viên gắn vào bài.

**Hiện trạng ERP → lấy được bằng API chuẩn, không cần method riêng.**
- DocType **Campaign** chuẩn đã có, 0 bản ghi. Trường bắt buộc duy nhất là `campaign_name`.
- Lead có sẵn trường `campaign_name` (Link → Campaign).
- **Website đã làm (26/11/2026):** tạo Lead giống mục 3.1, khác hai điểm:
  - Gửi thêm `campaign_name` ← `erp_campaign` của bài sự kiện. Chỉ gửi khi biên tập viên đã gắn mã.
  - Ghi chú là `Website – đăng ký sự kiện "<tên>" (bắt đầu dd/mm/yyyy hh:mm). Số người: <attendees>`.
- Trên ERP còn thiếu: các bản ghi Campaign (ai tạo, đặt tên theo quy ước nào). Mã gắn vào bài phải **trùng đúng** tên Campaign trên ERP, sai thì ERP từ chối và phiếu nằm ở trạng thái thất bại.

### 3.4 `ailinh_ung_tuyen` – nộp hồ sơ ứng tuyển

| Trường riêng | Kiểu | Giá trị |
|---|---|---|
| `position` | chuỗi | Vị trí quan tâm (theo danh sách việc làm trên website, hoặc "Vị trí khác") |
| `location` | chuỗi | Nơi muốn làm việc, vd `Showroom Bắc Ninh`, `Bất kỳ đâu` |
| `message` | chuỗi / null | Đôi lời của ứng viên |
| `cv` | đối tượng / null | `{filename, mime, size, content_base64}` – pdf, doc, docx, jpg, png; dung lượng TẠM ≤ 5 MB |

**Cần ERP trả lời:** Ái Linh có dùng HRMS (**Job Applicant**) không. Nếu không, hồ sơ chỉ lưu trên website và **không cần method này**. Nếu có: nhận file kèm trong JSON như trên hay qua `upload_file` của Frappe.

**Hiện trạng ERP → dùng API chuẩn (website đã làm 26/11/2026), nhưng vướng trường email.**
- **HRMS đã cài** trên cả ba site. DocType **Job Applicant** đã có, 0 bản ghi. Job Opening cũng 0 bản ghi.
- Web form `job-application` chuẩn đã bật công khai, nhưng website không dùng form này.
- Cách website gửi:
  1. Tải CV bằng `POST /api/method/upload_file` (chuẩn), dạng multipart, `is_private = 1`, lấy về `file_url`.
  2. Gọi `POST /api/resource/Job Applicant` với các trường:

| Trường Job Applicant | Lấy từ |
|---|---|
| `applicant_name` | `contact.name` |
| `phone_number` | `contact.phone` |
| `email_id` | `contact.email`; chỉ gửi khi có |
| `source` | `Website Listing` (nguồn chuẩn có sẵn) |
| `notes` | `Vị trí: <position> · Nơi làm việc: <location>`, tối đa 140 ký tự |
| `cover_letter` | `message` |
| `resume_attachment` | `file_url` ở bước 1 |
| `custom_web_code` | mã phiếu, vd `UV-20261121-0001` |

- `job_title` là Link → Job Opening, nhưng ERP chưa có Job Opening nào, nên website không gửi trường này.
- **Vướng:** `email_id` đang **bắt buộc** (kiểm trên site test và site chính thức), mà form ứng tuyển không thu email. **Hiện tại ERP sẽ từ chối mọi hồ sơ ứng tuyển**: phiếu được thử lại theo lịch rồi chuyển sang thất bại. Phải chọn một trong hai:
  - MBW bỏ bắt buộc trường này bằng Customize Form.
  - Website thêm ô email vào form.
- Mỗi lần ERP từ chối, CV đã được tải lên trước đó sẽ thành **file thừa** trên ERP, vì website tải CV trước rồi mới tạo hồ sơ. Gỡ vướng email ở trên là hết.
- Vẫn cần Ái Linh trả lời câu hỏi gốc: **có dùng HRMS cho tuyển dụng không**.

## 4. Method đọc

### 4.1 `ailinh_thanh_ly` – danh sách hàng thanh lý (giai đoạn B4)

Tên method có sẵn trong prototype. Website gọi từ máy chủ, cache ngắn, **chỉ đọc**. Mỗi dòng cần các trường:

| Trường | Nguồn ERPNext | Hiện trạng ERP (26/11/2026) |
|---|---|---|
| `item_code`, `item_name`, `item_group`, `brand`, `stock_uom` | Item | **Có** (chuẩn) |
| `web_title` | Item – trường tuỳ biến (tên thân thiện cho web) | **Chưa có** |
| `image` | `Item.image` hoặc `website_image` | **Có** trường chuẩn |
| `price_list_rate` | Giá thanh lý | **Chưa có** – site test và site chính thức chỉ có bảng giá `Standard Selling`, `Standard Buying`. Item Price chuẩn có sẵn trường `batch_no` nếu muốn đặt giá theo lô |
| `standard_rate` | Giá bán lẻ (để tính % giảm) | **Có** bảng giá `Standard Selling` |
| `warehouse` | Kho thanh lý | **Có 2 kho:** "Kho hàng lỗi - thanh lý Hoà Bình - AL" và "Kho Mông Hoá- kho hàng thanh lý - AL" |
| `batch_no`, `batch_qty` | Số lượng theo từng lô | **Có** – Batch chuẩn và hàm chuẩn `erpnext.stock.doctype.batch.batch.get_batch_qty` (đã gọi thử được trên site test) |
| `actual_qty`, `reserved_qty` | Tồn; website hiển thị `actual − reserved` | **Có** – Bin chuẩn (`actual_qty`, `reserved_qty`, `reserved_stock`). Giữ hàng dùng Stock Reservation Entry và DocType `Incoming Lot Hold` của app `mbwnext_ailinh` |
| `ailinh_tinh_trang` | Tuỳ biến: `ton`, `cuoi_lo`, `trung_bay`, `loi_nhe` | **Chưa có** |
| `ailinh_kich_thuoc`, `ailinh_be_mat`, `ailinh_ghi_chu` | Tuỳ biến | **Có một phần:** kích thước = `Item.custom_kich_thuoc` (Size). Bề mặt có thể là `custom_film_coating` hoặc `custom_melamine_property`. Ghi chú có thể là `custom_ghi_chu_hang_hoa` (Customer Remarks). MBW xác nhận |
| `modified` | `Item.modified` | **Có** (chuẩn) |

**Hiện trạng ERP → có sẵn một phần, vẫn nên có 1 method đọc.**
- Về kỹ thuật, website có thể ghép dữ liệu từ các API chuẩn: Bin, `get_batch_qty`, Item Price, Item. Nhưng cách này phải gọi nhiều lần và phải cấp cho tài khoản tích hợp quyền đọc rộng: toàn bộ Item, Bin, giá.
- Vì vậy **vẫn đề xuất** MBW viết method `ailinh_thanh_ly` chỉ trả đúng các dòng ở kho thanh lý.
- Những thứ phải có trước khi viết method:
  - Bảng giá thanh lý.
  - Trường tình trạng hàng.
  - Trường `web_title`.
- Trên site test, cả 2 kho thanh lý hiện có 0 dòng tồn.

**Mâu thuẫn cần chốt:** Ái Linh trả lời ngày 20/11/2026 rằng hàng thanh lý nằm ở **1 kho riêng**, nhưng ERP có **2 kho** có tên "thanh lý". Cần chốt website lấy kho nào hay lấy cả hai.

**Cần ERP trả lời** (theo trả lời của AL ngày 20/11/2026: hàng thanh lý nằm ở **1 kho riêng**, theo dõi **theo lô**):
- Tên kho thanh lý trong ERP; đề xuất lọc theo kho này thay cho cờ `ailinh_thanh_ly` trên Item.
- Giá thanh lý gán **theo mã hàng** hay **theo lô**.
- Hàng **chưa có giá thanh lý** (mới điều chuyển, đang chờ duyệt): trả về hay không, nếu trả thì `price_list_rate` = null.
- Tồn hiển thị đã trừ phần **giữ theo lô** bằng cách nào.
- Có phân trang không; khoảng bao nhiêu dòng.

## 5. Cổng Đối tác và luồng Đại lý đặt hàng

| # | Cần cung cấp | Ghi chú |
|---|---|---|
| 5.1 | Xác nhận đăng nhập bằng **số điện thoại** qua `POST /api/method/login {usr, pwd}` | Prototype ghi ERP đã bật. **Đã kiểm 25/11/2026: có sẵn** – `allow_login_using_mobile_number = 1` trên cả ba site. Ba hàm login, logout, `frappe.auth.get_logged_user` là hàm chuẩn của Frappe |
| 5.2 | CORS (mục 1.6) | Chưa bật thì website chuyển sang trang đăng nhập của ERP. **Hiện chưa bật** (mục 1.6) |
| 5.3 | **Đường dẫn trong ERP** để website đặt link: trang chính của đối tác, danh sách báo giá, xem đơn hàng theo mã, **tạo đơn đặt hàng** | Prototype đang để `/`. Đường dẫn chuẩn trong ERP là `/app/sales-order/{mã}` và `/app/sales-order/new`, nhưng chỉ dùng được nếu đối tác là người dùng trong hệ thống (System User). **Cần MBW cho biết** đối tác dùng loại tài khoản nào: System User hay Website User |
| 5.4 | Hạng thành viên chính thức của từng đối tác (Silver…Diamond): có trường/API để website hiển thị không | Plan BE mục 9 câu 6. Không bắt buộc ở giai đoạn này. **Dữ liệu đã có:** trường `Customer.custom_customer_category`, có đủ các hạng SILVER, GOLD, RUBY, PLATINUM, DIAMOND, kèm `Ai Linh Customer Tier Log/Policy`. Cần MBW cho biết đối tác đăng nhập có được đọc bản ghi Customer của chính mình không. Nếu không, cần 1 method nhỏ trả hạng của người đang đăng nhập |

## 6. Tổng hợp việc cần ERP cung cấp

| # | Hạng mục | Mục | Bắt buộc cho | Hiện trạng ERP (26/11/2026) |
|---|---|---|---|---|
| 1 | Staging, tài khoản tích hợp, API key/secret, đầu mối | 1 | Mọi tích hợp | Site test và site chính thức đã có. **Còn thiếu:** tài khoản tích hợp, API key |
| 2 | Xác nhận quy ước chung (chống trùng `web_code`, định dạng trả về) | 2 | Mọi method ghi | Với API chuẩn: thêm trường `custom_web_code` (Unique) trên Lead và Job Applicant (mục 0). Quy ước mục 2 chỉ còn cho `ailinh_mau_vat` |
| 3 | `ailinh_goi_lai` | 3.1 | Form gọi lại (đã chạy trên website, đang chờ đẩy ERP) | **Đã chuyển sang API chuẩn** `/api/resource/Lead`. Cần: `custom_web_code`, Lead Source "Website" |
| 4 | `ailinh_mau_vat` + tài liệu bàn giao mục 14 | 3.2 | Form mẫu vật | **Chưa có** – MBW làm DocType và method |
| 5 | `ailinh_dang_ky_su_kien` + cách đặt mã Campaign | 3.3 | Đăng ký sự kiện | **Đã chuyển sang API chuẩn** (Lead + `campaign_name`). Cần: tạo Campaign |
| 6 | Trả lời về HRMS; `ailinh_ung_tuyen` nếu dùng | 3.4 | Ứng tuyển | **Đã chuyển sang API chuẩn** (Job Applicant + `upload_file`). **Vướng:** `email_id` đang bắt buộc, ERP sẽ từ chối mọi hồ sơ cho tới khi gỡ |
| 7 | `ailinh_thanh_ly` + trả lời các câu ở 4.1 | 4.1 | Trang Hàng thanh lý (B4) | **Có một phần** (kho, lô, tồn, giá bán lẻ). Còn thiếu: bảng giá thanh lý, trường tuỳ biến, method đọc |
| 8 | CORS + đường dẫn Cổng Đối tác | 1.6, 5 | Cổng Đối tác, luồng Đại lý đặt hàng | Đăng nhập bằng số điện thoại **đã có**. CORS **chưa bật**. Đường dẫn: chờ MBW |

Các mục 3, 5, 6 đã chuyển sang API chuẩn (chốt và sửa code 26/11/2026, xem `backend/src/outbox/erp.ts`). MBW chỉ phải viết code cho **2 hạng mục: mẫu vật (4) và hàng thanh lý (7)**. Các phần còn lại là cấu hình làm trên giao diện ERP.

Hạn phản hồi: `[thiếu: Ái Linh chốt]`.

## Phụ lục – ví dụ một lần gọi

Ví dụ một phiếu gọi lại gửi qua API chuẩn (mục 3.1). Bước 1, tìm theo mã phiếu:

```http
GET /api/resource/Lead?filters=[["custom_web_code","=","GL-261121-0001"]]&fields=["name"]&limit_page_length=1 HTTP/1.1
Host: ailinh.mbwnext.com
Authorization: token <api_key>:<api_secret>
```

Nếu kết quả trả về `{"data": []}`, tức chưa có, thì sang bước 2, tạo Lead:

```http
POST /api/resource/Lead HTTP/1.1
Host: ailinh.mbwnext.com
Authorization: token <api_key>:<api_secret>
Content-Type: application/json

{
  "first_name": "Nguyễn Văn A",
  "mobile_no": "0943888863",
  "notes": [{ "note": "Website – khách nhờ gọi lại. Nhu cầu: Báo giá\nMã phiếu website: GL-261121-0001 · gửi lúc 21/11/2026 15:15" }],
  "custom_web_code": "GL-261121-0001"
}
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{ "data": { "doctype": "Lead", "name": "<mã Lead do ERP sinh>", ... } }
```

Website lưu `doctype` và `name` để tra ngược. Method riêng `ailinh_mau_vat` vẫn theo quy ước mục 2: trả `{"message": {"doctype", "name"}}`.

Website đã có bản **ERP giả lập** (`backend/src/dev/fake-erp.ts`) để kiểm thử. Bản này mô phỏng các API chuẩn ở trên, kể cả việc Job Applicant bắt buộc `email_id` và `custom_web_code` không được trùng, cùng method `ailinh_mau_vat`. Khi ERP thật sẵn sàng chỉ cần đổi `ERP_BASE_URL`, `ERP_API_KEY`, `ERP_API_SECRET`.
