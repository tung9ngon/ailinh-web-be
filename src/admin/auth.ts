import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { getDb } from '../db.js';
import { sendError } from '../lib/http.js';

/*
 * Đăng nhập nhân viên trang quản trị: email + mật khẩu (chốt 23/11/2026).
 * - Mật khẩu băm scrypt (thư viện chuẩn Node), lưu `staff_users.password_hash` dạng `scrypt$<salt>$<hash>`.
 * - Phiên: cookie httpOnly, SameSite=Strict, chứa {uid, exp} ký HMAC bằng SESSION_SECRET. Mỗi request đọc lại
 *   tài khoản trong DB nên khoá tài khoản / đổi vai trò có hiệu lực ngay.
 * - Token mang `v` = `staff_users.session_ver`; đăng xuất hoặc đổi mật khẩu tăng số này → mọi phiên cũ hết hiệu lực
 *   (đăng xuất ở một máy là đăng xuất mọi máy của tài khoản đó).
 */
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export type Role = 'admin' | 'editor' | 'sales' | 'hr';
export type Staff = { _id: ObjectId; email: string; name: string; roles: Role[] };

export const COOKIE = 'al_admin';
const SESSION_HOURS = Number(process.env.SESSION_HOURS) || 12; // TẠM: thời hạn phiên, chờ chốt
const DEV_SECRET = randomBytes(32).toString('hex');

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === 'production') throw new Error('Thiếu SESSION_SECRET (≥ 32 ký tự)');
  return DEV_SECRET; // dev: phiên mất khi khởi động lại BE
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

/** Băm giả để email không tồn tại cũng mất thời gian như email thật (không lộ email nhân viên qua thời gian phản hồi). */
let dummy: Promise<string> | null = null;
export const dummyHash = () => (dummy ??= hashPassword(randomBytes(16).toString('hex')));

export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  const [alg, salt, hash] = (stored ?? '').split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

const b64 = (s: string) => Buffer.from(s).toString('base64url');
const sign = (data: string) => createHmac('sha256', secret()).update(data).digest('base64url');

export function makeToken(uid: string, ver = 0, now = Date.now()): string {
  const body = b64(JSON.stringify({ uid, v: ver, exp: now + SESSION_HOURS * 3600_000 }));
  return `${body}.${sign(body)}`;
}

export function readToken(token: string | undefined, now = Date.now()): { uid: string; v: number } | null {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const { uid, v, exp } = JSON.parse(Buffer.from(body, 'base64url').toString());
    return typeof uid === 'string' && typeof exp === 'number' && exp > now ? { uid, v: typeof v === 'number' ? v : 0 } : null;
  } catch {
    return null;
  }
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/api/quan-tri',
    maxAge: SESSION_HOURS * 3600_000,
  };
}

export const readCookie = (req: Request, name: string) =>
  new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.get('cookie') ?? '')?.[1];

/** Bắt buộc đăng nhập; `roles` rỗng = mọi vai trò. admin luôn qua. Gắn nhân viên vào res.locals.staff. */
export function requireStaff(...roles: Role[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const t = readToken(readCookie(req, COOKIE));
    if (!t || !ObjectId.isValid(t.uid)) return sendError(res, 401, 'unauthenticated', 'Vui lòng đăng nhập');
    const u = await (await getDb())
      .collection('staff_users')
      .findOne({ _id: new ObjectId(t.uid), status: 'active' }, { projection: { email: 1, name: 1, roles: 1, session_ver: 1 } });
    if (!u || (u.session_ver ?? 0) !== t.v) return sendError(res, 401, 'unauthenticated', 'Vui lòng đăng nhập');
    const { session_ver: _v, ...staff } = u as unknown as Staff & { session_ver?: number };
    if (roles.length && !staff.roles.includes('admin') && !roles.some((r) => staff.roles.includes(r))) {
      return sendError(res, 403, 'forbidden', 'Tài khoản không có quyền với mục này');
    }
    res.locals.staff = staff;
    next();
  };
}

export const staffOf = (res: Response) => res.locals.staff as Staff;
export const hasRole = (s: Staff, ...roles: Role[]) => s.roles.includes('admin') || roles.some((r) => s.roles.includes(r));

/*
 * Chặn dò mật khẩu trong LOGIN_WINDOW_MIN phút: sai LOGIN_MAX_FAILS lần với một email từ cùng một IP, hoặc
 * LOGIN_MAX_FAILS_IP lần từ một IP, thì khoá tạm. Đếm email theo cặp email+IP để người ngoài không giữ khoá
 * tài khoản nhân viên được (24/11/2026). Ngưỡng IP cao hơn vì cả văn phòng có thể dùng chung một IP.
 * TẠM: 5 lần/email+IP, 20 lần/IP, 15 phút – chờ chốt. Lưu trong bộ nhớ tiến trình – đủ cho 1 máy chủ BE.
 * Khoá: 'e:<email>|<ip>' và 'ip:<ip>'.
 */
const fails = new Map<string, number[]>();
const maxFails = (key: string) =>
  key.startsWith('ip:') ? Number(process.env.LOGIN_MAX_FAILS_IP) || 20 : Number(process.env.LOGIN_MAX_FAILS) || 5;
const windowMs = () => (Number(process.env.LOGIN_WINDOW_MIN) || 15) * 60_000;

// dọn khoá đã hết hạn để bộ nhớ không phình khi bị thử hàng loạt email ngẫu nhiên
setInterval(() => {
  const now = Date.now();
  for (const [k, ts] of fails) if (!ts.some((t) => now - t < windowMs())) fails.delete(k);
}, 60_000).unref();

export function loginBlocked(keys: string[], now = Date.now()): boolean {
  return keys.some((k) => (fails.get(k) ?? []).filter((t) => now - t < windowMs()).length >= maxFails(k));
}
export function loginFailed(keys: string[], now = Date.now()) {
  for (const k of keys) fails.set(k, [...(fails.get(k) ?? []).filter((t) => now - t < windowMs()), now]);
}
export function loginSucceeded(keys: string[]) {
  for (const k of keys) if (k.startsWith('e:')) fails.delete(k); // không xoá đếm theo IP: tránh đăng nhập đúng một tài khoản để dò tiếp
}
