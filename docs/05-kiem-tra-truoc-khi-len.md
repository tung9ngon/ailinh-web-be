# Kiểm tra trước khi lên – 24/11/2026

Phạm vi: bản build production chạy trên máy dev (FE `next start`, BE `npm run dev`, MongoDB local). Chưa kiểm trên máy chủ thật vì chưa chốt nơi triển khai (plan BE mục 7).

## 1. Đã kiểm – đạt

| Hạng mục | Cách kiểm | Kết quả |
|---|---|---|
| Test BE | `npm test` | 44/44 đạt (thêm 1 test so với đợt 2) |
| Kiểu dữ liệu | `tsc --noEmit` cả FE và BE | Không lỗi |
| Build FE | `npm run build` | Đạt, 56 trang |
| Lỗ hổng thư viện | `npm audit --omit=dev` cả FE và BE | 0 |
| Link nội bộ | Bò toàn bộ link từ trang chủ | Không link hỏng |
| So với prototype | Chụp 11 trang ở 1366×768 và 390×844, so chiều cao trang và tiêu đề h1/h2 | 20/22 khớp chiều cao tuyệt đối; còn lệch: mục 3 |
| Khổ điện thoại 390px | Đo tràn ngang, ảnh thiếu alt, nút/link thiếu tên, ô nhập thiếu nhãn | Không tràn ngang; ảnh đủ alt; nút đủ tên |
| Bảo mật BE | Rà mã: phân quyền theo vai trò, NoSQL injection, XSS, CSRF, chuyển hướng, tải file, xuất Excel | Không có lỗi mức cao; 2 lỗi mức trung bình (mục 2, mục 4.2) |

## 2. Lỗi tìm được và đã sửa

| # | Lỗi | Sửa |
|---|---|---|
| 1 | Tiêu đề trang Tuyển dụng dính chữ: "Mộtcôngviệc tửtế,cho…" | Đưa khoảng trắng ra ngoài thẻ chữ (`TuyenDungView.tsx`) |
| 2 | Trang Khuyến mại: nút "Khách lẻ / SRNQ · Dealer · Đại lý", nút chọn nhanh số tiền và nút +/− số tấm sai cỡ chữ, độ đậm, màu so với prototype | Hạ độ ưu tiên quy tắc CSS chung bằng `:where()` (`khuyen-mai.module.css`) |
| 3 | Ô "Số tấm Quý khách cần" không có nhãn cho trình đọc màn hình (lỗi có sẵn từ prototype) | Thêm `aria-label` (`VanMdf.tsx`) |
| 4 | Tên CV dài có thể giấu đuôi khác: tên `…​.cmd.pdf` qua được bước kiểm đuôi `.pdf`, nhưng sau khi cắt 200 ký tự thì tải về thành `.cmd` | Lưu và tải về theo đuôi đã kiểm từ byte đầu file; thêm test (`tuyen-dung.ts`, `admin/requests.ts`) |

## 3. Lệch nhỏ còn lại, chưa sửa

- **Tuyển dụng, khổ 390px:** nút "Gửi hồ sơ" xuống dòng riêng; prototype vẫn nằm cùng dòng.
  - Nguyên nhân: mũi tên "→" do font dự phòng vẽ, rộng hơn 2px so với prototype.
  - Ở khổ 375px cả hai bản đều xuống dòng.
- **Trang "Sắp ra mắt":** tiêu đề ghi đúng tên trang ("Hàng thanh lý") thay cho chữ chung "Trang này" của prototype. Đây là chủ ý.

## 4. Cần làm hoặc quyết trước khi mở cho khách

> Cập nhật 24/11/2026 sau đợt B6/F6: phần đã làm ghi ở mục 6. Mục 4 giữ nguyên để lưu vết.

### 4.1 Chưa làm (thuộc GĐ B6/F6 trong plan)

| Hạng mục | Hiện trạng | Cần quyết |
|---|---|---|
| Giới hạn tần suất 5 form công khai | Chưa có. Một máy có thể gửi không giới hạn phiếu | Ngưỡng `[thiếu]` (plan BE mục 6) |
| `robots.txt`, `sitemap.xml` | Chưa có (404) | – |
| Trang bài viết `/tin-tuc/[slug]` | Không trang nào link tới: thẻ bài trên `/tin-tuc` mở hộp đọc như prototype. Máy tìm kiếm chỉ thấy được bài qua sitemap | Làm sitemap (F6) |
| Header bảo mật (CSP, HSTS, X-Frame-Options) | Chưa có; còn lộ `X-Powered-By` của Next và Express | – |
| Biểu tượng trang (favicon) | Chưa có (404); prototype cũng không có | File biểu tượng `[thiếu]` |
| Sao lưu MongoDB | Chưa có | Số ngày giữ `[thiếu]` |
| Ngưỡng Lighthouse | Chưa đo | Ngưỡng `[thiếu]` (plan FE mục 9 câu 5) |

