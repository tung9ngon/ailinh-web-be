# Plan Frontend – Website Ái Linh

| | |
|---|---|
| Phiên bản | 0.4 – nháp (0.2: chỉnh phạm vi GĐ1 theo góp ý 20/11/2026; 0.3 ngày 21/11/2026: chốt mục 9 câu 6, 7; 0.4 ngày 22/11/2026: chốt mục 9 câu 2, nguồn dữ liệu F3; 0.5 ngày 24/11/2026: GĐ F6, ngưỡng Lighthouse) |
| Ngày lập | 20/11/2026 |
| Nguồn | (1) Prototype artifact "Ái Linh – Website tổng" (claude.ai/artifact/Q6Nsdk3m5bKwo1Ne5ospmm, bản 1794827433-e31a, trang cập nhật 15–16/11/2026); (2) Bảng hỏi đáp MBW – AL về hàng thanh lý và góp ý "Luồng lên đơn", 20/11/2026 |
| Tài liệu đi kèm | `02-plan-backend.md`, `03-thiet-ke-db-mongodb.md` |

## 0. Giả định

1. **Stack FE: Next.js (App Router) + TypeScript.** Lý do: ghi chú trong prototype đã viết theo hướng "Bản Next.js" (`dang-ky-mau-vat.html`, `hang-thanh-ly.html`, `tin-tuc.html`). BE là dự án Express riêng (chốt 21/11/2026); FE chỉ phụ thuộc vào **hợp đồng API** ở mục 6 và gọi BE qua `lib/api.ts`.
2. Thiết kế giao diện **giữ nguyên prototype** (màu, chữ, bố cục, chuyển động). FE là việc chuyển prototype HTML tĩnh thành ứng dụng có dữ liệu thật, không thiết kế lại.
3. Đăng nhập Cổng Đối tác **đi thẳng từ trình duyệt tới ERPNext** như prototype (website không nhận, không lưu mật khẩu).
4. File `index.html` (vỏ "Sơ đồ trang" có iframe) chỉ là công cụ duyệt bản mẫu, **không đưa lên bản thật**.
5. **Phạm vi giai đoạn này** (góp ý 20/11/2026, khớp `02-plan-backend.md` mục 0):
   - Chỉ làm luồng **Đại lý đặt hàng** "như đã thảo luận". Đại lý **đặt trong giao diện ERPNext**; FE chỉ cần link từ Cổng Đối tác (chốt 21/11/2026).
   - **Luồng khách lẻ trên website để giai đoạn sau:** phiếu đặt giữ hàng thanh lý (giỏ + `POST /api/thanh-ly/dat-giu`) chưa làm.
   - Hàng thanh lý **không áp CTKM, coupon, voucher** (AL trả lời MBW): FE không hiện giá khuyến mại hay chiết khấu hạng trên hàng thanh lý.

## 1. Phạm vi trang

Danh sách theo `PAGES` trong `assets/master.js`. Menu trái (`l`) và phải (`r`) đối xứng qua logo; 4 trang "lối tắt" mở từ Trang chủ; nút Cổng Đối tác luôn hiện trên mọi trang.

