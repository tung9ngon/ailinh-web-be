// npm test nới giới hạn tần suất cho các file khác (gửi nhiều phiếu từ cùng IP); file này đặt ngưỡng nhỏ.
// B6: giới hạn tần suất form công khai; vá 4 lỗi bảo mật mức thấp (đăng nhập quản trị, bản tin).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { hashPassword } from '../src/admin/auth.js';
import { closeDb, getDb } from '../src/db.js';
import { startApp } from './helpers.js';

Object.assign(process.env, { RATE_IP_MAX: '3', RATE_TEL_MAX: '2', LOGIN_MAX_FAILS: '3' });

let base = '';
let close = () => {};
const PW = 'mat-khau-thu-10';

before(async () => {
  const s = await startApp();
  base = s.base;
  close = () => s.server.close();
  const db = await getDb();
  for (const c of ['requests', 'counters', 'rate_limits', 'newsletter_subscribers', 'staff_users']) await db.collection(c).deleteMany({});
  const now = new Date();
  await db.collection('staff_users').insertMany(['a@al.vn', 'b@al.vn'].map((email) => ({
    email, name: email, roles: ['admin'], status: 'active', last_login_at: null, created_at: now, updated_at: now,
  })));
  await db.collection('staff_users').updateMany({}, { $set: { password_hash: await hashPassword(PW) } });
});
after(async () => {
  close();
  await closeDb();
});

/** POST JSON giả IP khách qua X-Forwarded-For (BE tin 1 lớp proxy) */
const post = (p: string, body: unknown, ip = '10.0.0.1', cookie?: string) =>
  fetch(base + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
const callback = (tel: string) => ({ name: 'Khách', tel, need: 'Báo giá' });

test('giới hạn theo SĐT: quá 2 phiếu/loại form → 429 kèm Retry-After; form khác vẫn nhận', async () => {
  assert.equal((await post('/api/lien-he/goi-lai', callback('0911000001'), '10.0.1.1')).status, 201);
  assert.equal((await post('/api/lien-he/goi-lai', callback('0911 000 001'), '10.0.1.2')).status, 201);
  const r = await post('/api/lien-he/goi-lai', callback('0911000001'), '10.0.1.3');
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get('retry-after')) > 0);
  assert.equal(((await r.json()) as any).error.code, 'too_many_requests');
  // cùng SĐT, form bản tin: đếm riêng
  assert.equal((await post('/api/tin-tuc/ban-tin', { contact: '0911000001' }, '10.0.1.4')).status, 201);
});

test('giới hạn theo IP: quá 3 phiếu/IP (mọi form) → 429; IP khác vẫn gửi được; không lưu khoá thô', async () => {
  const ip = '10.0.2.1';
  for (let i = 0; i < 3; i++) assert.equal((await post('/api/lien-he/goi-lai', callback(`092200000${i}`), ip)).status, 201);
  assert.equal((await post('/api/tin-tuc/ban-tin', { contact: 'x@y.vn' }, ip)).status, 429);
  assert.equal((await post('/api/lien-he/goi-lai', callback('0922000009'), '10.0.2.2')).status, 201);
  const keys = (await (await getDb()).collection('rate_limits').find().toArray()).map((d) => String(d._id));
  assert.ok(keys.every((k) => /^[0-9a-f]{64}$/.test(k)), 'khoá đã băm');
  assert.ok((await (await getDb()).collection('rate_limits').indexes()).some((i) => i.expireAfterSeconds === 0), 'có TTL');
});

test('bản tin: người đã huỷ gửi lại → không tự bật lại, ghi nhận chờ xác nhận; trả 201 như thường', async () => {
  const col = (await getDb()).collection('newsletter_subscribers');
  const now = new Date();
  await col.insertOne({ contact: 'da-huy@email.vn', contact_type: 'email', name: 'Cũ', topics: ['su-kien'], status: 'unsubscribed', unsubscribed_at: now, created_at: now, updated_at: now });
  const r = await post('/api/tin-tuc/ban-tin', { name: 'Người khác', contact: 'Da-Huy@email.vn', topics: ['khuyen-mai'] }, '10.0.3.1');
  assert.equal(r.status, 201);
  const d = await col.findOne({ contact: 'da-huy@email.vn' });
  assert.equal(d!.status, 'unsubscribed');
  assert.equal(d!.name, 'Cũ');
  assert.deepEqual(d!.topics, ['su-kien']);
  assert.ok(d!.resubscribe_requested_at instanceof Date);
});

const login = (email: string, password: string, ip: string) => post('/api/quan-tri/dang-nhap', { email, password }, ip);

test('khoá đăng nhập theo email+IP: người lạ sai 3 lần không khoá được chủ tài khoản ở IP khác', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await login('a@al.vn', 'sai-mat-khau', '10.9.9.9')).status, 401);
  assert.equal((await login('a@al.vn', PW, '10.9.9.9')).status, 429, 'IP dò vẫn bị khoá');
  assert.equal((await login('a@al.vn', PW, '10.0.4.1')).status, 200, 'chủ tài khoản ở IP khác vẫn vào');
});

test('đăng xuất huỷ phiên phía máy chủ; đổi mật khẩu làm mọi phiên cũ hết hiệu lực', async () => {
  const cookieOf = async (ip: string) => {
    const r = await login('b@al.vn', PW, ip);
    assert.equal(r.status, 200);
    return r.headers.get('set-cookie')!.split(';')[0];
  };
  const me = (c: string) => fetch(base + '/api/quan-tri/toi', { headers: { cookie: c } });

  const c1 = await cookieOf('10.0.5.1');
  assert.equal((await me(c1)).status, 200);
  assert.equal((await post('/api/quan-tri/dang-xuat', {}, '10.0.5.1', c1)).status, 200);
  assert.equal((await me(c1)).status, 401, 'cookie cũ sau đăng xuất không dùng lại được');

  const c2 = await cookieOf('10.0.5.2');
  const c3 = await cookieOf('10.0.5.3');
  assert.equal((await me(c2)).status, 200, 'hai phiên mới cùng hợp lệ');
  const { id } = (await (await me(c2)).json()) as { id: string };
  const ra = await login('a@al.vn', PW, '10.0.5.4');
  const ad = ra.headers.get('set-cookie')!.split(';')[0];
  const r = await fetch(`${base}/api/quan-tri/nguoi-dung/${id}`, {
    method: 'PATCH', headers: { cookie: ad, 'content-type': 'application/json' }, body: JSON.stringify({ password: 'mat-khau-moi-12' }),
  });
  assert.equal(r.status, 200);
  assert.equal((await me(c2)).status, 401, 'đổi mật khẩu → phiên cũ hết hiệu lực');
  assert.equal((await me(c3)).status, 401);
  assert.equal((await me(ad)).status, 200, 'phiên của admin khác không bị ảnh hưởng');
});

test('giám sát: /health báo DB và tình trạng outbox', async () => {
  const r = await fetch(base + '/health');
  assert.equal(r.status, 200);
  const h = (await r.json()) as { ok: boolean; db: string; outbox: { failed: number; pending: number; oldest_pending_min: number } };
  assert.equal(h.db, 'up');
  assert.ok(h.outbox.pending >= 1, 'các phiếu gửi ở trên đang chờ đẩy ERP');
  assert.equal(h.outbox.failed, 0);
  assert.equal(r.headers.get('x-powered-by'), null);
});