### 4.2 Cấu hình bắt buộc khi triển khai

1. **Đặt `NODE_ENV=production` cho BE.**
   - Lệnh `npm start` không tự đặt biến này.
   - Thiếu nó thì cookie đăng nhập không có cờ `Secure`, và phiên dùng khoá tạm sinh ngẫu nhiên mỗi lần khởi động.
2. **`SESSION_SECRET` (≥ 32 ký tự), `REVALIDATE_SECRET` (FE và BE đặt giống nhau), `IP_HASH_SALT`.**
   - Thiếu `SESSION_SECRET`: BE vẫn chạy, nhưng lần đăng nhập đầu tiên mới báo lỗi 500.
   - Thiếu `IP_HASH_SALT`: IP chỉ được băm không có muối, dễ dò ngược.
3. **Đặt một reverse proxy (nginx hoặc CDN) trước Next. Proxy này phải ghi đè `X-Forwarded-For` bằng IP thật của khách, không được nối thêm vào giá trị khách gửi.**
   - Đã kiểm mã Next 16.4.6: khi chuyển tiếp `/api/*` sang BE, Next giữ nguyên `X-Forwarded-For` mà trình duyệt gửi lên.
   - Hệ quả nếu không có proxy: kẻ dò mật khẩu tự đặt IP giả, vượt được ngưỡng 20 lần/IP.
4. **BE chỉ nghe ở `127.0.0.1`.** Từ ngoài, chỉ vào được BE qua Next.
5. **Build FE khi BE đang chạy.** Build lúc BE tắt vẫn đạt, nhưng các trang bị dựng với nội dung "đang cập nhật" cho tới lần làm mới ISR đầu tiên, tối đa 5 phút.

### 4.3 Lỗi bảo mật mức thấp (chưa sửa, chờ quyết)

- **Khoá tài khoản theo email:** ai biết email nhân viên cũng có thể giữ tài khoản đó bị khoá mãi, chỉ cần gửi sai 1 lần mỗi vài phút.
- **Lộ email nhân viên qua thời gian phản hồi:** email không tồn tại được trả lời nhanh hơn, vì bỏ qua bước băm mật khẩu.
- **Đăng xuất không huỷ phiên phía máy chủ:** cookie bị lộ vẫn dùng được tới hết 12 giờ. Khoá tài khoản thì phiên mất ngay.
- **Đăng ký bản tin:** người khác có thể nhập SĐT/email của một người đã huỷ đăng ký để bật lại.

## 5. Ghi chú

- Khi kiểm trang Cổng Đối tác, trình duyệt có gọi đến `erp.ailinh.com.vn` để hỏi phiên đăng nhập. Đây là hành vi thiết kế của trang (bản build không đặt `NEXT_PUBLIC_ERP_URL`). ERP chặn vì CORS, không có dữ liệu nào được gửi đi. Các lần chụp so sánh sau đó đã chặn mọi request tới tên miền này.

## 6. Đợt B6/F6 – 24/11/2026

### 6.1 Đã làm

| Việc ở mục 4 | Kết quả |
|---|---|
| Giới hạn tần suất 5 form | Có. TẠM 10 phiếu/15 phút/IP; 3 phiếu/giờ/SĐT mỗi loại form; quá ngưỡng trả 429 |
| `robots.txt`, `sitemap.xml` | Có. Sitemap 28 link = 10 trang đã dựng + 18 bài viết; bỏ trang "sắp ra mắt" |
| Dữ liệu cấu trúc LocalBusiness | Có, ở trang Liên hệ: Showroom Bắc Ninh, Tổng kho Thường Tín |
| Header bảo mật | Có: CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy; không còn `X-Powered-By`. Quét 13 trang: không có vi phạm CSP |
| Sao lưu | Có: `npm run backup` / `npm run restore`, giữ TẠM 14 ngày. Thử khôi phục ra DB mới: 17/17 collection khớp số bản ghi; bản cũ quá 14 ngày tự xoá |
| Giám sát | `/health` báo thêm số phiếu kẹt đẩy ERP |
| 4 lỗi bảo mật mức thấp (mục 4.3) | Đã sửa cả 4, có test |
| Cấu hình (mục 4.2 ý 1, 2, 4) | BE chạy thật dừng ngay khi thiếu khoá bí mật; BE mặc định chỉ nghe `127.0.0.1` |

Test BE: 50/50 đạt (thêm 6 test cho B6).

### 6.2 Lighthouse (mobile, bản build production trên localhost, Lighthouse 12.8.2)

