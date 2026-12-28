// Trang quản trị: đăng nhập, phân quyền, hộp thư phiếu, bài viết, việc làm, ảnh, tài khoản.
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { hashPassword } from '../src/admin/auth.js';
import { closeDb, getDb } from '../src/db.js';
import { postJson, startApp } from './helpers.js';

const CV_DIR = path.resolve('storage/cv-admin-test');
const UPLOAD_DIR = path.resolve('storage/uploads-test');
Object.assign(process.env, { CV_DIR, UPLOAD_DIR, LOGIN_MAX_FAILS: '3', REVALIDATE_SECRET: 'bi-mat-thu' });

let base = '';
let close = () => {};
let fe: Server;
const revalidated: string[][] = [];
const PW = 'mat-khau-thu-10';

before(async () => {
  const s = await startApp();
  base = s.base;
  close = () => s.server.close();
  // FE giả: ghi lại các lần BE yêu cầu làm mới trang
  fe = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/api/revalidate' && req.headers['x-revalidate-secret'] === 'bi-mat-thu') revalidated.push(JSON.parse(body).paths);
      res.end('{}');
    });
  }).listen(0);
  await new Promise((r) => fe.once('listening', r));
  process.env.FE_URL = `http://127.0.0.1:${(fe.address() as AddressInfo).port}`;

  const db = await getDb();
  for (const c of ['staff_users', 'requests', 'counters', 'audit_logs']) await db.collection(c).deleteMany({});
  await db.collection('articles').deleteMany({ slug: /^thu-/ });
  await db.collection('jobs').deleteMany({ slug: /^thu-/ });
  const now = new Date();
  const user = async (email: string, roles: string[]) => ({
    email, name: email.split('@')[0], roles, status: 'active', password_hash: await hashPassword(PW), last_login_at: null, created_at: now, updated_at: now,
  });
  await db.collection('staff_users').insertMany([
    await user('admin@al.vn', ['admin']), await user('bientap@al.vn', ['editor']),
    await user('kinhdoanh@al.vn', ['sales']), await user('nhansu@al.vn', ['hr']),
  ]);
  // phiếu mẫu
  await postJson(`${base}/api/lien-he/goi-lai`, { name: 'Khách A', tel: '0943888863', need: 'Báo giá' });
  await rm(CV_DIR, { recursive: true, force: true });
  await mkdir(CV_DIR, { recursive: true });
  await writeFile(path.join(CV_DIR, 'cv-thu.pdf'), '%PDF-1.4 thu');
  await db.collection('requests').insertOne({
    code: 'UV-000000-0001', type: 'job_application', status: 'moi', contact: { name: 'Ứng viên B', phone: '0912345678' },
    payload: { position: 'Nhân viên bán hàng', location: 'Bất kỳ đâu', cv: { storage_key: 'cv-thu.pdf', filename: 'CV Ứng viên.pdf', mime: 'application/pdf', size: 12 } },
    erp: { status: 'failed', attempts: 6, next_try_at: null }, created_at: now, updated_at: now,
  });
});
after(async () => {
  close();
  fe.close();
  await closeDb();
  await rm(CV_DIR, { recursive: true, force: true });
  await rm(UPLOAD_DIR, { recursive: true, force: true });
});

/** Đăng nhập, trả hàm gọi API kèm cookie phiên */
async function login(email: string, password = PW) {
  const r = await postJson(`${base}/api/quan-tri/dang-nhap`, { email, password });
  assert.equal(r.status, 200, `đăng nhập ${email}`);
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  return (p: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set('cookie', cookie);
    if (init.body && typeof init.body === 'string') headers.set('content-type', 'application/json');
    return fetch(`${base}/api/quan-tri${p}`, { ...init, headers });
  };
}
const json = (b: unknown, method = 'POST') => ({ method, body: JSON.stringify(b) });

test('đăng nhập: sai → 401; cookie httpOnly, SameSite=Strict; chưa đăng nhập → 401; cookie giả → 401', async () => {
  const bad = await postJson(`${base}/api/quan-tri/dang-nhap`, { email: 'admin@al.vn', password: 'sai' });
  assert.equal(bad.status, 401);
  const ok = await postJson(`${base}/api/quan-tri/dang-nhap`, { email: 'ADMIN@al.vn', password: PW });
  assert.equal(ok.status, 200);
  const sc = ok.headers.get('set-cookie')!;
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /SameSite=Strict/);
  assert.match(sc, /Path=\/api\/quan-tri/);
  assert.equal((await fetch(`${base}/api/quan-tri/phieu`)).status, 401);
  const forged = sc.split(';')[0].replace(/\.[^.]+$/, '.gia');
  assert.equal((await fetch(`${base}/api/quan-tri/toi`, { headers: { cookie: forged } })).status, 401);
});

