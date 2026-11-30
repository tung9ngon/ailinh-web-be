import { Router } from 'express';
import { getDb } from '../db.js';
import { sendError } from '../lib/http.js';
import { escapeRegex, unaccent } from '../lib/text.js';

/** API đọc nội dung công khai – plan BE mục 3.1 (trừ /api/thanh-ly thuộc GĐ B4). Trường nội bộ ERP không trả ra ngoài. */
export const content = Router();

const ARTICLE_CATS = ['tin-ai-linh', 'su-kien', 'cam-nang', 'khuyen-mai', 'noi-bo'];
const LIST_HIDE = { _id: 0, body: 0, search_text: 0, author_id: 0, 'event.erp_campaign': 0 } as const;
const published = () => ({ status: 'published', published_at: { $lte: new Date() } });

/** GET /api/tin-tuc?cat=&q=&page=&limit= */
content.get('/tin-tuc', async (req, res) => {
  const cat = typeof req.query.cat === 'string' ? req.query.cat : '';
  const q = typeof req.query.q === 'string' ? unaccent(req.query.q).slice(0, 100) : '';
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
  if (cat && !ARTICLE_CATS.includes(cat)) return sendError(res, 400, 'validation', 'Chuyên mục không tồn tại', { cat: 'Chuyên mục không tồn tại' });

  const filter: Record<string, unknown> = published();
  if (cat) filter.category = cat;
  if (q) filter.search_text = { $regex: escapeRegex(q) };
  const col = (await getDb()).collection('articles');
  const [items, total] = await Promise.all([
    col.find(filter, { projection: LIST_HIDE }).sort({ featured: -1, published_at: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    col.countDocuments(filter),
  ]);
  res.json({ items, page, limit, total });
});

/** GET /api/tin-tuc/:slug */
content.get('/tin-tuc/:slug', async (req, res) => {
  const a = await (await getDb())
    .collection('articles')
    .findOne({ ...published(), slug: req.params.slug }, { projection: { _id: 0, search_text: 0, author_id: 0, 'event.erp_campaign': 0 } });
  if (!a) return sendError(res, 404, 'not_found', 'Không tìm thấy bài viết');
  res.json(a);
});

/** GET /api/viec-lam – vị trí đang mở */
content.get('/viec-lam', async (_req, res) => {
  const items = await (await getDb()).collection('jobs').find({ status: 'open' }, { projection: { _id: 0 } }).sort({ order: 1 }).toArray();
  res.json({ items });
});

/** GET /api/nguoi?kind=story|leader – "Người Ái Linh" (Tuyển dụng), lãnh đạo (Về Ái Linh) */
content.get('/nguoi', async (req, res) => {
  const kind = req.query.kind;
  if (kind !== 'story' && kind !== 'leader') return sendError(res, 400, 'validation', 'kind phải là story hoặc leader', { kind: 'kind phải là story hoặc leader' });
  const items = await (await getDb()).collection('people').find({ kind, active: true }, { projection: { _id: 0 } }).sort({ order: 1 }).toArray();
  res.json({ items });
});

/** GET /api/hang-thanh-vien?year= – mặc định năm chính sách mới nhất */
content.get('/hang-thanh-vien', async (req, res) => {
  const col = (await getDb()).collection('membership_tiers');
  let year = Number(req.query.year) || 0;
  if (!year) year = (await col.find().sort({ policy_year: -1 }).limit(1).next())?.policy_year ?? 0;
  const items = await col.find({ policy_year: year }, { projection: { _id: 0 } }).sort({ order: 1 }).toArray();
  res.json({ policy_year: year || null, items });
});

/** GET /api/khuyen-mai – chương trình đang chạy */
content.get('/khuyen-mai', async (_req, res) => {
  // erp_refs trả ra ngoài: trang Khuyến mại hiện mã hàng ván MDF (200000045) như prototype
  const items = await (await getDb()).collection('promotions').find({ status: 'active' }, { projection: { _id: 0 } }).sort({ order: 1 }).toArray();
  res.json({ items });
});

/** GET /api/banner?placement=home_hero – ảnh đang bật, trong thời gian hiển thị */
content.get('/banner', async (req, res) => {
  const now = new Date();
  const items = await (await getDb()).collection('banners').find({
    placement: typeof req.query.placement === 'string' ? req.query.placement : 'home_hero',
    active: true,
    $and: [{ $or: [{ start_at: null }, { start_at: { $exists: false } }, { start_at: { $lte: now } }] },
      { $or: [{ end_at: null }, { end_at: { $exists: false } }, { end_at: { $gt: now } }] }],
  }, { projection: { _id: 0, created_at: 0, updated_at: 0 } }).sort({ order: 1 }).toArray();
  res.json({ items });
});

/** GET /api/site – cài đặt, điểm đến, trang, thương hiệu */
content.get('/site', async (_req, res) => {
  const db = await getDb();
  const [settings, locations, pages, brands] = await Promise.all([
    db.collection('site_settings').findOne({ _id: 'main' as never }, { projection: { _id: 0 } }), // erp_base_url công khai: Cổng Đối tác đăng nhập thẳng ERP
    db.collection('locations').find({ status: { $ne: 'closed' } }, { projection: { _id: 0, erp_warehouse: 0 } }).sort({ order: 1 }).toArray(),
    db.collection('pages').find({}).sort({ order: 1 }).toArray(),
    db.collection('brands').find({ active: { $ne: false } }, { projection: { _id: 0 } }).sort({ order: 1 }).toArray(),
  ]);
  res.json({ settings, locations, pages, brands });
});