| # | Route | Tên trang | Vị trí | Dữ liệu | Tương tác / form |
|---|---|---|---|---|---|
| 1 | `/` | Trang chủ | – | Ảnh slider (CMS) | Slider tự chuyển 6,5 s; ô tìm kiếm; 5 thẻ lối tắt |
| 2 | `/ve-ai-linh` | Về Ái Linh | Menu trái | Con số, 5 lời hứa, mạng lưới, thương hiệu, lãnh đạo (CMS) | Đếm số, bản đồ chấm |
| 3 | `/san-pham` | Sản phẩm | Menu trái | Tĩnh: lớp vật liệu, 5 không gian, bảng tra danh mục; link ra ancuong.com | Không có form |
| 4 | `/khach-hang-uu-tien` | Khách hàng ưu tiên | Menu trái | 5 hạng VIP Benefit 2026 (DB `membership_tiers`) | Xấp thẻ 3D, công cụ tính hạng (2 thanh kéo), bảng so sánh |
| 5 | `/tin-tuc` | Tin tức | Menu phải | Bài viết, sự kiện (DB `articles`) | Tìm không dấu, lọc theo chuyên mục, xem thêm, đọc bài, **đăng ký sự kiện**, **nhận bản tin** |
| 6 | `/tuyen-dung` | Tuyển dụng | Menu phải | Vị trí đang mở, "Người Ái Linh" (DB `jobs`, `people`) | Lọc theo khối, xem chi tiết, **gửi hồ sơ (có CV)** |
| 7 | `/lien-he` | Liên hệ | Menu phải | 4 kênh, "Quý khách là ai?", điểm đến (DB `site_settings`, `locations`) | Tab nhóm khách, chép số, **form gọi lại** (`#callback`) |
| 8 | `/cong-doi-tac` | Cổng Đối tác | Nút riêng | Phiên ERPNext | **Đăng nhập** (SĐT + mật khẩu), tra cứu đơn theo mã |
| 9 | `/dang-ky-mau-vat` | Đăng ký mẫu vật | Lối tắt | Danh mục loại mẫu, vai trò, nơi nhận | **Form 2 bước** + màn xác nhận, lưu nháp |
| 10 | `/hang-thanh-ly` | Hàng thanh lý | Lối tắt | Hàng, giá, tồn từ ERPNext (qua BE), theo lô trong kho thanh lý | Tìm, lọc, sắp xếp, xem nhanh. **Phiếu đặt giữ** (giỏ): giai đoạn sau. GĐ1: mỗi thẻ hàng chỉ có nút **"Liên hệ"** dẫn về `/lien-he#callback` (chốt 21/11/2026) |
| 11 | `/khuyen-mai` | Chương trình khuyến mại | Lối tắt | Bậc chiết khấu phụ kiện, Noline, ván MDF 17mm (DB `promotions`) | Máy tính thử chiết khấu |
| – | `/quan-tri` | Trang quản trị (nhân viên) | Không có trên menu; không cho Google lập chỉ mục | API `/api/quan-tri/*` | Hộp thư phiếu, bài viết, việc làm, tài khoản (thêm 23/11/2026) |
| – | `/tin-tuc/[slug]` | Trang bài viết | – | 1 bài (`GET /api/tin-tuc/:slug`) | Trang riêng để Google lập chỉ mục, chia sẻ link (chốt 22/11/2026); trang Tin tức vẫn giữ hộp thoại đọc nhanh |

## 2. Công nghệ

| Hạng mục | Chọn | Ghi chú |
|---|---|---|
| Framework | Next.js App Router, TypeScript | Server Components cho trang nội dung |
| CSS | CSS Modules + biến CSS toàn cục từ `assets/master.css` | Prototype viết CSS tay; giữ cách này để chuyển gần như 1-1, không thêm Tailwind |
| Font | `next/font/google`: Lora, Be Vietnam Pro, Manrope | Prototype dùng đúng 3 font này |
| Ảnh | `next/image` (WebP/AVIF, nhiều kích thước) | Ảnh nền prototype nặng 455–916 KB/ảnh, bắt buộc tối ưu |
| Form | Validate phía client giống prototype; BE validate lại | Không dùng thư viện form nặng |
| Trạng thái | `localStorage` cho nháp mẫu vật (như prototype); giỏ đặt giữ để giai đoạn sau | Không cần store toàn cục |

## 3. Cấu trúc thư mục

```
src/
  app/
    layout.tsx            # Header + Footer + thanh tiến trình cuộn (thay master.js)
    page.tsx              # Trang chủ
    ve-ai-linh/ san-pham/ khach-hang-uu-tien/ tin-tuc/ tin-tuc/[slug]/
    tuyen-dung/ lien-he/ cong-doi-tac/ dang-ky-mau-vat/ hang-thanh-ly/ khuyen-mai/
    sitemap.ts  robots.ts  not-found.tsx
  components/
    layout/   Header, PillMenu, PartnerCta, MobileDrawer, ScrollBar, Footer
    ui/       Button, Toast, Dialog, PhoneInput, Reveal, CountUp, Glass
    forms/    CallbackForm, SampleRequestForm, ClearanceHoldDrawer (giai đoạn sau), EventRegisterDialog,
              NewsletterForm, JobApplicationForm, PartnerLoginForm
  lib/
    api.ts           # gọi BE theo hợp đồng mục 6
    erp-auth.ts      # đăng nhập ERPNext từ trình duyệt
    phone.ts         # chuẩn hoá & định dạng số điện thoại
    text.ts          # bỏ dấu tiếng Việt cho tìm kiếm
  styles/ tokens.css  globals.css
```

## 4. Thành phần dùng chung (chuyển từ `master.js`)

