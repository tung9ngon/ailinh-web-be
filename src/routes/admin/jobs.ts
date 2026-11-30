import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../../admin/audit.js';
import { requireStaff, staffOf } from '../../admin/auth.js';
import { revalidate } from '../../admin/revalidate.js';
import { getDb } from '../../db.js';
import { sendError, sendValidation } from '../../lib/http.js';
import { image, isoDate, slug } from './content-fields.js';

/** Vị trí tuyển dụng – hr, admin (plan BE mục 3.4). Không xoá: chuyển "closed". */
export const adminJobs = Router();
adminJobs.use(requireStaff('hr'));

const lines = z.array(z.string().trim().min(1).max(500)).max(30).default([]);
const schema = z.object({
  slug,
  group: z.enum(['ban', 'mua', 'vp', 'xe', 'kho', 'sx'], { error: 'Chọn khối' }), // khối trong tuyen-dung.html
  title: z.string().trim().min(3, { error: 'Tên vị trí tối thiểu 3 ký tự' }).max(150),
  summary: z.string().trim().min(10, { error: 'Mô tả ngắn tối thiểu 10 ký tự' }).max(500),
  image: image.nullable().default(null),
  duties: lines,
  requirements: lines,
  location_slugs: z.array(slug).max(10).default([]),
  status: z.enum(['open', 'closed', 'draft']),
  order: z.number().int().min(0).max(999).default(0),
  published_at: isoDate.nullable().default(null),
});

adminJobs.get('/', async (_req, res) => {
  const items = await (await getDb()).collection('jobs').find({}, { projection: { _id: 0 } }).sort({ status: 1, order: 1 }).toArray();
  res.json({ items });
});

adminJobs.get('/:slug', async (req, res) => {
  const j = await (await getDb()).collection('jobs').findOne({ slug: req.params.slug }, { projection: { _id: 0 } });
  if (!j) return sendError(res, 404, 'not_found', 'Không tìm thấy vị trí');
  res.json(j);
});

const doc = (d: z.infer<typeof schema>) => ({
  ...d,
  published_at: d.status === 'open' && !d.published_at ? new Date() : d.published_at,
  updated_at: new Date(),
});

adminJobs.post('/', async (req, res) => {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  const col = (await getDb()).collection('jobs');
  if (await col.findOne({ slug: d.slug })) return sendError(res, 409, 'duplicate', 'Đường dẫn đã được dùng', { slug: 'Đường dẫn đã được dùng' });
  await col.insertOne({ ...doc(d), created_at: new Date() });
  await audit(staffOf(res)._id, d.status === 'open' ? 'publish' : 'create', 'jobs', d.slug);
  res.status(201).json({ slug: d.slug, revalidated: await revalidate(['/tuyen-dung']) });
});

adminJobs.put('/:slug', async (req, res) => {
  const parsed = schema.safeParse({ ...(req.body ?? {}), slug: req.params.slug });
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  const r = await (await getDb()).collection('jobs').updateOne({ slug: d.slug }, { $set: doc(d) });
  if (!r.matchedCount) return sendError(res, 404, 'not_found', 'Không tìm thấy vị trí');
  await audit(staffOf(res)._id, 'update', 'jobs', d.slug, { status: d.status });
  res.json({ slug: d.slug, revalidated: await revalidate(['/tuyen-dung']) });
});
