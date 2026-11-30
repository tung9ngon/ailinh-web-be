import { createReadStream } from 'node:fs';
import ExcelJS from 'exceljs';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { ObjectId, type Document } from 'mongodb';
import { z } from 'zod';
import { audit } from '../../admin/audit.js';
import { hasRole, requireStaff, staffOf, type Staff } from '../../admin/auth.js';
import { getDb } from '../../db.js';
import { sendError, sendValidation } from '../../lib/http.js';
import { normalizePhone } from '../../lib/phone.js';
import { escapeRegex } from '../../lib/text.js';

/** Hộp thư phiếu – plan BE mục 3.4: sales xem phiếu khách, hr xem ứng tuyển, admin xem tất cả. */
export const adminRequests = Router();
adminRequests.use(requireStaff('sales', 'hr'));

const TYPES_BY_ROLE = {
  sales: ['callback', 'sample_request', 'clearance_hold', 'event_registration'],
  hr: ['job_application'],
} as const;
const ALL_TYPES = [...TYPES_BY_ROLE.sales, ...TYPES_BY_ROLE.hr];
const STATUSES = ['moi', 'dang_xu_ly', 'da_lien_he', 'hoan_tat', 'huy', 'spam'] as const;

export function allowedTypes(s: Staff): string[] {
  if (s.roles.includes('admin')) return [...ALL_TYPES];
  return [...(s.roles.includes('sales') ? TYPES_BY_ROLE.sales : []), ...(s.roles.includes('hr') ? TYPES_BY_ROLE.hr : [])];
}

const HIDE = { 'source.ip_hash': 0 } as const;

/** Thêm tên nhân viên cho assignee_id và notes[].by */
async function withNames(docs: Document[]): Promise<Document[]> {
  const ids = new Set<string>();
  for (const d of docs) {
    if (d.assignee_id) ids.add(String(d.assignee_id));
    for (const n of d.notes ?? []) ids.add(String(n.by));
  }
  const staff = ids.size
    ? await (await getDb()).collection('staff_users').find({ _id: { $in: [...ids].map((i) => new ObjectId(i)) } }, { projection: { name: 1 } }).toArray()
    : [];
  const name = new Map(staff.map((s) => [String(s._id), s.name as string]));
  return docs.map((d) => ({
    ...d,
    assignee_name: d.assignee_id ? name.get(String(d.assignee_id)) ?? null : null,
    notes: (d.notes ?? []).map((n: Document) => ({ ...n, by_name: name.get(String(n.by)) ?? null })),
  }));
}

