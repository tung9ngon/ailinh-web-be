// Quản trị đợt 2: người, thương hiệu, điểm đến, cài đặt, banner, trang, hạng thành viên, khuyến mại, xuất Excel.
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import ExcelJS from 'exceljs';
import { hashPassword } from '../src/admin/auth.js';
import { closeDb, getDb } from '../src/db.js';
import { postJson, startApp } from './helpers.js';

process.env.REVALIDATE_SECRET = 'bi-mat-thu';
let base = '';
let close = () => {};
let fe: Server;
const calls: { paths: string[]; layout: boolean }[] = [];
const PW = 'mat-khau-thu-10';

before(async () => {
  const s = await startApp();
  base = s.base;
  close = () => s.server.close();
  fe = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.headers['x-revalidate-secret'] === 'bi-mat-thu') calls.push(JSON.parse(body));
      res.end('{}');
    });
  }).listen(0);
  await new Promise((r) => fe.once('listening', r));
  process.env.FE_URL = `http://127.0.0.1:${(fe.address() as AddressInfo).port}`;
  const db = await getDb();
  for (const c of ['staff_users', 'requests', 'counters', 'audit_logs']) await db.collection(c).deleteMany({});
  const now = new Date();
  const user = async (email: string, roles: string[]) => ({ email, name: email.split('@')[0], roles, status: 'active', password_hash: await hashPassword(PW), last_login_at: null, created_at: now, updated_at: now });
  await db.collection('staff_users').insertMany([await user('ad@al.vn', ['admin']), await user('bt@al.vn', ['editor']), await user('ns@al.vn', ['hr']), await user('kd@al.vn', ['sales'])]);
  await postJson(`${base}/api/lien-he/goi-lai`, { name: 'Khách Excel', tel: '0943888863', need: 'Báo giá' });
  await postJson(`${base}/api/mau-vat/dang-ky`, { tel: '0912345678', name: 'Đại lý X', role: 'Đại lý', recv: 'kho', items: [{ code: 'MC 1', kind: 'chip', qty: 2 }] });
});
after(async () => {
  close();
  fe.close();
  await closeDb();
});

async function login(email: string) {
  const r = await postJson(`${base}/api/quan-tri/dang-nhap`, { email, password: PW });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  return (p: string, init: RequestInit = {}) => {
    const h = new Headers(init.headers);
    h.set('cookie', cookie);
    if (typeof init.body === 'string') h.set('content-type', 'application/json');
    return fetch(`${base}/api/quan-tri${p}`, { ...init, headers: h });
  };
}
const put = (b: unknown) => ({ method: 'PUT', body: JSON.stringify(b) });
const post = (b: unknown) => ({ method: 'POST', body: JSON.stringify(b) });

test('phân quyền đợt 2: editor sửa banner/trang/hạng/khuyến mại; không sửa thương hiệu/điểm đến/cài đặt; hr sửa người', async () => {
  const bt = await login('bt@al.vn');
  for (const p of ['/banner', '/trang', '/hang-thanh-vien', '/khuyen-mai']) assert.equal((await bt(p)).status, 200, p);
  for (const p of ['/thuong-hieu', '/diem-den', '/cai-dat', '/nguoi']) assert.equal((await bt(p)).status, 403, p);
  const ns = await login('ns@al.vn');
  assert.equal((await ns('/nguoi?kind=leader')).status, 200);
  assert.equal((await ns('/banner')).status, 403);
});

