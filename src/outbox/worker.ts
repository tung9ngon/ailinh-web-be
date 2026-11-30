import type { Db } from 'mongodb';
import { ErpError, OPERATIONS, pushToErp } from './erp.js';

/**
 * Worker outbox – plan BE mục 4. Lấy phiếu `erp.status = pending` đến hạn, đẩy ERP, ghi kết quả + `integration_logs`.
 * Thử lại: 1 lần đầu + N lần thử lại, độ trễ (phút) theo OUTBOX_RETRY_DELAYS_MIN.
 * Giá trị TẠM "1,5,15,60,240" (5 lần thử lại) – chờ chốt (plan BE mục 4).
 */
export const retryDelaysMin = () =>
  (process.env.OUTBOX_RETRY_DELAYS_MIN ?? '1,5,15,60,240').split(',').map(Number).filter((n) => n > 0);

const LEASE_MS = 5 * 60 * 1000; // giữ phiếu khi đang gửi để 2 worker không gửi trùng

export async function runOnce(db: Db, limit = 20): Promise<{ synced: number; retry: number; failed: number; skipped: number }> {
  const out = { synced: 0, retry: 0, failed: 0, skipped: 0 };
  const col = db.collection('requests');
  for (let i = 0; i < limit; i++) {
    const now = new Date();
    const r = await col.findOneAndUpdate(
      { 'erp.status': 'pending', 'erp.next_try_at': { $lte: now } },
      { $set: { 'erp.next_try_at': new Date(now.getTime() + LEASE_MS) } },
      { sort: { 'erp.next_try_at': 1 }, returnDocument: 'after' },
    );
    if (!r) break;

    const method = OPERATIONS[r.type];
    if (!method) {
      await col.updateOne({ _id: r._id }, { $set: { 'erp.status': 'skipped', 'erp.next_try_at': null, updated_at: now } });
      out.skipped++;
      continue;
    }

    const t0 = Date.now();
    try {
      const res = await pushToErp(db, r);
      await col.updateOne(
        { _id: r._id },
        { $set: { 'erp.status': 'synced', 'erp.doctype': res.doctype, 'erp.name': res.name, 'erp.synced_at': new Date(), 'erp.next_try_at': null, 'erp.last_error': null, updated_at: new Date() }, $inc: { 'erp.attempts': 1 } },
      );
      await log(db, method, r.code, res.httpStatus, Date.now() - t0, true, null);
      out.synced++;
    } catch (e) {
      const err = e instanceof ErpError ? e : new ErpError((e as Error).message, null);
      const attempts = (r.erp.attempts ?? 0) + 1;
      const delays = retryDelaysMin();
      const giveUp = attempts > delays.length;
      await col.updateOne(
        { _id: r._id },
        {
          $set: {
            'erp.status': giveUp ? 'failed' : 'pending',
            'erp.attempts': attempts,
            'erp.last_error': err.message.slice(0, 1000),
            'erp.next_try_at': giveUp ? null : new Date(Date.now() + delays[attempts - 1] * 60_000),
            updated_at: new Date(),
          },
        },
      );
      await log(db, method, r.code, err.httpStatus, Date.now() - t0, false, err.message.slice(0, 1000));
      if (giveUp) {
        // [thiếu: kênh báo cho Kinh doanh – Lark/email?] (plan BE mục 9 câu 4). Tạm ghi log máy chủ.
        console.warn(`[outbox] ${r.code} đẩy ERP thất bại sau ${attempts} lần: ${err.message}`);
        out.failed++;
      } else out.retry++;
    }
  }
  return out;
}

async function log(db: Db, operation: string, ref: string, http: number | null, ms: number, ok: boolean, error: string | null) {
  await db.collection('integration_logs').insertOne({
    source: 'erp', operation, request_ref: ref, http_status: http, duration_ms: ms, ok, error, created_at: new Date(),
  });
}