/** GET /api/quan-tri/phieu?type=&status=&erp=&q=&page=&limit= */
adminRequests.get('/', async (req, res) => {
  const s = staffOf(res);
  const allowed = allowedTypes(s);
  const filter = buildFilter(req.query as Record<string, unknown>, s);
  if (!filter) return sendError(res, 403, 'forbidden', 'Tài khoản không xem được loại phiếu này');
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const col = (await getDb()).collection('requests');
  const [items, total] = await Promise.all([
    col.find(filter, { projection: { ...HIDE, notes: 0 } }).sort({ created_at: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    col.countDocuments(filter),
  ]);
  res.json({ items: await withNames(items), page, limit, total, types: allowed });
});

/** Bộ lọc dùng chung cho danh sách và xuất Excel. null = loại phiếu không được phép. */
function buildFilter(query: Record<string, unknown>, s: Staff): Record<string, unknown> | null {
  const allowed = allowedTypes(s);
  const q = (k: string) => (typeof query[k] === 'string' ? (query[k] as string).trim() : '');
  const filter: Record<string, unknown> = { type: { $in: allowed } };
  if (q('type')) {
    if (!allowed.includes(q('type'))) return null;
    filter.type = q('type');
  }
  if (q('status')) filter.status = q('status');
  if (q('erp')) filter['erp.status'] = q('erp');
  if (q('assignee') === 'me') filter.assignee_id = s._id;
  const text = q('q').slice(0, 100);
  if (text) {
    const phone = normalizePhone(text);
    filter.$or = [
      { code: text.toUpperCase() },
      ...(phone ? [{ 'contact.phone': phone }] : []),
      { 'contact.name': { $regex: escapeRegex(text), $options: 'i' } },
    ];
  }
  return filter;
}

const TYPE_LABEL: Record<string, string> = {
  callback: 'Gọi lại', sample_request: 'Mẫu vật', clearance_hold: 'Đặt giữ thanh lý', event_registration: 'Đăng ký sự kiện', job_application: 'Ứng tuyển',
};
const STATUS_LABEL: Record<string, string> = { moi: 'Mới', dang_xu_ly: 'Đang xử lý', da_lien_he: 'Đã liên hệ', hoan_tat: 'Hoàn tất', huy: 'Huỷ', spam: 'Spam' };
const ERP_LABEL: Record<string, string> = { pending: 'Chờ đẩy', synced: 'Đã vào ERP', failed: 'Lỗi', skipped: 'Bỏ qua' };
const RECV_LABEL: Record<string, string> = { showroom_bn: 'Showroom Bắc Ninh', kho_thuong_tin: 'Tổng kho Thường Tín', cong_trinh: 'Gửi đến công trình' };
const vnTime = (d: Date) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(d);

/** Tóm tắt nội dung phiếu cho một ô Excel */
function summary(r: Document): string {
  const p = r.payload ?? {};
  switch (r.type) {
    case 'callback': return `Cần: ${p.need}`;
    case 'sample_request':
      return `${RECV_LABEL[p.recv] ?? p.recv}${p.address ? ` (${p.address})` : ''}; mẫu: ${(p.items ?? []).map((i: Document) => `${i.code}×${i.qty}`).join(', ')}`;
    case 'event_registration': return `Sự kiện ${p.article_slug}; ${p.attendees} người`;
    case 'job_application': return `Vị trí: ${p.position}; nơi làm: ${p.location}${p.cv ? '; có CV' : ''}`;
    case 'clearance_hold': return (p.lines ?? []).map((l: Document) => `${l.item_code}×${l.qty}`).join(', ');
    default: return '';
  }
}

const EXPORT_MAX = Number(process.env.EXPORT_MAX_ROWS) || 5000; // TẠM: số dòng tối đa mỗi lần xuất

/** GET /api/quan-tri/phieu/xuat?…(cùng bộ lọc danh sách) – file .xlsx, đúng quyền người xuất, ghi nhật ký */
adminRequests.get('/xuat', async (req, res) => {
  const s = staffOf(res);
  const filter = buildFilter(req.query as Record<string, unknown>, s);
  if (!filter) return sendError(res, 403, 'forbidden', 'Tài khoản không xem được loại phiếu này');
  const docs = await (await getDb()).collection('requests').find(filter, { projection: HIDE }).sort({ created_at: -1 }).limit(EXPORT_MAX + 1).toArray();
  if (docs.length > EXPORT_MAX) return sendError(res, 400, 'too_many', `Quá ${EXPORT_MAX} phiếu – thu hẹp bộ lọc rồi xuất lại`);
  const named = await withNames(docs);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Phiếu');
  ws.columns = [
    { header: 'Mã phiếu', key: 'code', width: 18 },
    { header: 'Loại', key: 'type', width: 16 },
    { header: 'Thời gian', key: 'at', width: 18 },
    { header: 'Khách', key: 'name', width: 24 },
    { header: 'Số điện thoại', key: 'phone', width: 14 },
    { header: 'Đơn vị', key: 'org', width: 20 },
    { header: 'Nội dung', key: 'summary', width: 50 },
    { header: 'Trạng thái', key: 'status', width: 13 },
    { header: 'Phụ trách', key: 'assignee', width: 20 },
    { header: 'ERP', key: 'erp', width: 12 },
    { header: 'Mã chứng từ ERP', key: 'erp_name', width: 20 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  for (const r of named) {
    ws.addRow({
      code: r.code, type: TYPE_LABEL[r.type] ?? r.type, at: vnTime(r.created_at), name: r.contact?.name,
      phone: r.contact?.phone, org: r.contact?.org ?? '', summary: summary(r), status: STATUS_LABEL[r.status] ?? r.status,
      assignee: r.assignee_name ?? '', erp: ERP_LABEL[r.erp?.status] ?? r.erp?.status, erp_name: r.erp?.name ?? '',
    });
  }
  ws.getColumn('phone').numFmt = '@'; // giữ số 0 đầu
  await audit(s._id, 'export', 'requests', null, { rows: named.length, filter: req.query });
  const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  res.set({
    'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'content-disposition': `attachment; filename="phieu-${stamp}.xlsx"`,
  });
  res.send(Buffer.from(await wb.xlsx.writeBuffer()));
});

async function loadAllowed(code: string, s: Staff) {
  const doc = await (await getDb()).collection('requests').findOne({ code }, { projection: HIDE });
  return doc && allowedTypes(s).includes(doc.type) ? doc : null;
}

/** GET /api/quan-tri/phieu/:code */
adminRequests.get('/:code', async (req, res) => {
  const doc = await loadAllowed(req.params.code, staffOf(res));
  if (!doc) return sendError(res, 404, 'not_found', 'Không tìm thấy phiếu');
  res.json((await withNames([doc]))[0]);
});

const patchSchema = z.object({
  status: z.enum(STATUSES).optional(),
  assignee: z.union([z.literal('me'), z.null(), z.string().regex(/^[a-f0-9]{24}$/)]).optional(),
});

/** PATCH /api/quan-tri/phieu/:code – đổi trạng thái, nhận việc / giao việc */
adminRequests.patch('/:code', async (req, res) => {
  const s = staffOf(res);
  const doc = await loadAllowed(req.params.code, s);
  if (!doc) return sendError(res, 404, 'not_found', 'Không tìm thấy phiếu');
  const parsed = patchSchema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  const set: Record<string, unknown> = { updated_at: new Date() };
  if (d.status) set.status = d.status;
  if (d.assignee !== undefined) {
    if (d.assignee === null) set.assignee_id = null;
    else {
      const id = d.assignee === 'me' ? s._id : new ObjectId(d.assignee);
      const u = await (await getDb()).collection('staff_users').findOne({ _id: id, status: 'active' });
      if (!u) return sendError(res, 400, 'validation', 'Nhân viên không tồn tại hoặc đã khoá', { assignee: 'Nhân viên không hợp lệ' });
      set.assignee_id = id;
    }
  }
  await (await getDb()).collection('requests').updateOne({ _id: doc._id }, { $set: set });
  await audit(s._id, 'update', 'requests', doc.code, { status: d.status, assignee: d.assignee });
  res.json({ ok: true });
});

/** POST /api/quan-tri/phieu/:code/ghi-chu {text} */
adminRequests.post('/:code/ghi-chu', async (req, res) => {
  const s = staffOf(res);
  const doc = await loadAllowed(req.params.code, s);
  if (!doc) return sendError(res, 404, 'not_found', 'Không tìm thấy phiếu');
  const parsed = z.object({ text: z.string().trim().min(1, { error: 'Nhập nội dung ghi chú' }).max(2000) }).safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const note = { by: s._id, at: new Date(), text: parsed.data.text };
  await (await getDb()).collection('requests').updateOne({ _id: doc._id }, { $push: { notes: note } as never, $set: { updated_at: new Date() } });
  await audit(s._id, 'update', 'requests', doc.code, { note: true });
  res.status(201).json({ ok: true });
});

/** POST /api/quan-tri/phieu/:code/day-lai-erp – đưa phiếu thất bại về hàng chờ, thử lại đủ vòng */
adminRequests.post('/:code/day-lai-erp', async (req, res) => {
  const s = staffOf(res);
  const doc = await loadAllowed(req.params.code, s);
  if (!doc) return sendError(res, 404, 'not_found', 'Không tìm thấy phiếu');
  if (doc.erp?.status !== 'failed') return sendError(res, 409, 'not_failed', 'Chỉ đẩy lại phiếu đang ở trạng thái thất bại');
  await (await getDb()).collection('requests').updateOne(
    { _id: doc._id },
    { $set: { 'erp.status': 'pending', 'erp.attempts': 0, 'erp.next_try_at': new Date(), updated_at: new Date() } },
  );
  await audit(s._id, 'update', 'requests', doc.code, { erp: 'đẩy lại' });
  res.json({ ok: true });
});

/** GET /api/quan-tri/phieu/:code/cv – tải CV (hr, admin) */
adminRequests.get('/:code/cv', async (req, res) => {
  const s = staffOf(res);
  if (!hasRole(s, 'hr')) return sendError(res, 403, 'forbidden', 'Tài khoản không có quyền tải CV');
  const doc = await loadAllowed(req.params.code, s);
  const cv = doc?.type === 'job_application' ? doc.payload?.cv : null;
  if (!cv) return sendError(res, 404, 'not_found', 'Phiếu không có CV');
  const dir = process.env.CV_DIR ?? path.resolve('storage/cv');
  const file = path.join(dir, path.basename(cv.storage_key));
  try {
    await access(file);
  } catch {
    return sendError(res, 404, 'not_found', 'Không tìm thấy file CV');
  }
  await audit(s._id, 'export', 'requests', doc!.code, { cv: true });
  res.set({
    'content-type': cv.mime,
    // đuôi lấy từ storage_key (đã kiểm theo byte đầu file), không tin đuôi trong tên do người nộp đặt
    'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.parse(cv.filename).name + path.extname(cv.storage_key))}`,
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-store',
  });
  createReadStream(file).pipe(res);
});
