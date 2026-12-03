// B3 – 4 API form còn lại: mẫu vật, đăng ký sự kiện, bản tin, ứng tuyển.
import assert from 'node:assert/strict';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { closeDb, getDb } from '../src/db.js';
import { todayVN } from '../src/lib/text.js';
import { postJson, startApp, type ErrBody } from './helpers.js';

const CV_DIR = path.resolve('storage/cv-test');
process.env.CV_DIR = CV_DIR;
process.env.CV_MAX_MB = '1';

let base = '';
let close = () => {};
const day = 86_400_000;
const tomorrow = todayVN(new Date(Date.now() + day));

before(async () => {
  const s = await startApp();
  base = s.base;
  close = () => s.server.close();
  const db = await getDb();
  await rm(CV_DIR, { recursive: true, force: true });
  for (const c of ['requests', 'counters', 'articles', 'newsletter_subscribers', 'jobs']) await db.collection(c).deleteMany({});
  const ev = (slug: string, start: number, extra: object = {}) => ({
    slug, category: 'su-kien', title: 'Sự kiện ' + slug, status: 'published', published_at: new Date(Date.now() - day),
    event: { start: new Date(Date.now() + start), registration_open: true, ...extra }, created_at: new Date(), updated_at: new Date(),
  });
  await db.collection('articles').insertMany([ev('sap-toi', 7 * day), ev('da-qua', -2 * day), ev('dong-dk', 7 * day, { registration_open: false })]);
  await db.collection('jobs').insertOne({ slug: 'nv-kd', group: 'ban', title: 'Nhân viên kinh doanh', status: 'open', order: 1 });
});
after(async () => {
  close();
  await closeDb();
  await rm(CV_DIR, { recursive: true, force: true });
});

const mv = (o: object = {}) => ({
  tel: '0943 888 863', name: 'Đại lý A', org: 'Công ty A', role: 'Đại lý', recv: 'sr', addr: '', date: tomorrow, note: '',
  items: [{ code: 'MC 2120', kind: 'chip', qty: 2 }, { code: 'Melamine', kind: 'cat', qty: 1 }], ...o,
});

test('mẫu vật: gửi đúng → MV-…, lưu đúng nơi nhận/ngày', async () => {
  const r = await postJson(`${base}/api/mau-vat/dang-ky`, mv());
  assert.equal(r.status, 201);
  const { id } = (await r.json()) as { id: string };
  assert.match(id, /^MV-\d{6}-0001$/);
  const doc = await (await getDb()).collection('requests').findOne({ code: id });
  assert.equal(doc!.payload.recv, 'showroom_bn');
  assert.equal(doc!.payload.address, null);
  assert.equal(doc!.contact.org, 'Công ty A');
  assert.equal(todayVN(doc!.payload.date_needed), tomorrow);
});

test('mẫu vật: quy tắc prototype – địa chỉ công trình, ngày, tổng 20 mẫu, qty 1–10', async () => {
  const bad = async (o: object) => ((await (await postJson(`${base}/api/mau-vat/dang-ky`, mv(o))).json()) as ErrBody).error.fields!;
  assert.ok((await bad({ recv: 'ct', addr: 'ngắn' })).addr);
  assert.ok((await bad({ date: todayVN() })).date, 'ngày nhận phải từ ngày mai');
  assert.ok((await bad({ items: [{ code: 'A', kind: 'tam', qty: 10 }, { code: 'B', kind: 'tam', qty: 10 }, { code: 'C', kind: 'tam', qty: 1 }] })).items);
  assert.ok((await bad({ items: [{ code: 'A', kind: 'tam', qty: 11 }] })).items);
  assert.ok((await bad({ items: [] })).items);
  assert.ok((await bad({ role: 'Khác' })).role);
  const ok = await postJson(`${base}/api/mau-vat/dang-ky`, mv({ recv: 'ct', addr: 'Số 1 Lạc Long Quân', date: '' }));
  assert.equal(ok.status, 201);
});

test('đăng ký sự kiện: đúng → SK-…; đã qua / đóng đăng ký → 409; không có → 404; quá 20 người → 400', async () => {
  const body = { slug: 'sap-toi', name: 'Khách B', tel: '0912345678', n: 3 };
  const r = await postJson(`${base}/api/tin-tuc/dang-ky`, body);
  assert.equal(r.status, 201);
  const { id } = (await r.json()) as { id: string };
  assert.match(id, /^SK-\d{6}-0001$/);
  const doc = await (await getDb()).collection('requests').findOne({ code: id });
  assert.equal(doc!.payload.attendees, 3);
  assert.equal((await postJson(`${base}/api/tin-tuc/dang-ky`, { ...body, slug: 'da-qua' })).status, 409);
  assert.equal((await postJson(`${base}/api/tin-tuc/dang-ky`, { ...body, slug: 'dong-dk' })).status, 409);
  assert.equal((await postJson(`${base}/api/tin-tuc/dang-ky`, { ...body, slug: 'khong-co' })).status, 404);
  assert.equal((await postJson(`${base}/api/tin-tuc/dang-ky`, { ...body, n: 21 })).status, 400);
});