test('chặn dò mật khẩu: sai 3 lần với 1 email (cấu hình thử) → 429 kể cả khi nhập đúng; email khác vẫn vào được', async () => {
  for (let i = 0; i < 3; i++) await postJson(`${base}/api/quan-tri/dang-nhap`, { email: 'nhansu@al.vn', password: 'sai' });
  const r = await postJson(`${base}/api/quan-tri/dang-nhap`, { email: 'nhansu@al.vn', password: PW });
  assert.equal(r.status, 429);
  assert.equal((await postJson(`${base}/api/quan-tri/dang-nhap`, { email: 'bientap@al.vn', password: PW })).status, 200);
});

test('phân quyền hộp thư: sales chỉ thấy phiếu khách, không tải được CV; sales không vào bài viết', async () => {
  const sales = await login('kinhdoanh@al.vn');
  const list = (await (await sales('/phieu')).json()) as any;
  assert.deepEqual(list.items.map((r: any) => r.type), ['callback']);
  assert.equal((await sales('/phieu/UV-000000-0001')).status, 404);
  assert.equal((await sales('/phieu?type=job_application')).status, 403);
  assert.equal((await sales('/bai-viet')).status, 403);
  assert.equal((await sales('/nguoi-dung')).status, 403);
});

test('hộp thư: nhận việc, đổi trạng thái, ghi chú, tìm theo SĐT; có nhật ký', async () => {
  const sales = await login('kinhdoanh@al.vn');
  const code = ((await (await sales('/phieu')).json()) as any).items[0].code;
  assert.equal((await sales(`/phieu/${code}`, json({ assignee: 'me', status: 'dang_xu_ly' }, 'PATCH'))).status, 200);
  assert.equal((await sales(`/phieu/${code}/ghi-chu`, json({ text: 'Đã gọi, hẹn thứ 5' }))).status, 201);
  assert.equal((await sales(`/phieu/${code}`, json({ status: 'khong-co' }, 'PATCH'))).status, 400);
  const d = (await (await sales(`/phieu/${code}`)).json()) as any;
  assert.equal(d.status, 'dang_xu_ly');
  assert.equal(d.assignee_name, 'kinhdoanh');
  assert.equal(d.notes[0].by_name, 'kinhdoanh');
  assert.equal(d.source.ip_hash, undefined);
  const found = (await (await sales('/phieu?q=' + encodeURIComponent('0943.888.863'))).json()) as any;
  assert.equal(found.total, 1);
  const mine = (await (await sales('/phieu?assignee=me')).json()) as any;
  assert.equal(mine.total, 1);
  assert.ok((await (await getDb()).collection('audit_logs').countDocuments({ collection: 'requests', doc_id: code })) >= 2);
});

test('hr: thấy phiếu ứng tuyển, tải CV đúng file; đẩy lại ERP chỉ khi thất bại', async () => {
  await (await getDb()).collection('staff_users').updateOne({ email: 'nhansu@al.vn' }, { $set: { email: 'nhansu2@al.vn' } }); // tránh khoá do test trước
  const hr = await login('nhansu2@al.vn');
  const list = (await (await hr('/phieu')).json()) as any;
  assert.deepEqual(list.items.map((r: any) => r.code), ['UV-000000-0001']);
  const cv = await hr('/phieu/UV-000000-0001/cv');
  assert.equal(cv.status, 200);
  assert.equal(cv.headers.get('content-type'), 'application/pdf');
  assert.match(cv.headers.get('content-disposition')!, /attachment/);
  // tên tải về: tên gốc + đuôi theo storage_key (đã kiểm byte đầu file)
  assert.match(cv.headers.get('content-disposition')!, /filename\*=UTF-8''CV%20%E1%BB%A8ng%20vi%C3%AAn\.pdf$/);
  assert.equal(await cv.text(), '%PDF-1.4 thu');

  assert.equal((await hr('/phieu/UV-000000-0001/day-lai-erp', { method: 'POST' })).status, 200);
  const doc = await (await getDb()).collection('requests').findOne({ code: 'UV-000000-0001' });
  assert.equal(doc!.erp.status, 'pending');
  assert.equal(doc!.erp.attempts, 0);
  assert.equal((await hr('/phieu/UV-000000-0001/day-lai-erp', { method: 'POST' })).status, 409);
});