| Thành phần | Hành vi phải giữ |
|---|---|
| Header viên thuốc | Logo giữa, menu trái/phải **cân đối từng cặp** (đo độ rộng), ô kính trượt theo mục khi rê chuột |
| Nút Cổng Đối tác | Đủ chỗ hiện chữ, hẹp thì chỉ còn biểu tượng khoá; trên di động là nút khoá cạnh ☰ và mục cuối trong menu thả |
| Menu di động | ☰ mở/đóng, Esc đóng, bấm link thì đóng |
| Thanh tiến trình | Chạy theo % cuộn; header ẩn khi cuộn xuống quá 120 px, hiện khi cuộn lên |
| Footer | Tên công ty, showroom, hotline – lấy từ `site_settings` |
| Trang "Sắp ra mắt" | Trang có `status = coming_soon` trong `pages` thì link về trang tạm (thay `dang-xay-dung.html`) |
| `PhoneInput` | Tự tách `0943 888 863`, dấu ✓ khi đủ 10 số `^0\d{9}$`; dùng chung cho mọi form |
| Chuyển động | Tôn trọng `prefers-reduced-motion` ở mọi hiệu ứng (prototype đã làm) |

## 5. Cách lấy dữ liệu theo trang

| Trang | Cách render | Làm mới |
|---|---|---|
| Trang chủ, Về Ái Linh, Sản phẩm, KH ưu tiên, Khuyến mại, Tuyển dụng, Liên hệ | Tĩnh (SSG) + revalidate theo yêu cầu khi biên tập lưu nội dung | On-demand revalidate |
| Tin tức, bài viết | SSG + ISR | On-demand khi đăng/sửa bài |
| Hàng thanh lý | Dữ liệu động, gọi `GET /api/thanh-ly` | Cache ngắn phía BE (đề xuất trong plan BE) |
| Cổng Đối tác | Client; gọi thẳng ERPNext | – |

**Quy tắc từ prototype phải giữ:** trên tên miền chính thức `ailinh.com.vn` **không bao giờ hiện dữ liệu minh hoạ**; lỗi kết nối thì báo "đang cập nhật". Dữ liệu DEMO chỉ dùng ở môi trường dev/preview.

## 6. Hợp đồng API mà FE dùng

Chi tiết đầu vào/ra và ánh xạ ERPNext xem `02-plan-backend.md` mục 3. Đường dẫn giữ đúng như ghi chú trong prototype khi đã có.

| Method | Path | Trang | Nguồn đường dẫn |
|---|---|---|---|
| GET | `/api/thanh-ly` | Hàng thanh lý | prototype |
| POST | `/api/thanh-ly/dat-giu` | Hàng thanh lý – **giai đoạn sau** | prototype |
| – | Luồng Đại lý đặt hàng | Cổng Đối tác: chỉ link sang ERPNext, không có API website | chốt 21/11/2026 |
| POST | `/api/mau-vat/dang-ky` | Đăng ký mẫu vật | prototype |
| GET | `/api/tin-tuc` | Tin tức | prototype |
| POST | `/api/tin-tuc/dang-ky` | Tin tức (sự kiện) | prototype |
| POST | `/api/tin-tuc/ban-tin` | Tin tức (bản tin) | prototype |
| POST | `/api/lien-he/goi-lai` | Liên hệ | **mới** – prototype chưa nối |
| POST | `/api/tuyen-dung/ung-tuyen` | Tuyển dụng | **mới** – prototype chưa nối |
| POST | `https://erp.ailinh.com.vn/api/method/login` | Cổng Đối tác | prototype – gọi thẳng ERPNext |

Nội dung CMS (bài viết, việc làm, hạng, khuyến mại, cài đặt) FE đọc qua lớp `lib/api.ts`. FE đọc qua REST của BE, không đọc thẳng DB.

## 7. Giai đoạn và tiêu chí nghiệm thu

