import { Router, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { audit } from '../../admin/audit.js';
import { requireStaff, staffOf, type Role } from '../../admin/auth.js';
import { revalidate } from '../../admin/revalidate.js';
import { getDb } from '../../db.js';
import { sendError, sendValidation } from '../../lib/http.js';
import { image, isoDate, sitePath, slug } from './content-fields.js';

/*
 * Quản trị đợt 2 (chốt 24/11/2026): người, thương hiệu, điểm đến, cài đặt site, banner trang chủ, trang (SEO),
 * hạng thành viên, khuyến mại. Lưu xong báo FE làm mới đúng các trang dùng dữ liệu đó.
 * Quyền theo plan BE mục 3.4: editor – banner, trang, khuyến mại, hạng; hr – người; còn lại chỉ admin.
 */
const str = (max: number) => z.string().trim().max(max);
const optStr = (max: number) => z.string().trim().max(max).nullable().default(null).transform((v) => (v ? v : null));
const https = z.string().trim().regex(/^https:\/\/[^\s]+$/, { error: 'Đường dẫn phải bắt đầu bằng https://' }).max(500);
const order = z.number().int().min(0).max(999).default(0);
const logo = z.object({ src: sitePath, w: z.number().positive().max(10000), h: z.number().positive().max(10000) });

async function saved(res: Response, collection: string, docId: unknown, action: 'create' | 'update', changes: Record<string, unknown> | undefined, paths: string[], layout = false) {
  await audit(staffOf(res)._id, action, collection, docId, changes);
  return revalidate(paths, { layout });
}

/** Tạo router CRUD theo _id cho collection đơn giản (người, thương hiệu, điểm đến, banner). Không xoá – tắt bằng active/status. */
function crud<S extends z.ZodTypeAny>(p: {
  collection: string;
  roles: Role[];
  schema: S;
  sort: Record<string, 1 | -1>;
  filter?: (q: Record<string, unknown>) => Record<string, unknown>;
  unique?: (d: z.infer<S>) => Record<string, unknown> | null;
  paths: (d: z.infer<S>) => string[];
}) {
  const r = Router();
  r.use(requireStaff(...p.roles));
  const col = async () => (await getDb()).collection(p.collection);

  r.get('/', async (req, res) => {
    const items = await (await col()).find(p.filter?.(req.query as Record<string, unknown>) ?? {}).sort(p.sort).toArray();
    res.json({ items: items.map((d) => ({ ...d, _id: String(d._id) })) });
  });

  r.post('/', async (req, res) => {
    const parsed = p.schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendValidation(res, parsed.error);
    const d = parsed.data as Record<string, unknown>;
    const u = p.unique?.(parsed.data);
    if (u && (await (await col()).findOne(u))) return sendError(res, 409, 'duplicate', 'Đã có bản ghi trùng', { slug: 'Đã được dùng' });
    const now = new Date();
    const ins = await (await col()).insertOne({ ...d, created_at: now, updated_at: now });
    const revalidated = await saved(res, p.collection, ins.insertedId, 'create', undefined, p.paths(parsed.data));
    res.status(201).json({ id: String(ins.insertedId), revalidated });
  });

  r.put('/:id', async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return sendError(res, 404, 'not_found', 'Không tìm thấy');
    const parsed = p.schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendValidation(res, parsed.error);
    const _id = new ObjectId(req.params.id);
    const u = p.unique?.(parsed.data);
    if (u && (await (await col()).findOne({ ...u, _id: { $ne: _id } }))) return sendError(res, 409, 'duplicate', 'Đã có bản ghi trùng', { slug: 'Đã được dùng' });
    const before = await (await col()).findOne({ _id });
    if (!before) return sendError(res, 404, 'not_found', 'Không tìm thấy');
    await (await col()).updateOne({ _id }, { $set: { ...(parsed.data as object), updated_at: new Date() } });
    // làm mới cả trang của bản cũ (vd đổi loại người leader → story)
    const paths = [...new Set([...p.paths(parsed.data), ...p.paths(before as z.infer<S>)])];
    res.json({ ok: true, revalidated: await saved(res, p.collection, _id, 'update', undefined, paths) });
  });
  return r;
}

