import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb } from '../db.js';
import { sendError } from './http.js';

/*
 * Giới hạn tần suất cho form công khai (plan BE mục 6, GĐ B6). Chốt TẠM 24/11/2026, chỉnh qua env:
 * - Theo IP, chung cho cả 5 form: RATE_IP_MAX phiếu / RATE_IP_WINDOW_MIN phút (TẠM 10 / 15).
 * - Theo SĐT (bản tin: SĐT hoặc email), riêng từng loại form: RATE_TEL_MAX / RATE_TEL_WINDOW_MIN (TẠM 3 / 60).
 * Đếm theo cửa sổ cố định trong collection `rate_limits` (TTL tự xoá) để nhiều tiến trình BE dùng chung.
 * Khoá lưu dạng băm, không lưu IP/SĐT thô.
 */
const n = (v: string | undefined, d: number) => (Number(v) > 0 ? Number(v) : d);
const ipRule = () => ({ max: n(process.env.RATE_IP_MAX, 10), ms: n(process.env.RATE_IP_WINDOW_MIN, 15) * 60_000 });
const telRule = () => ({ max: n(process.env.RATE_TEL_MAX, 3), ms: n(process.env.RATE_TEL_WINDOW_MIN, 60) * 60_000 });

const hashKey = (s: string) => createHash('sha256').update((process.env.IP_HASH_SALT ?? '') + s).digest('hex');

/** Tăng bộ đếm của `key`; trả số giây phải chờ nếu đã vượt `max` trong cửa sổ, 0 nếu còn được gửi. */
async function hit(key: string, max: number, ms: number): Promise<number> {
  const col = (await getDb()).collection<{ _id: string; count: number; expire_at: Date }>('rate_limits');
  const now = new Date();
  const fresh = { $or: [{ $eq: [{ $type: '$expire_at' }, 'missing'] }, { $lte: ['$expire_at', now] }] };
  const update = [
    { $set: { count: { $cond: [fresh, 1, { $add: ['$count', 1] }] }, expire_at: { $cond: [fresh, new Date(now.getTime() + ms), '$expire_at'] } } },
  ];
  const run = () => col.findOneAndUpdate({ _id: hashKey(key) }, update, { upsert: true, returnDocument: 'after' });
  // hai request cùng lúc cùng tạo khoá mới → một bên trùng khoá, chạy lại là thành cập nhật
  const doc = await run().catch((e) => (e?.code === 11000 ? run() : Promise.reject(e)));
  return doc && doc.count > max ? Math.max(1, Math.ceil((doc.expire_at.getTime() - now.getTime()) / 1000)) : 0;
}

function tooMany(res: Response, wait: number) {
  res.set('retry-after', String(wait));
  sendError(res, 429, 'too_many_requests', 'Quý khách gửi quá nhiều lần, vui lòng thử lại sau ít phút');
}

/** Middleware: giới hạn theo IP, đặt trước khi đọc dữ liệu (kể cả file CV). */
export async function limitIp(req: Request, res: Response, next: NextFunction) {
  if (!req.ip) return next();
  const { max, ms } = ipRule();
  const wait = await hit(`ip:${req.ip}`, max, ms);
  if (wait) return tooMany(res, wait);
  next();
}

/** Giới hạn theo SĐT/email cho một loại form. Trả false (đã gửi 429) nếu vượt ngưỡng. */
export async function limitContact(res: Response, form: string, contact: string): Promise<boolean> {
  const { max, ms } = telRule();
  const wait = await hit(`c:${form}:${contact}`, max, ms);
  if (wait) tooMany(res, wait);
  return !wait;
}
