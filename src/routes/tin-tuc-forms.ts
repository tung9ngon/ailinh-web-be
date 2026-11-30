import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { sendError, sendValidation } from '../lib/http.js';
import { normalizePhone } from '../lib/phone.js';
import { createRequest } from '../lib/requests.js';
import { limitContact, limitIp } from '../lib/rate-limit.js';
import { nameField, optText, telField } from './fields.js';

export const tinTucForms = Router();

const regSchema = z.object({
  slug: z.string().trim().min(1).max(200),
  name: nameField,
  tel: telField,
  n: z.number().int().min(1, { error: 'Từ 1 đến 20 người' }).max(20, { error: 'Từ 1 đến 20 người' }),
});

/** POST /api/tin-tuc/dang-ky – đăng ký sự kiện. Bài phải là sự kiện đã đăng, chưa kết thúc, còn mở đăng ký. Trả SK-… */
tinTucForms.post('/dang-ky', limitIp, async (req, res) => {
  const parsed = regSchema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  if (!(await limitContact(res, 'su-kien', normalizePhone(d.tel)!))) return;
  const db = await getDb();
  const now = new Date();
  const a = await db.collection('articles').findOne({ slug: d.slug, category: 'su-kien', status: 'published' });
  if (!a?.event) return sendError(res, 404, 'not_found', 'Không tìm thấy sự kiện');
  const ends: Date = a.event.end ?? a.event.start;
  if (ends <= now || a.event.registration_open === false) {
    return sendError(res, 409, 'event_closed', 'Sự kiện đã kết thúc hoặc đã đóng đăng ký');
  }
  const id = await createRequest(db, req, {
    prefix: 'SK',
    type: 'event_registration',
    page: 'tin-tuc',
    contact: { name: d.name, phone: normalizePhone(d.tel)! },
    payload: { article_id: a._id, article_slug: d.slug, attendees: d.n },
  });
  res.status(201).json({ id });
});

const TOPICS = ['su-kien', 'khuyen-mai', 'cam-nang', 'tin-ai-linh'] as const;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const nlSchema = z.object({
  name: optText(100),
  contact: z
    .string({ error: 'Vui lòng nhập email hoặc số điện thoại' })
    .trim()
    .max(200)
    .refine((v) => EMAIL.test(v) || normalizePhone(v) !== null, { error: 'Email hoặc số điện thoại chưa đúng' }),
  topics: z.array(z.enum(TOPICS), { error: 'Chủ đề chưa hợp lệ' }).max(TOPICS.length).default([]),
});

/** POST /api/tin-tuc/ban-tin – nhận bản tin. Không đẩy ERP, lưu `newsletter_subscribers` (gửi lại thì cập nhật). */
tinTucForms.post('/ban-tin', limitIp, async (req, res) => {
  const parsed = nlSchema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  const isEmail = EMAIL.test(d.contact);
  const contact = isEmail ? d.contact.toLowerCase() : normalizePhone(d.contact)!;
  if (!(await limitContact(res, 'ban-tin', contact))) return;
  const now = new Date();
  const col = (await getDb()).collection('newsletter_subscribers');
  // Người đã huỷ: không tự bật lại vì ai cũng nhập được SĐT/email của người khác. Chỉ ghi nhận để nhân viên
  // xác nhận với chủ liên hệ. Trả cùng kết quả như đăng ký mới để không lộ trạng thái.
  if ((await col.findOne({ contact }, { projection: { status: 1 } }))?.status === 'unsubscribed') {
    await col.updateOne({ contact, status: 'unsubscribed' }, { $set: { resubscribe_requested_at: now, updated_at: now } });
    return res.status(201).json({ ok: true });
  }
  await col.updateOne(
    { contact },
    {
      $set: { contact_type: isEmail ? 'email' : 'phone', name: d.name, topics: [...new Set(d.topics)], status: 'subscribed', unsubscribed_at: null, updated_at: now },
      $setOnInsert: { contact, created_at: now },
    },
    { upsert: true },
  );
  res.status(201).json({ ok: true });
});