const article = {
  category: 'su-kien', title: 'Sự kiện thử trang quản trị', excerpt: 'Tóm tắt sự kiện thử cho trang quản trị.',
  body: [{ type: 'h', text: 'Mục 1' }, { type: 'p', text: 'Đoạn văn có Tủ bếp.' }], cover: { src: '/img/ailinh-toa-nha.jpg', alt: 'Toà nhà' },
  read_minutes: 3, status: 'draft', event: { start: '2027-01-10T09:00:00+07:00', where: 'Showroom' }, link: { page: 'dang-ky-mau-vat', label: 'Đăng ký mẫu' },
};

test('bài viết: editor tạo nháp (không hiện công khai), đăng → hiện ở /api/tin-tuc và báo FE làm mới', async () => {
  const ed = await login('bientap@al.vn');
  assert.equal((await ed('/bai-viet', json({ ...article, slug: 'thu-su-kien' }))).status, 201);
  assert.equal((await fetch(`${base}/api/tin-tuc/thu-su-kien`)).status, 404, 'bản nháp không công khai');
  assert.equal((await ed('/bai-viet', json({ ...article, slug: 'thu-su-kien' }))).status, 409);

  revalidated.length = 0;
  const put = await ed('/bai-viet/thu-su-kien', json({ ...article, status: 'published' }, 'PUT'));
  assert.equal(put.status, 200);
  assert.equal(((await put.json()) as any).revalidated, true);
  assert.deepEqual(revalidated, [['/tin-tuc', '/tin-tuc/thu-su-kien']]);

  const pub = (await (await fetch(`${base}/api/tin-tuc/thu-su-kien`)).json()) as any;
  assert.equal(pub.event.where, 'Showroom');
  const search = (await (await fetch(`${base}/api/tin-tuc?q=` + encodeURIComponent('quan tri'))).json()) as any;
  assert.ok(search.items.some((a: any) => a.slug === 'thu-su-kien'), 'tìm không dấu theo tiêu đề');
  const logs = await (await getDb()).collection('audit_logs').find({ collection: 'articles', doc_id: 'thu-su-kien' }).sort({ at: 1, _id: 1 }).toArray();
  assert.deepEqual(logs.map((l) => l.action), ['create', 'publish']);
});

test('bài viết: kiểm dữ liệu – sự kiện ngoài chuyên mục Sự kiện, ảnh ngoài site, trang liên kết lạ, slug có dấu', async () => {
  const ed = await login('bientap@al.vn');
  const fields = async (b: object) => ((await (await ed('/bai-viet', json({ ...article, ...b }))).json()) as any).error.fields;
  assert.ok((await fields({ slug: 'thu-2', category: 'cam-nang' })).event);
  assert.ok((await fields({ slug: 'thu-3', cover: { src: 'https://x.com/a.jpg', alt: '' } })).cover);
  assert.ok((await fields({ slug: 'Thử có dấu' })).slug);
  const r = await ed('/bai-viet', json({ ...article, slug: 'thu-4', link: { page: 'khong-co', label: 'x' } }));
  assert.equal(r.status, 400);
});

test('bài viết: SEO riêng từng bài – lưu, trả ra công khai, xoá về mặc định, chặn quá dài / ảnh ngoài site', async () => {
  const ed = await login('bientap@al.vn');
  const a = { ...article, slug: 'thu-seo', status: 'published' };
  const pub = async () => (await (await fetch(`${base}/api/tin-tuc/thu-seo`)).json()) as any;
  assert.equal((await ed('/bai-viet', json({ ...a, seo: { title: ' Tiêu đề Google ', description: 'Mô tả Google', og_image: null } }))).status, 201);
  assert.deepEqual((await pub()).seo, { title: 'Tiêu đề Google', description: 'Mô tả Google' });
  assert.equal((await ed('/bai-viet/thu-seo', json({ ...a, seo: { og_image: '/img/ailinh-toa-nha.jpg' } }, 'PUT'))).status, 200);
  assert.deepEqual((await pub()).seo, { og_image: '/img/ailinh-toa-nha.jpg' });
  assert.equal((await ed('/bai-viet/thu-seo', json({ ...a, seo: null }, 'PUT'))).status, 200);
  assert.deepEqual((await pub()).seo, {});
  for (const seo of [{ title: 'a'.repeat(71) }, { description: 'a'.repeat(171) }, { og_image: 'https://x.com/a.jpg' }]) {
    const r = await ed('/bai-viet/thu-seo', json({ ...a, seo }, 'PUT'));
    assert.equal(r.status, 400);
    assert.ok(((await r.json()) as any).error.fields.seo);
  }
});

