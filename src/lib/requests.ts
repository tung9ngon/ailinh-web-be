import { createHash } from 'node:crypto';
import type { Request } from 'express';
import type { Db } from 'mongodb';
import { nextCode } from './code.js';

type Prefix = 'GL' | 'MV' | 'TL' | 'SK' | 'UV';
type RequestType = 'callback' | 'sample_request' | 'clearance_hold' | 'event_registration' | 'job_application';

export type Contact = { name: string; phone: string; email?: string | null; org?: string | null; role?: string | null };

/**
 * Ghi một phiếu vào `requests` theo luồng outbox (plan BE mục 4): trạng thái `moi`, `erp.status = pending`
 * để worker đẩy sang ERP sau. Trả mã phiếu.
 */
export async function createRequest(
  db: Db,
  req: Request,
  p: { prefix: Prefix; type: RequestType; page: string; contact: Contact; payload: Record<string, unknown> },
): Promise<string> {
  const now = new Date();
  const code = await nextCode(db, p.prefix, now);
  const ip = req.ip ?? '';
  await db.collection('requests').insertOne({
    code,
    type: p.type,
    status: 'moi',
    contact: { email: null, org: null, role: null, ...p.contact },
    payload: p.payload,
    source: {
      page: p.page,
      ref: req.get('referer') ?? null,
      user_agent: req.get('user-agent') ?? null,
      ip_hash: ip ? createHash('sha256').update((process.env.IP_HASH_SALT ?? '') + ip).digest('hex') : null,
    },
    erp: { status: 'pending', doctype: null, name: null, attempts: 0, next_try_at: now, last_error: null, synced_at: null },
    retain_until: null, // [thiếu: chính sách lưu dữ liệu cá nhân]
    created_at: now,
    updated_at: now,
  });
  return code;
}