// ---------- Người: lãnh đạo (Về Ái Linh), "Người Ái Linh" (Tuyển dụng) – hr ----------
const personSchema = z.object({
  kind: z.enum(['leader', 'story'], { error: 'Chọn loại' }),
  name: str(100).min(2, { error: 'Nhập họ tên' }),
  title: optStr(150),
  quote: optStr(1000),
  story: optStr(3000),
  photo: image.nullable().default(null),
  cutout: logo.nullable().default(null), // ảnh tách nền {src, w, h} – chỉ lãnh đạo
  job_group: z.enum(['ban', 'mua', 'vp', 'xe', 'kho', 'sx']).nullable().default(null),
  cta_label: optStr(80),
  order,
  active: z.boolean().default(true),
});
export const adminPeople = crud({
  collection: 'people', roles: ['hr'], schema: personSchema, sort: { kind: 1, order: 1 },
  filter: (q) => (q.kind === 'leader' || q.kind === 'story' ? { kind: q.kind } : {}),
  paths: (d) => [d.kind === 'leader' ? '/ve-ai-linh' : '/tuyen-dung'],
});

// ---------- Thương hiệu – admin ----------
const brandSchema = z.object({
  slug,
  name: str(100).min(1, { error: 'Nhập tên' }),
  logo: logo.nullable().default(null),
  caption: optStr(80),
  description: optStr(300),
  website: https.nullable().default(null),
  order,
  active: z.boolean().default(true),
});
export const adminBrands = crud({
  collection: 'brands', roles: ['admin'], schema: brandSchema, sort: { order: 1 },
  unique: (d) => ({ slug: d.slug }),
  paths: () => ['/ve-ai-linh', '/san-pham'],
});

// ---------- Điểm đến – admin ----------
const locationSchema = z.object({
  slug,
  name: str(100).min(2, { error: 'Nhập tên' }),
  type: z.enum(['showroom', 'warehouse', 'office']),
  status: z.enum(['open', 'coming_soon', 'closed']),
  address: optStr(300),
  phone: optStr(60),
  email: z.string().trim().regex(/^[^@\s]+@[^@\s]+$/, { error: 'Email chưa đúng' }).nullable().default(null),
  scale_note: optStr(200),
  summary: optStr(300),
  map_url: https.nullable().default(null),
  map_pos: z.object({ x: z.number(), y: z.number(), lx: z.number(), ly: z.number() }).nullable().default(null),
  erp_warehouse: optStr(140),
  use_for: z.array(z.enum(['visit', 'pickup', 'sample_pickup', 'recruit'])).default([]),
  order,
});
export const adminLocations = crud({
  collection: 'locations', roles: ['admin'], schema: locationSchema, sort: { order: 1 },
  unique: (d) => ({ slug: d.slug }),
  paths: () => ['/ve-ai-linh', '/lien-he', '/tuyen-dung'],
});

// ---------- Banner trang chủ – editor ----------
const bannerSchema = z
  .object({
    placement: z.literal('home_hero').default('home_hero'),
    image,
    variant: z.enum(['sky']).nullable().default(null),
    title: optStr(200),
    link_page: slug.nullable().default(null),
    order,
    active: z.boolean().default(true),
    start_at: isoDate.nullable().default(null),
    end_at: isoDate.nullable().default(null),
  })
  .refine((b) => !b.start_at || !b.end_at || b.end_at > b.start_at, { path: ['end_at'], error: 'Kết thúc phải sau bắt đầu' });
export const adminBanners = crud({
  collection: 'banners', roles: ['editor'], schema: bannerSchema, sort: { order: 1 },
  paths: () => ['/'],
});

