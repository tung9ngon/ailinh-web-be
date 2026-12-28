import { z } from 'zod';

/** Ảnh trong site: chỉ đường dẫn nội bộ /img/… (ảnh có sẵn) hoặc /uploads/… (ảnh tải lên) – không nhận URL ngoài. */
export const sitePath = z.string().trim().regex(/^\/(img|uploads)\/[A-Za-z0-9._/-]+$/, { error: 'Ảnh phải là /img/… hoặc /uploads/…' });

export const image = z.object({ src: sitePath, alt: z.string().trim().max(300).default(''), focal: z.string().trim().max(30).optional() });

const seoText = (max: number) => z.string().trim().max(max, { error: `Tối đa ${max} ký tự` }).nullable().default(null);

/** SEO của trang và bài viết. Ô bỏ trống không lưu (DB chỉ nhận chuỗi) → FE dùng giá trị mặc định. */
export const seo = z
  .object({ title: seoText(70), description: seoText(170), og_image: sitePath.nullable().default(null) })
  .nullable()
  .default(null)
  .transform((v) => Object.fromEntries(Object.entries(v ?? {}).filter(([, x]) => x)));

/** Ngày giờ ISO 8601 (có múi giờ) hoặc null */
export const isoDate = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)) && /[zZ]|[+-]\d{2}:?\d{2}$/.test(v), { error: 'Ngày giờ phải có múi giờ, vd 2026-11-28T09:00:00+07:00' })
  .transform((v) => new Date(v));

export const slug = z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, { error: 'Đường dẫn chỉ gồm chữ thường không dấu, số và dấu gạch ngang' }).max(120);