test('hạng thành viên: sửa % → công khai thấy ngay, có nhật ký trước/sau; ngưỡng không tăng dần → 400', async () => {
  const bt = await login('bt@al.vn');
  const { items } = (await (await bt('/hang-thanh-vien')).json()) as any;
  const gold = items.find((t: any) => t.code === 'gold');
  const body = { ...gold, discount_noline_pct: 3.5 };
  calls.length = 0;
  const r = await bt('/hang-thanh-vien/2026/gold', put(body));
  assert.equal(r.status, 200);
  assert.deepEqual(calls, [{ paths: ['/khach-hang-uu-tien'], layout: false }]);
  const pub = (await (await fetch(`${base}/api/hang-thanh-vien`)).json()) as any;
  assert.equal(pub.items.find((t: any) => t.code === 'gold').discount_noline_pct, 3.5);
  const log = await (await getDb()).collection('audit_logs').findOne({ collection: 'membership_tiers' });
  assert.deepEqual(log!.changes, { discount_noline_pct: { truoc: 3, sau: 3.5 } });
  // Gold không được thấp hơn Silver
  const bad = await bt('/hang-thanh-vien/2026/gold', put({ ...gold, threshold_goods_vnd: 900_000_000 }));
  assert.equal(bad.status, 400);
  await bt('/hang-thanh-vien/2026/gold', put(gold)); // trả lại
});

test('khuyến mại: kiểm quy tắc theo loại – bậc không tăng dần / tỉ lệ > 1 → 400; hợp lệ → lưu', async () => {
  const bt = await login('bt@al.vn');
  const { items } = (await (await bt('/khuyen-mai')).json()) as any;
  const acc = items.find((p: any) => p.slug === 'chiet-khau-phu-kien');
  const mk = (rules: object) => ({ title: acc.title, status: acc.status, valid_from: null, valid_to: null, note: null, order: acc.order, rules });
  const swapped = { ...acc.rules, retail: [acc.rules.retail[1], acc.rules.retail[0], ...acc.rules.retail.slice(2)] };
  assert.equal((await bt('/khuyen-mai/chiet-khau-phu-kien', put(mk(swapped)))).status, 400);
  assert.equal((await bt('/khuyen-mai/chiet-khau-phu-kien', put(mk({ ...acc.rules, dealer: [{ min_vnd: 7e6, rate: 40, label: 'x' }] })))).status, 400);
  const ok = await bt('/khuyen-mai/chiet-khau-phu-kien', put({ ...mk(acc.rules), valid_from: '2026-12-01T00:00:00+07:00', valid_to: '2026-12-31T23:59:00+07:00' }));
  assert.equal(ok.status, 200);
  const pub = (await (await fetch(`${base}/api/khuyen-mai`)).json()) as any;
  assert.equal(pub.items[0].valid_from, '2026-11-30T17:00:00.000Z');
});

test('cài đặt site (admin): sửa hotline → /api/site đổi, FE làm mới toàn site (layout)', async () => {
  const ad = await login('ad@al.vn');
  const cur = (await (await ad('/cai-dat')).json()) as any;
  const { _id, updated_at, ...body } = cur;
  calls.length = 0;
  assert.equal((await ad('/cai-dat', put({ ...body, showroom_line: 'Showroom: thử' }))).status, 200);
  assert.deepEqual(calls, [{ paths: [], layout: true }]);
  assert.equal(((await (await fetch(`${base}/api/site`)).json()) as any).settings.showroom_line, 'Showroom: thử');
  assert.equal((await ad('/cai-dat', put({ ...body, zalo_url: 'http://zalo.me/x' }))).status, 400, 'chỉ nhận https');
  await ad('/cai-dat', put(body));
});

test('thương hiệu, điểm đến (admin): sửa; slug trùng → 409; logo ngoài site → 400', async () => {
  const ad = await login('ad@al.vn');
  const brands = ((await (await ad('/thuong-hieu')).json()) as any).items;
  const het = brands.find((b: any) => b.slug === 'hettich');
  const { _id, created_at, updated_at, ...hb } = het;
  calls.length = 0;
  assert.equal((await ad(`/thuong-hieu/${_id}`, put({ ...hb, caption: 'Phụ kiện Đức' }))).status, 200);
  assert.deepEqual(calls[0].paths.sort(), ['/san-pham', '/ve-ai-linh']);
  assert.equal((await ad(`/thuong-hieu/${_id}`, put({ ...hb, slug: 'malloca' }))).status, 409);
  assert.equal((await ad('/thuong-hieu', post({ ...hb, slug: 'moi', logo: { src: 'https://x.com/a.svg', w: 1, h: 1 } }))).status, 400);
  await ad(`/thuong-hieu/${_id}`, put(hb));

  const locs = ((await (await ad('/diem-den')).json()) as any).items;
  const kho = locs.find((l: any) => l.slug === 'tong-kho-thuong-tin');
  const { _id: kid, created_at: _c, updated_at: _u, geo, ...kb } = kho;
  assert.equal((await ad(`/diem-den/${kid}`, put({ ...kb, phone: '024 0000 0000' }))).status, 200);
  const site = (await (await fetch(`${base}/api/site`)).json()) as any;
  assert.equal(site.locations.find((l: any) => l.slug === 'tong-kho-thuong-tin').phone, '024 0000 0000');
  await ad(`/diem-den/${kid}`, put(kb));
});