// ---------- Cài đặt site – admin ----------
export const adminSettings = Router();
adminSettings.use(requireStaff('admin'));
const settingsSchema = z.object({
  company_name: str(200).min(3),
  tagline: str(200).min(3),
  hotline: z.object({ display: str(30).min(6), tel: z.string().regex(/^\+?\d{9,12}$/, { error: 'Chỉ gồm chữ số, 9–12 số' }) }),
  zalo_url: https,
  email: z.string().trim().regex(/^[^@\s]+@[^@\s]+$/, { error: 'Email chưa đúng' }),
  showroom_line: str(200).min(3),
  distributor_brands: z.array(str(60).min(1)).max(20),
  erp_base_url: https,
});
adminSettings.get('/', async (_req, res) => {
  res.json(await (await getDb()).collection('site_settings').findOne({ _id: 'main' as never }));
});
adminSettings.put('/', async (req, res) => {
  const parsed = settingsSchema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  await (await getDb()).collection('site_settings').updateOne({ _id: 'main' as never }, { $set: { ...parsed.data, updated_at: new Date() } }, { upsert: true });
  res.json({ ok: true, revalidated: await saved(res, 'site_settings', 'main', 'update', undefined, [], true) });
});

// ---------- Trang (SEO, trạng thái) – editor. Không đổi tên/menu/thứ tự: gắn với cấu trúc FE ----------
export const adminPages = Router();
adminPages.use(requireStaff('editor'));
const pageSchema = z.object({
  status: z.enum(['built', 'coming_soon']),
  seo: z
    .object({ title: optStr(70), description: optStr(170), og_image: sitePath.nullable().default(null) })
    .nullable()
    .default(null),
});
adminPages.get('/', async (_req, res) => {
  res.json({ items: await (await getDb()).collection('pages').find().sort({ order: 1 }).toArray() });
});
adminPages.put('/:id', async (req, res) => {
  const parsed = pageSchema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const seo = parsed.data.seo && Object.fromEntries(Object.entries(parsed.data.seo).filter(([, v]) => v !== null));
  const r = await (await getDb()).collection('pages').updateOne(
    { _id: req.params.id as never },
    { $set: { status: parsed.data.status, seo: seo ?? {}, updated_at: new Date() } },
  );
  if (!r.matchedCount) return sendError(res, 404, 'not_found', 'Không tìm thấy trang');
  res.json({ ok: true, revalidated: await saved(res, 'pages', req.params.id, 'update', { status: parsed.data.status }, [], true) });
});

// ---------- Hạng thành viên – editor. Số liệu chính sách: ngưỡng phải tăng dần theo hạng ----------
export const adminTiers = Router();
adminTiers.use(requireStaff('editor'));
const tierSchema = z.object({
  name: str(40).min(2),
  threshold_goods_vnd: z.number().int().min(0, { error: 'Không âm' }),
  threshold_accessory_vnd: z.number().int().min(0, { error: 'Không âm' }),
  discount_material_pct: z.number().min(0).max(100),
  discount_noline_pct: z.number().min(0).max(100),
  discount_accessory_pct: z.number().min(0).max(100),
  source: str(300).min(3, { error: 'Ghi nguồn văn bản chính sách' }),
});
adminTiers.get('/', async (req, res) => {
  const col = (await getDb()).collection('membership_tiers');
  const year = Number(req.query.year) || ((await col.find().sort({ policy_year: -1 }).limit(1).next())?.policy_year ?? 0);
  res.json({ policy_year: year || null, items: await col.find({ policy_year: year }).sort({ order: 1 }).toArray() });
});
adminTiers.put('/:year/:code', async (req, res) => {
  const parsed = tierSchema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const col = (await getDb()).collection('membership_tiers');
  const year = Number(req.params.year);
  const tiers = await col.find({ policy_year: year }).sort({ order: 1 }).toArray();
  const idx = tiers.findIndex((t) => t.code === req.params.code);
  if (idx < 0) return sendError(res, 404, 'not_found', 'Không tìm thấy hạng');
  const next = tiers.map((t, i) => (i === idx ? { ...t, ...parsed.data } : t));
  for (let i = 1; i < next.length; i++) {
    for (const k of ['threshold_goods_vnd', 'threshold_accessory_vnd'] as const) {
      if (next[i][k] <= next[i - 1][k]) {
        return sendError(res, 400, 'validation', `Ngưỡng hạng ${next[i].name} phải lớn hơn hạng ${next[i - 1].name}`, { [k]: 'Ngưỡng phải tăng dần theo hạng' });
      }
    }
  }
  await col.updateOne({ _id: tiers[idx]._id }, { $set: { ...parsed.data, updated_at: new Date() } });
  const changes = Object.fromEntries(Object.entries(parsed.data).filter(([k, v]) => tiers[idx][k] !== v).map(([k, v]) => [k, { truoc: tiers[idx][k], sau: v }]));
  res.json({ ok: true, revalidated: await saved(res, 'membership_tiers', `${year}/${req.params.code}`, 'update', changes, ['/khach-hang-uu-tien']) });
});

