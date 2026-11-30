// B2 – API đọc nội dung. Dữ liệu gốc từ db/init-mongo.js; bài viết/việc làm chèn riêng cho test.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { closeDb, getDb } from '../src/db.js';
import { startApp } from './helpers.js';

let base = '';
let close = () => {};
const now = Date.now();
const day = 86_400_000;

before(async () => {
  const s = await startApp();
  base = s.base;
  close = () => s.server.close();
  const db = await getDb();
  await db.collection('articles').deleteMany({});
  await db.collection('jobs').deleteMany({});
  const art = (slug: string, title: string, extra: object) => ({
    slug, category: 'cam-nang', title, excerpt: 'Tóm tắt', search_text: title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase(),
    status: 'published', published_at: new Date(now - day), body: [{ type: 'p', text: 'Nội dung' }], featured: false,
    created_at: new Date(), updated_at: new Date(), ...extra,
  });
  await db.collection('articles').insertMany([
    art('chon-tu-bep', 'Chọn tủ bếp An Cường', {}),
    art('san-go', 'Sàn gỗ cho nhà phố', { category: 'tin-ai-linh' }),
    art('ban-nhap', 'Tủ bếp bản nháp', { status: 'draft' }),
    art('hen-gio', 'Tủ bếp hẹn giờ', { published_at: new Date(now + day) }),
    art('gap-mat', 'Gặp mặt đối tác', { category: 'su-kien', event: { start: new Date(now + 7 * day), where: 'Showroom', erp_campaign: 'BI-MAT' } }),
  ]);
  await db.collection('jobs').insertMany([
    { slug: 'nv-kd', group: 'ban', title: 'Nhân viên kinh doanh', status: 'open', order: 1 },
    { slug: 'cu', group: 'kho', title: 'Vị trí đã đóng', status: 'closed', order: 2 },
  ]);
});
after(async () => {
  close();
  await closeDb();
});

const get = async (p: string) => {
  const r = await fetch(base + p);
  return { status: r.status, body: (await r.json()) as any };
};

test('tin tức: chỉ bài đã đăng, tìm không dấu "tu bep" ra "tủ bếp"', async () => {
  const all = await get('/api/tin-tuc');
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.items.map((a: any) => a.slug).sort(), ['chon-tu-bep', 'gap-mat', 'san-go']);
  assert.equal(all.body.items[0].body, undefined, 'danh sách không trả nội dung bài');

  const q = await get('/api/tin-tuc?q=' + encodeURIComponent('tu bep'));
  assert.deepEqual(q.body.items.map((a: any) => a.slug), ['chon-tu-bep']);
  const q2 = await get('/api/tin-tuc?q=' + encodeURIComponent('Tủ Bếp'));
  assert.deepEqual(q2.body.items.map((a: any) => a.slug), ['chon-tu-bep']);
});

test('tin tức: lọc chuyên mục, phân trang, chuyên mục sai → 400', async () => {
  assert.deepEqual((await get('/api/tin-tuc?cat=tin-ai-linh')).body.items.map((a: any) => a.slug), ['san-go']);
  const p = await get('/api/tin-tuc?limit=2&page=2');
  assert.equal(p.body.total, 3);
  assert.equal(p.body.items.length, 1);
  const bad = await get('/api/tin-tuc?cat=khong-co');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'validation');
});

test('bài viết theo slug: có nội dung, giấu mã Campaign ERP; nháp → 404', async () => {
  const a = await get('/api/tin-tuc/gap-mat');
  assert.equal(a.status, 200);
  assert.equal(a.body.event.where, 'Showroom');
  assert.equal(a.body.event.erp_campaign, undefined);
  assert.equal((await get('/api/tin-tuc/ban-nhap')).status, 404);
  assert.equal((await get('/api/tin-tuc/hen-gio')).status, 404);
});

test('việc làm: chỉ vị trí đang mở', async () => {
  assert.deepEqual((await get('/api/viec-lam')).body.items.map((j: any) => j.slug), ['nv-kd']);
});

test('người Ái Linh: 4 người từ dữ liệu nạp sẵn, kind sai → 400', async () => {
  const r = await get('/api/nguoi?kind=story');
  assert.deepEqual(r.body.items.map((p: any) => p.photo.src), [
    '/img/nguoi-ai-linh/tuan-anh.jpg', '/img/nguoi-ai-linh/thu-hoai.jpg', '/img/nguoi-ai-linh/phuong-loan.jpg', '/img/nguoi-ai-linh/van-vu.jpg',
  ]);
  assert.equal((await get('/api/nguoi?kind=x')).status, 400);
});

test('hạng thành viên: 5 hạng 2026 đúng dữ liệu gốc (bảng D.3)', async () => {
  const r = await get('/api/hang-thanh-vien');
  assert.equal(r.body.policy_year, 2026);
  assert.deepEqual(r.body.items.map((t: any) => [t.code, t.threshold_goods_vnd, t.discount_accessory_pct]), [
    ['silver', 1_000_000_000, 37], ['gold', 2_000_000_000, 37], ['ruby', 3_000_000_000, 38],
    ['platinum', 4_000_000_000, 38], ['diamond', 5_000_000_000, 40],
  ]);
});

test('khuyến mại: 3 chương trình đang chạy, có mã hàng MDF (trang hiện như prototype)', async () => {
  const r = await get('/api/khuyen-mai');
  assert.deepEqual(r.body.items.map((p: any) => p.slug), ['chiet-khau-phu-kien', 'noline-don-dau', 'van-mdf-17mm']);
  assert.equal(r.body.items[2].erp_refs.item_code, '200000045');
  assert.equal(r.body.items[2].rules.tiers[1].qty_label, '100 – 299 tấm');
});

test('banner trang chủ: 5 ảnh theo thứ tự, ảnh đầu kiểu "sky"', async () => {
  const r = await get('/api/banner?placement=home_hero');
  assert.equal(r.body.items.length, 5);
  assert.equal(r.body.items[0].variant, 'sky');
  assert.equal(r.body.items[0].image.src, '/img/ailinh-banner-troi-xanh.jpg');
});

test('site: cài đặt, điểm đến (không lộ kho ERP), 11 trang, 6 thương hiệu', async () => {
  const r = await get('/api/site');
  assert.equal(r.body.settings.hotline.display, '0943.8888.63');
  assert.equal(r.body.locations.length, 5);
  assert.ok(r.body.locations.every((l: any) => l.erp_warehouse === undefined));
  assert.equal(r.body.pages.length, 11);
  assert.equal(r.body.brands.length, 6);
});
