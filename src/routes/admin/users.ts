import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { audit } from '../../admin/audit.js';
import { hashPassword, requireStaff, staffOf } from '../../admin/auth.js';
import { getDb } from '../../db.js';
import { sendError, sendValidation } from '../../lib/http.js';

/** Quản lý tài khoản nhân viên – chỉ admin (plan BE mục 3.4). */
export const adminUsers = Router();
adminUsers.use(requireStaff('admin'));

const ROLES = ['admin', 'editor', 'sales', 'hr'] as const;
// TẠM: mật khẩu tối thiểu 10 ký tự – chờ chốt chính sách
const password = z.string().min(10, { error: 'Mật khẩu tối thiểu 10 ký tự' }).max(200);
const roles = z.array(z.enum(ROLES)).min(1, { error: 'Chọn ít nhất 1 vai trò' });
const HIDE = { projection: { password_hash: 0 } };

adminUsers.get('/', async (_req, res) => {
  const items = await (await getDb()).collection('staff_users').find({}, HIDE).sort({ name: 1 }).toArray();
  res.json({ items });
});

const createSchema = z.object({
  email: z.string().trim().toLowerCase().regex(/^[^@\s]+@[^@\s]+$/, { error: 'Email chưa đúng' }),
  name: z.string().trim().min(2).max(100),
  roles,
  password,
});

adminUsers.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  const col = (await getDb()).collection('staff_users');
  if (await col.findOne({ email: d.email })) return sendError(res, 409, 'duplicate', 'Email đã có tài khoản', { email: 'Email đã có tài khoản' });
  const now = new Date();
  const r = await col.insertOne({
    email: d.email, name: d.name, roles: [...new Set(d.roles)], status: 'active',
    password_hash: await hashPassword(d.password), last_login_at: null, created_at: now, updated_at: now,
  });
  await audit(staffOf(res)._id, 'create', 'staff_users', r.insertedId, { email: d.email, roles: d.roles });
  res.status(201).json({ id: r.insertedId.toHexString() });
});

const patchSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  roles: roles.optional(),
  status: z.enum(['active', 'disabled']).optional(),
  password: password.optional(),
});

adminUsers.patch('/:id', async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) return sendError(res, 404, 'not_found', 'Không tìm thấy tài khoản');
  const parsed = patchSchema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  const _id = new ObjectId(req.params.id);
  const col = (await getDb()).collection('staff_users');
  const u = await col.findOne({ _id });
  if (!u) return sendError(res, 404, 'not_found', 'Không tìm thấy tài khoản');

  // Không để hệ thống mất admin cuối cùng
  const losesAdmin = u.roles.includes('admin') && u.status === 'active' && (d.status === 'disabled' || (d.roles && !d.roles.includes('admin')));
  if (losesAdmin && (await col.countDocuments({ roles: 'admin', status: 'active', _id: { $ne: _id } })) === 0) {
    return sendError(res, 409, 'last_admin', 'Phải còn ít nhất 1 tài khoản admin đang hoạt động');
  }
  const set: Record<string, unknown> = { updated_at: new Date() };
  if (d.name) set.name = d.name;
  if (d.roles) set.roles = [...new Set(d.roles)];
  if (d.status) set.status = d.status;
  if (d.password) set.password_hash = await hashPassword(d.password);
  // đổi mật khẩu → mọi phiên đang mở của tài khoản này hết hiệu lực
  await col.updateOne({ _id }, d.password ? { $set: set, $inc: { session_ver: 1 } } : { $set: set });
  const { password: pw, ...changes } = d;
  await audit(staffOf(res)._id, 'update', 'staff_users', _id, { ...changes, ...(pw ? { password: 'đổi' } : {}) });
  res.json({ ok: true });
});