// ---------- Khuyến mại – editor. Chỉ sửa 3 chương trình có sẵn (gắn với máy tính trên trang) ----------
export const adminPromotions = Router();
adminPromotions.use(requireStaff('editor'));
const rate = z.number().min(0).max(1);
const vnd = z.number().int().min(0);
const accTier = z.object({ min_vnd: vnd, rate, label: str(40).min(1), free_shipping: z.boolean().optional() });
const ascending = (a: { min_vnd: number }[]) => a.every((t, i) => i === 0 || t.min_vnd > a[i - 1].min_vnd);
const RULES = {
  accessory_tiers: z.object({
    basis: str(300).min(3),
    retail: z.array(accTier).min(1).refine(ascending, { error: 'Ngưỡng bậc phải tăng dần' }),
    dealer: z.array(accTier).min(1).refine(ascending, { error: 'Ngưỡng bậc phải tăng dần' }),
  }),
  noline_first_order: z.object({ rate, condition: str(300).min(3) }),
  volume_price: z.object({
    list_price_vnd: vnd,
    sheets_per_container: z.number().int().min(1),
    tiers: z.array(z.object({
      group: str(60).min(1), label: str(40).min(1), qty_label: str(40).min(1),
      from: z.number().int().min(1).optional(), to: z.number().int().min(1).optional(), containers: z.number().int().min(1).optional(),
      price_vnd: vnd.nullable(),
    })).min(1),
    null_price_display: str(40).min(1),
  }),
} as const;
const promoBase = z.object({
  title: str(200).min(3),
  status: z.enum(['draft', 'active', 'ended']),
  valid_from: isoDate.nullable().default(null),
  valid_to: isoDate.nullable().default(null),
  note: optStr(500),
  order,
  rules: z.unknown(),
});
adminPromotions.get('/', async (_req, res) => {
  res.json({ items: await (await getDb()).collection('promotions').find().sort({ order: 1 }).toArray() });
});
adminPromotions.put('/:slug', async (req, res) => {
  const col = (await getDb()).collection('promotions');
  const p = await col.findOne({ slug: req.params.slug });
  if (!p) return sendError(res, 404, 'not_found', 'Không tìm thấy chương trình');
  const base = promoBase.safeParse(req.body ?? {});
  if (!base.success) return sendValidation(res, base.error);
  const rules = RULES[p.type as keyof typeof RULES].safeParse(base.data.rules);
  if (!rules.success) return sendValidation(res, rules.error);
  if (base.data.valid_from && base.data.valid_to && base.data.valid_to <= base.data.valid_from) {
    return sendError(res, 400, 'validation', 'Ngày kết thúc phải sau ngày bắt đầu', { valid_to: 'Phải sau ngày bắt đầu' });
  }
  await col.updateOne({ _id: p._id }, { $set: { ...base.data, rules: rules.data, updated_at: new Date() } });
  res.json({ ok: true, revalidated: await saved(res, 'promotions', p.slug, 'update', { status: base.data.status }, ['/khuyen-mai']) });
});
