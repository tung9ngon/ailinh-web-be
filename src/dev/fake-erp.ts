/**
 * ERP GIẢ LẬP – chỉ để phát triển/kiểm thử worker outbox khi chưa có ERPNext thật. Theo docs/04-yeu-cau-api-erp.md:
 * - API chuẩn Frappe: GET/POST /api/resource/{Lead|Job Applicant}, POST /api/method/upload_file. Kiểm như ERP thật
 *   (khảo sát 26/11/2026): Job Applicant bắt buộc email_id; custom_web_code không được trùng.
 * - Method riêng: POST /api/method/ailinh_mau_vat → `{message: {doctype, name}}`, cùng web_code → cùng chứng từ.
 * Header `Authorization: token key:secret`. Chạy: npm run fake-erp  (cổng FAKE_ERP_PORT, mặc định 8001)
 */
import { pathToFileURL } from 'node:url';
import express from 'express';
import multer from 'multer';

const METHODS = new Set(['ailinh_mau_vat']);
const REQUIRED: Record<string, string[]> = { Lead: ['first_name'], 'Job Applicant': ['applicant_name', 'email_id'] };

type Doc = Record<string, unknown> & { name: string };

export function fakeErp() {
  const app = express();
  const seen = new Map<string, string>();
  let counter = 0;
  const nextName = () => `GIA-LAP-${String(++counter).padStart(5, '0')}`;
  /** Bản ghi đã tạo qua /api/resource, theo DocType – test đọc để kiểm dữ liệu gửi sang. */
  const docs = new Map<string, Doc[]>(Object.keys(REQUIRED).map((d) => [d, []]));
  const files: { file_name: string; size: number; is_private: string }[] = [];
  app.locals.docs = docs;
  app.locals.files = files;
  app.use(express.json({ limit: '10mb' }));

  /*
   * Đăng nhập giả lập cho Cổng Đối tác (chỉ khi đặt FAKE_ERP_CORS_ORIGIN, vd http://localhost:3000).
   * Tài khoản thử: 0900000000 / gia-lap. Mô phỏng: login, frappe.auth.get_logged_user, logout của Frappe.
   */
  const origin = process.env.FAKE_ERP_CORS_ORIGIN;
  if (origin) {
    const sessions = new Set<string>();
    const sid = (req: express.Request) => /(?:^|;\s*)sid=([^;]+)/.exec(req.get('cookie') ?? '')?.[1];
    app.use((req, res, next) => {
      res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' });
      if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
      next();
    });
    app.post('/api/method/login', express.urlencoded({ extended: false }), (req, res) => {
      if (req.body?.usr !== '0900000000' || req.body?.pwd !== 'gia-lap') { res.status(401).json({ message: 'Invalid login credentials' }); return; }
      const id = Math.random().toString(36).slice(2);
      sessions.add(id);
      res.cookie('sid', id, { httpOnly: true, sameSite: 'lax', path: '/' }).json({ message: 'Logged In', full_name: 'Đại lý Giả lập' });
    });
    app.get('/api/method/frappe.auth.get_logged_user', (req, res) => {
      const s = sid(req);
      if (s && sessions.has(s)) res.json({ message: '0900000000' });
      else res.status(401).json({ exc_type: 'AuthenticationError' });
    });
    app.all('/api/method/logout', (req, res) => {
      const s = sid(req);
      if (s) sessions.delete(s);
      res.clearCookie('sid', { path: '/' }).json({});
    });
  }

  const auth: express.RequestHandler = (req, res, next) => {
    if (!/^token .+:.+$/.test(req.get('authorization') ?? '')) res.status(401).json({ exc_type: 'AuthenticationError' });
    else next();
  };

  app.post('/api/method/upload_file', auth, multer({ storage: multer.memoryStorage() }).single('file'), (req, res) => {
    if (!req.file) {
      res.status(417).json({ exc_type: 'ValidationError', message: 'thiếu file' });
      return;
    }
    const file_name = req.file.originalname;
    files.push({ file_name, size: req.file.size, is_private: req.body?.is_private });
    res.json({ message: { name: nextName(), file_name, file_url: `/private/files/${encodeURIComponent(file_name)}` } });
  });

  app.get('/api/resource/:doctype', auth, (req, res) => {
    const list = docs.get(String(req.params.doctype));
    if (!list) { res.status(404).json({ exc_type: 'DoesNotExistError' }); return; }
    const filters = JSON.parse(String(req.query.filters ?? '[]')) as [string, string, unknown][];
    const data = list.filter((d) => filters.every(([f, op, v]) => op === '=' && d[f] === v)).map((d) => ({ name: d.name }));
    res.json({ data: data.slice(0, Number(req.query.limit_page_length) || 20) });
  });

  app.post('/api/resource/:doctype', auth, (req, res) => {
    const doctype = String(req.params.doctype);
    const list = docs.get(doctype);
    if (!list) { res.status(404).json({ exc_type: 'DoesNotExistError' }); return; }
    const missing = REQUIRED[doctype].filter((f) => !req.body?.[f]);
    if (missing.length) {
      res.status(417).json({ exc_type: 'MandatoryError', exception: `frappe.exceptions.MandatoryError: [${doctype}]: ${missing.join(', ')}` });
      return;
    }
    const code = req.body.custom_web_code;
    if (code && list.some((d) => d.custom_web_code === code)) {
      res.status(409).json({ exc_type: 'DuplicateEntryError' });
      return;
    }
    const doc: Doc = { ...req.body, doctype, name: nextName() };
    list.push(doc);
    res.json({ data: doc });
  });

  app.post('/api/method/:method', auth, (req, res) => {
    if (!METHODS.has(String(req.params.method))) {
      res.status(404).json({ exc_type: 'DoesNotExistError' });
      return;
    }
    const code = req.body?.web_code;
    if (typeof code !== 'string') {
      res.status(417).json({ exc_type: 'ValidationError', message: 'thiếu web_code' });
      return;
    }
    if (!seen.has(code)) seen.set(code, nextName());
    res.json({ message: { doctype: 'GIẢ LẬP', name: seen.get(code) } });
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.FAKE_ERP_PORT) || 8001;
  fakeErp().listen(port, () => console.log(`ERP giả lập: http://localhost:${port}`));
}