test('banner (editor): thêm ảnh hết hạn → không hiện công khai; người (hr): thêm lãnh đạo tắt → không hiện', async () => {
  const bt = await login('bt@al.vn');
  const r = await bt('/banner', post({ image: { src: '/img/ailinh-slide-1.jpg', alt: 'thử' }, order: 9, start_at: '2020-01-01T00:00:00+07:00', end_at: '2020-02-01T00:00:00+07:00' }));
  assert.equal(r.status, 201);
  assert.equal(((await (await fetch(`${base}/api/banner`)).json()) as any).items.length, 5);
  await (await getDb()).collection('banners').deleteOne({ 'image.alt': 'thử' });

  const ns = await login('ns@al.vn');
  const p = await ns('/nguoi', post({ kind: 'leader', name: 'Người thử', active: false }));
  assert.equal(p.status, 201);
  assert.equal(((await (await fetch(`${base}/api/nguoi?kind=leader`)).json()) as any).items.length, 3);
  await (await getDb()).collection('people').deleteOne({ name: 'Người thử' });
});

test('trang (editor): đặt SEO + "sắp ra mắt" → /api/site trả về; làm mới toàn site', async () => {
  const bt = await login('bt@al.vn');
  calls.length = 0;
  assert.equal((await bt('/trang/hang-thanh-ly', put({ status: 'coming_soon', seo: { title: 'Hàng thanh lý Ái Linh', description: null, og_image: null } }))).status, 200);
  assert.deepEqual(calls, [{ paths: [], layout: true }]);
  const page = ((await (await fetch(`${base}/api/site`)).json()) as any).pages.find((p: any) => p._id === 'hang-thanh-ly');
  assert.equal(page.status, 'coming_soon');
  assert.deepEqual(page.seo, { title: 'Hàng thanh lý Ái Linh' });
  assert.equal((await bt('/trang/khong-co', put({ status: 'built', seo: null }))).status, 404);
  await bt('/trang/hang-thanh-ly', put({ status: 'built', seo: null }));
});

test('xuất Excel: sales xuất đúng phiếu được xem, giữ số 0 đầu SĐT, có nhật ký; lọc loại không được phép → 403', async () => {
  const kd = await login('kd@al.vn');
  const r = await kd('/phieu/xuat');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type')!, /spreadsheetml/);
  assert.match(r.headers.get('content-disposition')!, /phieu-\d{4}-\d{2}-\d{2}\.xlsx/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await r.arrayBuffer()) as never);
  const ws = wb.getWorksheet('Phiếu')!;
  assert.equal(ws.rowCount, 3);
  const rows = [2, 3].map((i) => ws.getRow(i).values as unknown[]);
  const mv = rows.find((v) => String(v[1]).startsWith('MV-'))!;
  assert.equal(mv[2], 'Mẫu vật');
  assert.equal(mv[5], '0912345678');
  assert.equal(mv[7], 'Tổng kho Thường Tín; mẫu: MC 1×2');
  assert.equal((await kd('/phieu/xuat?type=job_application')).status, 403);
  assert.equal(await (await getDb()).collection('audit_logs').countDocuments({ action: 'export', collection: 'requests' }), 1);
  const only = await kd('/phieu/xuat?type=callback');
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(Buffer.from(await only.arrayBuffer()) as never);
  assert.equal(wb2.getWorksheet('Phiếu')!.rowCount, 2, 'theo bộ lọc');
});