test('bản tin: email/SĐT, gửi lại thì cập nhật chứ không nhân đôi', async () => {
  const col = (await getDb()).collection('newsletter_subscribers');
  assert.equal((await postJson(`${base}/api/tin-tuc/ban-tin`, { name: 'C', contact: 'Khach@Email.vn', topics: ['su-kien'] })).status, 201);
  assert.equal((await postJson(`${base}/api/tin-tuc/ban-tin`, { contact: 'khach@email.vn', topics: ['su-kien', 'cam-nang'] })).status, 201);
  assert.equal((await postJson(`${base}/api/tin-tuc/ban-tin`, { contact: '0943.8888.63', topics: [] })).status, 201);
  assert.equal(await col.countDocuments(), 2);
  assert.deepEqual((await col.findOne({ contact: 'khach@email.vn' }))!.topics, ['su-kien', 'cam-nang']);
  assert.equal((await col.findOne({ contact: '0943888863' }))!.contact_type, 'phone');
  assert.equal((await postJson(`${base}/api/tin-tuc/ban-tin`, { contact: 'abc' })).status, 400);
  assert.equal((await postJson(`${base}/api/tin-tuc/ban-tin`, { contact: 'a@b.vn', topics: ['la'] })).status, 400);
});

const apply = (fields: Record<string, string>, file?: { name: string; bytes: Uint8Array; type: string }) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append('cv', new Blob([file.bytes], { type: file.type }), file.name);
  return fetch(`${base}/api/tuyen-dung/ung-tuyen`, { method: 'POST', body: fd });
};
const person = { name: 'Ứng viên D', tel: '0987654321', pos: 'Nhân viên kinh doanh', loc: 'Showroom Bắc Ninh', msg: 'Đi làm ngay' };
const pdf = new TextEncoder().encode('%PDF-1.4\n% thử\n');

test('ứng tuyển: có CV pdf thật → UV-…, file nằm trong CV_DIR, gắn đúng vị trí', async () => {
  const r = await apply(person, { name: 'ẢNH THẺ Ứng viên.pdf', bytes: pdf, type: 'application/pdf' });
  assert.equal(r.status, 201);
  const { id } = (await r.json()) as { id: string };
  assert.match(id, /^UV-\d{8}-0001$/);
  const doc = await (await getDb()).collection('requests').findOne({ code: id });
  assert.ok(doc!.payload.job_id, 'gắn job_id theo tên vị trí đang mở');
  assert.equal(doc!.payload.cv.mime, 'application/pdf');
  assert.equal(doc!.payload.cv.filename, 'ẢNH THẺ Ứng viên.pdf', 'tên file tiếng Việt giữ nguyên dấu (trình duyệt gửi UTF-8)');
  assert.deepEqual(await readdir(CV_DIR), [doc!.payload.cv.storage_key]);
  // không CV, vị trí ngoài danh sách
  const r2 = await apply({ ...person, pos: 'Vị trí khác', loc: '' });
  assert.equal(r2.status, 201);
});

test('ứng tuyển: CV giả đuôi pdf, sai định dạng, quá dung lượng → 400 trường cv', async () => {
  const cvErr = async (file: { name: string; bytes: Uint8Array; type: string }) => {
    const r = await apply(person, file);
    assert.equal(r.status, 400);
    return ((await r.json()) as ErrBody).error.fields!.cv;
  };
  assert.ok(await cvErr({ name: 'cv.pdf', bytes: new TextEncoder().encode('không phải pdf'), type: 'application/pdf' }));
  assert.ok(await cvErr({ name: 'cv.exe', bytes: pdf, type: 'application/octet-stream' }));
  assert.ok(await cvErr({ name: 'cv.pdf', bytes: new Uint8Array(1024 * 1024 + 1).fill(0x25), type: 'application/pdf' }));
  assert.equal((await readdir(CV_DIR)).length, 1, 'không lưu file bị từ chối');
});

test('ứng tuyển: tên CV rất dài giấu đuôi khác ("….cmd.pdf") → tên lưu vẫn kết thúc bằng đuôi đã kiểm', async () => {
  const name = 'CV_Nguyen_Van_A' + '_'.repeat(181) + '.cmd' + '.pdf';
  const r = await apply(person, { name, bytes: pdf, type: 'application/pdf' });
  assert.equal(r.status, 201);
  const { id } = (await r.json()) as { id: string };
  const doc = await (await getDb()).collection('requests').findOne({ code: id });
  assert.match(doc!.payload.cv.filename, /\.pdf$/);
  assert.ok(doc!.payload.cv.filename.length <= 200);
});
