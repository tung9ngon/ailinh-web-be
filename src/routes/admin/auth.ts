import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../../admin/audit.js';
import { ObjectId } from 'mongodb';
import { COOKIE, cookieOptions, dummyHash, loginBlocked, loginFailed, loginSucceeded, makeToken, readCookie, readToken, requireStaff, staffOf, verifyPassword } from '../../admin/auth.js';
import { getDb } from '../../db.js';
import { sendError, sendValidation } from '../../lib/http.js';

export const adminAuth = Router();

const loginSchema = z.object({
  email: z.string({ error: 'Vui lòng nhập email' }).trim().toLowerCase().min(3).max(200),
  password: z.string({ error: 'Vui lòng nhập mật khẩu' }).min(1, { error: 'Vui lòng nhập mật khẩu' }).max(200),
});

/** POST /api/quan-tri/dang-nhap */
adminAuth.post('/dang-nhap', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const { email, password } = parsed.data;
  const keys = [`e:${email}|${req.ip ?? ''}`, `ip:${req.ip ?? ''}`];
  if (loginBlocked(keys)) return sendError(res, 429, 'too_many_attempts', 'Đăng nhập sai nhiều lần. Vui lòng thử lại sau ít phút.');

  const col = (await getDb()).collection('staff_users');
  const u = await col.findOne({ email, status: 'active' });
  // không có tài khoản vẫn băm thử với mã giả: thời gian phản hồi như nhau
  if (!(await verifyPassword(password, u ? u.password_hash : await dummyHash())) || !u) {
    loginFailed(keys);
    return sendError(res, 401, 'invalid_credentials', 'Email hoặc mật khẩu chưa đúng');
  }
  loginSucceeded(keys);
  await col.updateOne({ _id: u._id }, { $set: { last_login_at: new Date() } });
  await audit(u._id, 'login', 'staff_users', u._id);
  res.cookie(COOKIE, makeToken(u._id.toHexString(), u.session_ver ?? 0), cookieOptions());
  res.json({ email: u.email, name: u.name, roles: u.roles });
});

/** POST /api/quan-tri/dang-xuat */
adminAuth.post('/dang-xuat', async (req, res) => {
  // huỷ phiên phía máy chủ: cookie cũ (kể cả bản bị lộ) không dùng lại được
  const t = readToken(readCookie(req, COOKIE));
  if (t && ObjectId.isValid(t.uid)) {
    await (await getDb()).collection('staff_users').updateOne({ _id: new ObjectId(t.uid), session_ver: t.v === 0 ? { $in: [0, null] } : t.v }, { $inc: { session_ver: 1 } });
  }
  const { maxAge: _m, ...opt } = cookieOptions();
  res.clearCookie(COOKIE, opt);
  res.json({ ok: true });
});

/** GET /api/quan-tri/toi – nhân viên đang đăng nhập */
adminAuth.get('/toi', requireStaff(), (_req, res) => {
  const s = staffOf(res);
  res.json({ id: s._id.toHexString(), email: s.email, name: s.name, roles: s.roles });
});
