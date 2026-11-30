import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { sendValidation } from '../lib/http.js';
import { normalizePhone } from '../lib/phone.js';
import { createRequest } from '../lib/requests.js';
import { limitContact, limitIp } from '../lib/rate-limit.js';
import { todayVN } from '../lib/text.js';
import { nameField, optText, telField } from './fields.js';

// Danh mục theo prototype dang-ky-mau-vat.html
const ROLES = ['Đại lý', 'Xưởng sản xuất', 'Kiến trúc sư', 'Nhà thầu'] as const;
const RECV = { sr: 'showroom_bn', kho: 'kho_thuong_tin', ct: 'cong_trinh' } as const; // mã prototype → mã DB
const MAX = 20; // số mẫu tối đa / phiếu

const schema = z
  .object({
    tel: telField,
    name: nameField,
    org: optText(200),
    role: z.enum(ROLES, { error: 'Vui lòng chọn vai trò' }),
    recv: z.enum(['sr', 'kho', 'ct'], { error: 'Vui lòng chọn nơi nhận' }),
    addr: optText(300),
    date: z
      .string()
      .optional()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v > todayVN()), { error: 'Ngày nhận phải từ ngày mai' }),
    note: optText(1000),
    items: z
      .array(
        z.object({
          code: z.string().trim().min(1).max(30),
          kind: z.enum(['chip', 'tam', 'cat']),
          qty: z.number().int().min(1).max(10),
        }),
        { error: 'Danh sách mẫu chưa hợp lệ' },
      )
      .min(1, { error: 'Chọn ít nhất 1 mẫu' })
      .max(MAX, { error: `Tối đa ${MAX} dòng mẫu` })
      .refine((a) => a.reduce((s, i) => s + i.qty, 0) <= MAX, { error: `Tổng số mẫu tối đa ${MAX}/phiếu` }),
  })
  .refine((d) => d.recv !== 'ct' || (d.addr?.length ?? 0) >= 6, { path: ['addr'], error: 'Vui lòng nhập địa chỉ công trình (tối thiểu 6 ký tự)' });

export const mauVat = Router();

/** POST /api/mau-vat/dang-ky – plan BE mục 3.2. Trả mã MV-… */
mauVat.post('/dang-ky', limitIp, async (req, res) => {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  if (!(await limitContact(res, 'mau-vat', normalizePhone(d.tel)!))) return;
  const id = await createRequest(await getDb(), req, {
    prefix: 'MV',
    type: 'sample_request',
    page: 'dang-ky-mau-vat',
    contact: { name: d.name, phone: normalizePhone(d.tel)!, org: d.org, role: d.role },
    payload: {
      role: d.role,
      recv: RECV[d.recv],
      address: d.recv === 'ct' ? d.addr : null,
      date_needed: d.date ? new Date(`${d.date}T00:00:00+07:00`) : null,
      note: d.note,
      items: d.items,
    },
  });
  res.status(201).json({ id });
});
