import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { sendValidation } from '../lib/http.js';
import { normalizePhone } from '../lib/phone.js';
import { createRequest } from '../lib/requests.js';
import { limitContact, limitIp } from '../lib/rate-limit.js';
import { nameField, telField } from './fields.js';

/** Danh sách "Quý khách cần" – giống NEEDS trong lien-he.html và CALLBACK_NEEDS trong db/init-mongo.js. */
export const CALLBACK_NEEDS = ['Tư vấn vật liệu', 'Báo giá', 'Hẹn xem showroom', 'Hợp tác đại lý', 'Báo tin khai trương Hưng Yên'] as const;

const schema = z.object({
  name: nameField,
  tel: telField,
  need: z.enum(CALLBACK_NEEDS, { error: 'Vui lòng chọn nhu cầu trong danh sách' }),
});

export const lienHe = Router();

/** POST /api/lien-he/goi-lai – plan BE mục 3.2. Trả mã GL-…  */
lienHe.post('/goi-lai', limitIp, async (req, res) => {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const { name, tel, need } = parsed.data;
  if (!(await limitContact(res, 'goi-lai', normalizePhone(tel)!))) return;
  const id = await createRequest(await getDb(), req, {
    prefix: 'GL',
    type: 'callback',
    page: 'lien-he',
    contact: { name, phone: normalizePhone(tel)! },
    payload: { need },
  });
  res.status(201).json({ id });
});