| GĐ | Nội dung | Kiểm bằng cách nào |
|---|---|---|
| F1 | Khởi tạo dự án, tokens CSS, font, Header/Footer/Drawer/ScrollBar, trang "Sắp ra mắt" | So ảnh chụp với prototype ở 1366×768, 390×844; menu cân đối; Esc đóng menu |
| F2 | 6 trang nội dung tĩnh: Trang chủ, Về Ái Linh, Sản phẩm, KH ưu tiên, Khuyến mại, Liên hệ (chưa nối form) | Công cụ tính hạng ra đúng hạng ở 5 ngưỡng của bảng D.3; máy tính khuyến mại ra đúng bậc ở các ngưỡng 5/10/15/25/35/40 triệu |
| F3 | Tin tức + trang bài, Tuyển dụng (đọc API BE; nội dung ban đầu nạp từ prototype bằng `db/seed-noi-dung.js` – chốt 22/11/2026) | Tìm "tu bep" ra bài có "tủ bếp"; lọc chuyên mục; đếm ngược sự kiện đúng múi giờ +07:00 |
| F4 | Nối 5 form vào API (gọi lại, mẫu vật, sự kiện, bản tin, ứng tuyển) | Mỗi form: gửi đúng → nhận mã phiếu; nhập sai → báo đúng trường; BE lỗi → giữ nguyên dữ liệu đã nhập |
| F5 | Hàng thanh lý nối `GET /api/thanh-ly` (chỉ xem, không giỏ); Cổng Đối tác nối ERPNext; link đặt hàng từ Cổng Đối tác sang ERPNext (đường dẫn: mục 9 câu 4) | Trên tên miền thật không hiện DEMO; ERP chưa bật CORS → chuyển sang trang đăng nhập ERP; hàng thanh lý không hiện giá khuyến mại/chiết khấu |
| F6 | SEO, hiệu năng, a11y | Lighthouse (mobile) Performance/Accessibility/SEO ≥ 90 (chốt 24/11/2026); sitemap có đủ các trang đã dựng (10 – Hàng thanh lý chưa dựng) và bài viết; kiểm bàn phím toàn bộ form. Kết quả đo: `05-kiem-tra-truoc-khi-len.md` mục 6. Performance 74–88: chấp nhận, giữ hiệu ứng tiêu đề và ảnh nền như prototype (quyết 24/11/2026) |
| GĐ sau | Luồng khách lẻ: giỏ + phiếu đặt giữ hàng thanh lý (`ClearanceHoldDrawer`, `POST /api/thanh-ly/dat-giu`) | Như bản 0.1: gửi đúng → nhận mã `TL-…`; giỏ giữ qua `localStorage` |

Ước lượng công (ngày công) chưa đưa vào vì `[thiếu: quy mô đội FE]`.

## 8. Yêu cầu phi chức năng

- **Hiệu năng:** ảnh qua `next/image`, ảnh nền đầu trang `priority`, còn lại lazy; font `display: swap`.
- **Truy cập (a11y):** giữ `aria-*` của prototype, tiêu điểm thấy được, vùng chạm ≥ 44 px (prototype đã theo).
- **SEO:** metadata từng trang (`pages.seo`), Open Graph, `sitemap.xml`, dữ liệu cấu trúc `LocalBusiness` cho showroom và tổng kho.
- **Bảo mật phía FE:** không có khoá API nào trong mã trình duyệt; mọi gọi ERPNext có khoá đi qua BE (prototype đã ghi rõ với hàng thanh lý).
- **Đo lường:** `[thiếu: công cụ analytics – GA4 / khác]`.

## 9. Điểm cần anh/chị quyết

1. **Ô tìm kiếm Trang chủ** trong prototype chưa có hành vi (`preventDefault`). Tìm trong phạm vi nào: bài viết, hàng thanh lý, hay chuyển sang trang kết quả chung?
2. ~~Trang riêng cho bài viết?~~ **Đã chốt 22/11/2026:** có làm `/tin-tuc/[slug]`.
3. **Các nút chưa có lựa chọn tương ứng trong form gọi lại:** "Nhận tin lô mới", "Gửi yêu cầu tìm hàng" (Hàng thanh lý), "Đăng ký tư vấn nâng hạng" (KH ưu tiên), "Đăng ký trở thành đối tác" (Cổng Đối tác) đều dẫn về `/lien-he#callback`, nhưng danh sách "Quý khách cần" chỉ có 5 mục: Tư vấn vật liệu, Báo giá, Hẹn xem showroom, Hợp tác đại lý, Báo tin khai trương Hưng Yên. Có thêm mục cho các nút này không?
4. **Đường dẫn ERPNext cho Cổng Đối tác:** `ERP.home`, `ERP.quote`, `ERP.order` trong prototype đang để `/`. Cần đường dẫn thật (ví dụ `/app/sales-order/{code}`).
5. **Analytics** cho GĐ F6. ~~Ngưỡng Lighthouse~~ **Đã chốt 24/11/2026:** ≥ 90 cả 3 mục.
6. ~~Nút trên thẻ hàng thanh lý ở GĐ1?~~ **Đã chốt 21/11/2026:** chỉ hiện "Liên hệ", dẫn về `/lien-he#callback`.
7. ~~Đại lý đặt hàng ở đâu?~~ **Đã chốt 21/11/2026:** trong giao diện ERPNext, FE chỉ cần link từ Cổng Đối tác. Còn mở: hàng thanh lý chưa có giá thì ẩn hay hiện "Liên hệ" (plan BE mục 9 câu 9).