test('việc làm: hr tạo vị trí mở → hiện ở /api/viec-lam; editor không được', async () => {
  const hr = await login('nhansu2@al.vn');
  const job = { group: 'kho', title: 'Thủ kho thử', summary: 'Quản lý xuất nhập kho thử nghiệm.', duties: ['Kiểm đếm'], requirements: ['Cẩn thận'], status: 'open', order: 9 };
  assert.equal((await hr('/viec-lam', json({ ...job, slug: 'thu-thu-kho' }))).status, 201);
  const pub = (await (await fetch(`${base}/api/viec-lam`)).json()) as any;
  assert.ok(pub.items.some((j: any) => j.slug === 'thu-thu-kho'));
  assert.equal((await hr('/viec-lam/thu-thu-kho', json({ ...job, status: 'closed' }, 'PUT'))).status, 200);
  assert.ok(!((await (await fetch(`${base}/api/viec-lam`)).json()) as any).items.some((j: any) => j.slug === 'thu-thu-kho'));
  const ed = await login('bientap@al.vn');
  assert.equal((await ed('/viec-lam')).status, 403);
});

test('ảnh: tải png → /uploads/… xem được công khai; file không phải ảnh → 400; sales không tải được', async () => {
  const ed = await login('bientap@al.vn');
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const fd = new FormData();
  fd.append('file', new Blob([png], { type: 'image/png' }), 'anh.png');
  const r = await ed('/anh', { method: 'POST', body: fd });
  assert.equal(r.status, 201);
  const { src } = (await r.json()) as { src: string };
  assert.match(src, /^\/uploads\/[0-9a-f-]+\.png$/);
  const img = await fetch(base + src);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');

  const bad = new FormData();
  bad.append('file', new Blob(['<svg onload=alert(1)>'], { type: 'image/svg+xml' }), 'x.svg');
  assert.equal((await ed('/anh', { method: 'POST', body: bad })).status, 400);
  const sales = await login('kinhdoanh@al.vn');
  assert.equal((await sales('/anh', { method: 'POST', body: fd })).status, 403);
});

test('tài khoản: admin tạo/khoá; khoá rồi thì phiên cũ hết hiệu lực; không khoá được admin cuối cùng', async () => {
  const ad = await login('admin@al.vn');
  const c = await ad('/nguoi-dung', json({ email: 'moi@al.vn', name: 'Người mới', roles: ['sales'], password: 'ngan' }));
  assert.equal(c.status, 400, 'mật khẩu ngắn');
  const ok = await ad('/nguoi-dung', json({ email: 'moi@al.vn', name: 'Người mới', roles: ['sales'], password: PW }));
  assert.equal(ok.status, 201);
  const { id } = (await ok.json()) as { id: string };
  const list = (await (await ad('/nguoi-dung')).json()) as any;
  assert.ok(list.items.every((u: any) => u.password_hash === undefined));

  const moi = await login('moi@al.vn');
  assert.equal((await moi('/toi')).status, 200);
  assert.equal((await ad(`/nguoi-dung/${id}`, json({ status: 'disabled' }, 'PATCH'))).status, 200);
  assert.equal((await moi('/toi')).status, 401, 'khoá có hiệu lực ngay');

  const me = (await (await ad('/toi')).json()) as { id: string };
  assert.equal((await ad(`/nguoi-dung/${me.id}`, json({ status: 'disabled' }, 'PATCH'))).status, 409);
});

test('đăng xuất xoá cookie', async () => {
  const r = await fetch(`${base}/api/quan-tri/dang-xuat`, { method: 'POST' });
  assert.match(r.headers.get('set-cookie')!, /al_admin=;/);
});
