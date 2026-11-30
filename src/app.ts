import express, { type ErrorRequestHandler } from 'express';
import { getDb } from './db.js';
import { sendError } from './lib/http.js';
import { admin } from './routes/admin/index.js';
import { uploadDir } from './routes/admin/upload.js';
import { content } from './routes/content.js';
import { lienHe } from './routes/lien-he.js';
import { mauVat } from './routes/mau-vat.js';
import { tinTucForms } from './routes/tin-tuc-forms.js';
import { tuyenDung } from './routes/tuyen-dung.js';

export const app = express();
// FE (Next.js) chuyển tiếp /api/* sang BE. Số lớp proxy tin cậy: 1 khi chạy chung máy; Vercel → Render cần nhiều hơn (TRUST_PROXY)
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
app.disable('x-powered-by'); // không lộ tên khung phần mềm (B6)
// Ảnh tải lên từ trang quản trị (TẠM lưu đĩa BE) – FE chuyển tiếp /uploads/* sang đây
app.use('/uploads', (req, res, next) =>
  express.static(uploadDir(), {
    index: false, dotfiles: 'deny', fallthrough: false, maxAge: '7d',
    setHeaders: (r) => r.set('x-content-type-options', 'nosniff'),
  })(req, res, next));
app.use('/api/quan-tri', admin); // có bộ đọc JSON riêng (1 MB) nên đặt trước giới hạn 20 kB dưới đây
app.use(express.json({ limit: '20kb' }));

// Giám sát (B6): /health không nằm dưới /api nên Next không chuyển tiếp – chỉ gọi được trên máy chủ BE.
// outbox: số phiếu chưa đẩy được sang ERP (failed) và phiếu chờ lâu nhất, để công cụ giám sát cảnh báo.
app.get('/health', async (_req, res) => {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    const col = db.collection('requests');
    const [failed, pending, oldest] = await Promise.all([
      col.countDocuments({ 'erp.status': 'failed' }),
      col.countDocuments({ 'erp.status': 'pending' }),
      col.find({ 'erp.status': 'pending' }, { projection: { created_at: 1 } }).sort({ created_at: 1 }).limit(1).next(),
    ]);
    const oldestMin = oldest ? Math.floor((Date.now() - oldest.created_at.getTime()) / 60_000) : 0;
    res.json({ ok: true, db: 'up', outbox: { failed, pending, oldest_pending_min: oldestMin } });
  } catch {
    res.status(503).json({ ok: false, db: 'down' });
  }
});

app.use('/api', content);
app.use('/api/lien-he', lienHe);
app.use('/api/mau-vat', mauVat);
app.use('/api/tin-tuc', tinTucForms);
app.use('/api/tuyen-dung', tuyenDung);

app.use((_req, res) => sendError(res, 404, 'not_found', 'Không tìm thấy'));

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed') return sendError(res, 400, 'invalid_json', 'Dữ liệu gửi lên không phải JSON hợp lệ');
  console.error(err);
  sendError(res, 500, 'server_error', 'Lỗi máy chủ');
};
app.use(onError);