| Trang | Performance | Accessibility | SEO | LCP |
|---|---|---|---|---|
| Trang chủ | 84 | 100 | 100 | 4,6 s |
| Về Ái Linh | 86 | 99 | 100 | 4,2 s |
| Sản phẩm | 81 | 100 | 100 | 4,9 s |
| Khách hàng ưu tiên | 83 | 96 | 100 | 4,5 s |
| Khuyến mại | 86 | 97 | 100 | 4,1 s |
| Liên hệ | 82 | 100 | 100 | 4,5 s |
| Tin tức | 74 | 100 | 100 | 8,3 s |
| Tuyển dụng | 80 | 98 | 100 | 4,9 s |
| Đăng ký mẫu vật | 84 | 100 | 100 | 4,4 s |
| Cổng Đối tác | 80 | 100 | 100 | 5,2 s |
| Sắp ra mắt (Hàng thanh lý) | 88 | 100 | 66 | 3,9 s |

Số đo một lần chạy, trước khi sửa lỗi bàn phím Tin tức (thay đổi đó không ảnh hưởng tải trang). Trên localhost nên TTFB thấp hơn máy chủ thật.

- **Accessibility, SEO:** đạt ≥ 90 ở cả 10 trang đã dựng. SEO 66 của trang "Sắp ra mắt" là chủ ý (robots.txt chặn trang tạm).
- **Performance: chưa đạt 90 ở trang nào (74–88).**
  - Nguyên nhân chính: LCP 4–8 s. Phần tử LCP là tiêu đề h1, thời gian tải gần 0 nhưng "render delay" 3,7–7,8 s. Lý do là hiệu ứng chữ hiện dần lần lượt từng từ, có độ trễ, theo thiết kế prototype.
  - Tin tức thêm ảnh nền `ailinh-showroom-an-cuong.jpg` 711 KB (2576×1717) của prototype. Lighthouse ước tiết kiệm 1,35 s nếu đổi định dạng hoặc giảm cỡ.
  - Đã thử nhúng CSS vào HTML (`experimental.inlineCss`): không cải thiện, đã bỏ.
  - **Đã quyết 24/11/2026: giữ hiệu ứng và ảnh như prototype.** Chấp nhận Performance 74–88, không đạt ngưỡng 90 ở mục này.
- **Đã sửa lỗi khiến không đo được:** hiệu ứng hiện dần cả trang bắt đầu từ opacity 0 làm Chrome không ghi FCP/LCP ở 6/11 trang. Lighthouse báo NO_FCP, và Chrome thật của khách cũng không gửi được số đo Core Web Vitals. Đổi điểm bắt đầu sang 0,01 (mắt thường không thấy khác).
- Lỗi accessibility nhỏ còn lại, đều có từ prototype, chưa sửa:
  - Về Ái Linh: `article` mang `role=listitem`.
  - Khách hàng ưu tiên: link "#bang" có vùng chạm nhỏ.
  - Khuyến mại: chữ `small` thiếu tương phản.
  - Tuyển dụng: thứ tự tiêu đề nhảy cấp (h3).

### 6.3 Bàn phím

| Kiểm | Kết quả |
|---|---|
| Tab qua 5 form (Liên hệ, Mẫu vật, Tuyển dụng, Cổng Đối tác, Tin tức) | Tới được mọi ô; nhóm nút chọn dùng phím mũi tên đúng chuẩn; ô đang chọn đổi viền đỏ, nền trắng |
| Gửi form gọi lại chỉ bằng bàn phím | Nhận mã `GL-…` (phiếu thử đã xoá khỏi DB dev) |
| Tab hết 10 trang ở 1366px và 390px, tìm phần tử nhận tiêu điểm nhưng không nhìn thấy | **Lỗi, đã sửa:** ở Tin tức, hộp đăng ký sự kiện và hộp đọc bài khi đóng vẫn nhận Tab; đóng hộp đăng ký bằng Esc thì tiêu điểm kẹt trong hộp ẩn. Sửa bằng `inert` khi đóng, trả tiêu điểm về nút mở. Sau sửa: 59/59 phần tử Tab tới đều nhìn thấy |

### 6.4 Còn mở

- Reverse proxy ghi đè `X-Forwarded-For` (mục 4.2 ý 3): việc của hạ tầng khi triển khai.
- `NODE_ENV=production` (mục 4.2 ý 1): đặt khi triển khai.
- Favicon: `[thiếu: file biểu tượng]`.
- Công cụ giám sát và kênh báo phiếu kẹt: `[thiếu]`.
- Analytics: `[thiếu]` (plan FE mục 9 câu 5).
- Chưa có màn quản trị để xác nhận yêu cầu đăng ký lại bản tin.
- CSP còn `'unsafe-inline'` cho script. Bỏ được thì phải dựng mọi trang theo từng request, mất trang tĩnh và ISR.
