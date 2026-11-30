import { z } from 'zod';
import { normalizePhone } from '../lib/phone.js';

/** Trường dùng chung cho các form công khai. */
export const nameField = z
  .string({ error: 'Vui lòng nhập họ và tên' })
  .trim()
  .min(2, { error: 'Họ và tên tối thiểu 2 ký tự' })
  .max(100);

export const telField = z
  .string({ error: 'Vui lòng nhập số điện thoại' })
  .max(20)
  .refine((v) => normalizePhone(v) !== null, { error: 'Số điện thoại cần 10 số, bắt đầu bằng 0' });

/** Chuỗi tuỳ chọn: rỗng → null. */
export const optText = (max: number) =>
  z.string().trim().max(max).optional().transform((v) => (v ? v : null));
