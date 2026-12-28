import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../../admin/audit.js';
import { requireStaff, staffOf } from '../../admin/auth.js';
import { revalidate } from '../../admin/revalidate.js';
import { getDb } from '../../db.js';
import { sendError, sendValidation } from '../../lib/http.js';
import { escapeRegex, unaccent } from '../../lib/text.js';
import { image, isoDate, seo, slug } from './content-fields.js';

/** Soạn / đăng bài viết và sự kiện – editor, admin (plan BE mục 3.4). Không xoá: chuyển trạng thái "archived". */
export const adminArticles = Router();
adminArticles.use(requireStaff('editor'));

const CATS = ['tin-ai-linh', 'su-kien', 'cam-nang', 'khuyen-mai', 'noi-bo'] as const;
const SWATCHES = ['wood', 'gloss', 'stone', 'metal', 'slat', 'wave', 'solid'] as const; // "sw" trong prototype tin-tuc.html

const block = z.discriminatedUnion('type', [
  z.object({ type: z.literal('p'), text: z.string().trim().min(1).max(5000) }),
  z.object({ type: z.literal('h'), text: z.string().trim().min(1).max(300) }),
  z.object({ type: z.literal('quote'), text: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal('list'), items: z.array(z.string().trim().min(1).max(1000)).min(1).max(50) }),
  z.object({ type: z.literal('img'), src: image.shape.src, text: z.string().trim().max(300).optional() }),
]);

const schema = z
  .object({
    slug,
    category: z.enum(CATS, { error: 'Chọn chuyên mục' }),
    title: z.string().trim().min(5, { error: 'Tiêu đề tối thiểu 5 ký tự' }).max(200),
    excerpt: z.string().trim().min(10, { error: 'Tóm tắt tối thiểu 10 ký tự' }).max(500),
    body: z.array(block).max(200).default([]),
    cover: image.nullable().default(null),
    swatch: z.enum(SWATCHES).nullable().default(null),
    featured: z.boolean().default(false),
    read_minutes: z.number({ error: 'Nhập số phút đọc' }).int().min(1, { error: 'Từ 1 đến 120 phút' }).max(120, { error: 'Từ 1 đến 120 phút' }), // DB bắt buộc (prototype: "read")
    status: z.enum(['draft', 'published', 'archived']),
    published_at: isoDate.nullable().default(null),
    event: z
      .object({
        start: isoDate,
        end: isoDate.nullable().default(null),
        where: z.string().trim().max(200).nullable().default(null),
        audience: z.string().trim().max(200).nullable().default(null),
        capacity: z.number().int().min(1).max(100000).nullable().default(null),
        erp_campaign: z.string().trim().max(140).nullable().default(null),
        registration_open: z.boolean().default(true),
        partner: z.boolean().default(false),
      })
      .refine((e) => !e.end || e.end >= e.start, { path: ['end'], error: 'Kết thúc phải sau bắt đầu' })
      .nullable()
      .default(null),
    link: z.object({ page: slug, label: z.string().trim().min(1).max(80) }).nullable().default(null),
    seo,
  })
  .refine((a) => !a.event || a.category === 'su-kien', { path: ['event'], error: 'Chỉ bài chuyên mục Sự kiện mới có lịch sự kiện' });

type Input = z.infer<typeof schema>;

async function validLinkPage(d: Input): Promise<boolean> {
  if (!d.link) return true;
  return !!(await (await getDb()).collection('pages').findOne({ _id: d.link.page as never }));
}

function toDoc(d: Input) {
  return {
    ...d,
    // đăng mà chưa có ngày đăng thì lấy giờ hiện tại
    published_at: d.status === 'published' && !d.published_at ? new Date() : d.published_at,
    search_text: unaccent(`${d.title} ${d.excerpt}`),
    updated_at: new Date(),
  };
}

/** GET /api/quan-tri/bai-viet?status=&cat=&q=&page= – mọi trạng thái */
adminArticles.get('/', async (req, res) => {
  const filter: Record<string, unknown> = {};
  for (const [k, f] of [['status', 'status'], ['cat', 'category']] as const) {
    if (typeof req.query[k] === 'string' && req.query[k]) filter[f] = req.query[k];
  }
  if (typeof req.query.q === 'string' && req.query.q.trim()) filter.search_text = { $regex: escapeRegex(unaccent(req.query.q).slice(0, 100)) };
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 30;
  const col = (await getDb()).collection('articles');
  const [items, total] = await Promise.all([
    col.find(filter, { projection: { _id: 0, body: 0, search_text: 0 } }).sort({ updated_at: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    col.countDocuments(filter),
  ]);
  res.json({ items, page, limit, total });
});

adminArticles.get('/:slug', async (req, res) => {
  const a = await (await getDb()).collection('articles').findOne({ slug: req.params.slug }, { projection: { _id: 0, search_text: 0 } });
  if (!a) return sendError(res, 404, 'not_found', 'Không tìm thấy bài viết');
  res.json(a);
});

const paths = (slug: string) => ['/tin-tuc', `/tin-tuc/${slug}`];

/** POST /api/quan-tri/bai-viet – tạo bài */
adminArticles.post('/', async (req, res) => {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  if (!(await validLinkPage(d))) return sendError(res, 400, 'validation', 'Trang liên kết không tồn tại', { link: 'Trang liên kết không tồn tại' });
  const col = (await getDb()).collection('articles');
  if (await col.findOne({ slug: d.slug })) return sendError(res, 409, 'duplicate', 'Đường dẫn đã được dùng', { slug: 'Đường dẫn đã được dùng' });
  const s = staffOf(res);
  await col.insertOne({ ...toDoc(d), author_id: s._id, created_at: new Date() });
  await audit(s._id, d.status === 'published' ? 'publish' : 'create', 'articles', d.slug);
  res.status(201).json({ slug: d.slug, revalidated: d.status === 'draft' ? false : await revalidate(paths(d.slug)) });
});

/** PUT /api/quan-tri/bai-viet/:slug – sửa toàn bộ bài. Không đổi đường dẫn (giữ link đã chia sẻ). */
adminArticles.put('/:slug', async (req, res) => {
  const parsed = schema.safeParse({ ...(req.body ?? {}), slug: req.params.slug });
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  if (!(await validLinkPage(d))) return sendError(res, 400, 'validation', 'Trang liên kết không tồn tại', { link: 'Trang liên kết không tồn tại' });
  const col = (await getDb()).collection('articles');
  const before = await col.findOne({ slug: d.slug }, { projection: { status: 1 } });
  if (!before) return sendError(res, 404, 'not_found', 'Không tìm thấy bài viết');
  await col.updateOne({ slug: d.slug }, { $set: toDoc(d) });
  const s = staffOf(res);
  const publishing = before.status !== 'published' && d.status === 'published';
  await audit(s._id, publishing ? 'publish' : 'update', 'articles', d.slug, { status: d.status });
  res.json({ slug: d.slug, revalidated: await revalidate(paths(d.slug)) });
});
