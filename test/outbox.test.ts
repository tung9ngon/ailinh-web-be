// B3 – tiêu chí plan: "Tắt ERP giả lập: form vẫn trả mã phiếu, erp.status = pending; bật lại: chuyển synced".
import assert from 'node:assert/strict';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import { ObjectId } from 'mongodb';
import { fakeErp } from '../src/dev/fake-erp.js';
import { closeDb, getDb } from '../src/db.js';
import { runOnce } from '../src/outbox/worker.js';
import { postJson, startApp } from './helpers.js';

let base = '';
let close = () => {};
let erpPort = 0;
let erp: Server | null = null;
let erpApp = fakeErp();
const CV_DIR = path.resolve('storage/cv-outbox-test');
process.env.CV_DIR = CV_DIR;
/** Bản ghi ERP giả lập đã nhận qua /api/resource/{doctype}. */
const erpDocs = (doctype: string) => (erpApp.locals.docs as Map<string, Record<string, any>[]>).get(doctype)!;

const startErp = async () => {
  erpApp = fakeErp();
  erp = erpApp.listen(erpPort);
  await new Promise((r) => erp!.once('listening', r));
  erpPort = (erp.address() as AddressInfo).port;
  process.env.ERP_BASE_URL = `http://127.0.0.1:${erpPort}`;
};
const stopErp = async () => {
  await new Promise((r) => erp!.close(r));
  erp = null;
};
/** Giả như đã hết thời gian chờ thử lại. */
const makeDue = async () => (await getDb()).collection('requests').updateMany({ 'erp.status': 'pending' }, { $set: { 'erp.next_try_at': new Date(0) } });

before(async () => {
  const s = await startApp();
  base = s.base;
  close = () => s.server.close();
  const db = await getDb();
  for (const c of ['requests', 'counters', 'integration_logs']) await db.collection(c).deleteMany({});
  process.env.ERP_API_KEY = 'gia-lap';
  process.env.ERP_API_SECRET = 'gia-lap';
  process.env.OUTBOX_RETRY_DELAYS_MIN = '1,5';
  await startErp(); // lấy một cổng trống, rồi tắt để mô phỏng ERP chết
  await stopErp();
  await rm(CV_DIR, { recursive: true, force: true });
  await mkdir(CV_DIR, { recursive: true });
  await writeFile(path.join(CV_DIR, 'cv-thu.pdf'), '%PDF-1.4 thu');
});
after(async () => {
  await rm(CV_DIR, { recursive: true, force: true });
  close();
  if (erp) await stopErp();
  await closeDb();
});

test('ERP tắt: form vẫn trả mã, phiếu ở pending, hẹn thử lại sau 1 phút, có log lỗi', async () => {
  const r = await postJson(`${base}/api/lien-he/goi-lai`, { name: 'Khách E', tel: '0943888863', need: 'Báo giá' });
  assert.equal(r.status, 201);
  const { id } = (await r.json()) as { id: string };

  const t0 = Date.now();
  const res = await runOnce(await getDb());
  assert.deepEqual(res, { synced: 0, retry: 1, failed: 0, skipped: 0 });
  const db = await getDb();
  const doc = await db.collection('requests').findOne({ code: id });
  assert.equal(doc!.erp.status, 'pending');
  assert.equal(doc!.erp.attempts, 1);
  assert.match(doc!.erp.last_error, /Không kết nối được ERP/);
  const wait = doc!.erp.next_try_at.getTime() - t0;
  assert.ok(wait >= 59_000 && wait <= 61_000, `chờ ~1 phút, thực tế ${wait} ms`);
  const log = await db.collection('integration_logs').findOne({ request_ref: id });
  assert.equal(log!.ok, false);
  assert.equal(log!.operation, 'Lead');

  // chưa đến hạn thì không gửi lại
  assert.deepEqual(await runOnce(db), { synced: 0, retry: 0, failed: 0, skipped: 0 });
});

test('ERP bật lại: đến hạn thử lại → synced, lưu mã chứng từ ERP', async () => {
  await startErp();
  await makeDue();
  const db = await getDb();
  assert.deepEqual(await runOnce(db), { synced: 1, retry: 0, failed: 0, skipped: 0 });
  const doc = await db.collection('requests').findOne({ type: 'callback' });
  assert.equal(doc!.erp.status, 'synced');
  assert.equal(doc!.erp.attempts, 2);
  assert.equal(doc!.erp.name, 'GIA-LAP-00001');
  assert.equal(doc!.erp.next_try_at, null);
  assert.ok(doc!.erp.synced_at instanceof Date);
});

test('gọi lại → Lead qua API chuẩn, đủ trường; gửi lại cùng phiếu không tạo Lead mới', async () => {
  const db = await getDb();
  const doc = await db.collection('requests').findOne({ type: 'callback' });
  const leads = erpDocs('Lead');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].first_name, 'Khách E');
  assert.equal(leads[0].mobile_no, '0943888863');
  assert.equal(leads[0].custom_web_code, doc!.code);
  assert.match(leads[0].notes[0].note, /gọi lại\. Nhu cầu: Báo giá/);
  assert.match(leads[0].notes[0].note, new RegExp(doc!.code));
  assert.equal('email_id' in leads[0], false);
  assert.equal(doc!.erp.doctype, 'Lead');

  // gửi lặp (vd mất phản hồi lần trước) → tìm thấy theo web_code, trả lại đúng Lead cũ
  await db.collection('requests').updateOne({ _id: doc!._id }, { $set: { 'erp.status': 'pending', 'erp.next_try_at': new Date(0) } });
  assert.deepEqual(await runOnce(db), { synced: 1, retry: 0, failed: 0, skipped: 0 });
  assert.equal((await db.collection('requests').findOne({ _id: doc!._id }))!.erp.name, 'GIA-LAP-00001');
  assert.equal(erpDocs('Lead').length, 1);
});

test('đăng ký sự kiện → Lead gắn Campaign của bài, ghi tên sự kiện và số người', async () => {
  const db = await getDb();
  const article_id = new ObjectId();
  await db.collection('articles').insertOne({ _id: article_id, title: 'Sự kiện thử outbox', event: { start: new Date('2026-12-05T02:00:00Z'), erp_campaign: 'CAMP-THU' } }, { bypassDocumentValidation: true }); // chỉ cần title, event cho worker
  const now = new Date();
  await db.collection('requests').insertOne({
    code: 'SK-000000-0001', type: 'event_registration', status: 'moi', contact: { name: 'Khách K', phone: '0912000111' },
    payload: { article_id, article_slug: 'su-kien-thu-outbox', attendees: 3 },
    erp: { status: 'pending', attempts: 0, next_try_at: now }, created_at: now, updated_at: now,
  });
  assert.deepEqual(await runOnce(db), { synced: 1, retry: 0, failed: 0, skipped: 0 });
  await db.collection('articles').deleteOne({ _id: article_id });
  const l = erpDocs('Lead').find((d) => d.custom_web_code === 'SK-000000-0001')!;
  assert.equal(l.campaign_name, 'CAMP-THU');
  assert.match(l.notes[0].note, /"Sự kiện thử outbox" \(bắt đầu 05\/12\/2026 09:00\)\. Số người: 3/);
});

test('ứng tuyển không có email → ERP từ chối (email_id bắt buộc), phiếu chờ thử lại', async () => {
  const db = await getDb();
  const now = new Date();
  await db.collection('requests').insertOne({
    code: 'UV-000000-0009', type: 'job_application', status: 'moi', contact: { name: 'Ứng viên C', phone: '0912345670' },
    payload: { position: 'Kế toán', location: 'Bất kỳ đâu' },
    erp: { status: 'pending', attempts: 0, next_try_at: now }, created_at: now, updated_at: now,
  });
  assert.deepEqual(await runOnce(db), { synced: 0, retry: 1, failed: 0, skipped: 0 });
  const d = await db.collection('requests').findOne({ code: 'UV-000000-0009' });
  assert.match(d!.erp.last_error, /HTTP 417.*email_id/);
  assert.equal(erpDocs('Job Applicant').length, 0);
  await db.collection('requests').deleteOne({ _id: d!._id });
});

test('ứng tuyển có email → tải CV (riêng tư) rồi tạo Job Applicant gắn CV', async () => {
  const db = await getDb();
  const now = new Date();
  await db.collection('requests').insertOne({
    code: 'UV-000000-0010', type: 'job_application', status: 'moi', contact: { name: 'Ứng viên D', phone: '0912345671', email: 'd@vd.vn' },
    payload: { position: 'Nhân viên bán hàng', location: 'Showroom Bắc Ninh', message: 'Mong được làm việc', cv: { storage_key: 'cv-thu.pdf', filename: 'CV D.pdf', mime: 'application/pdf', size: 12 } },
    erp: { status: 'pending', attempts: 0, next_try_at: now }, created_at: now, updated_at: now,
  });
  assert.deepEqual(await runOnce(db), { synced: 1, retry: 0, failed: 0, skipped: 0 });
  const [ja] = erpDocs('Job Applicant');
  assert.equal(ja.applicant_name, 'Ứng viên D');
  assert.equal(ja.email_id, 'd@vd.vn');
  assert.equal(ja.phone_number, '0912345671');
  assert.equal(ja.source, 'Website Listing');
  assert.equal(ja.notes, 'Vị trí: Nhân viên bán hàng · Nơi làm việc: Showroom Bắc Ninh');
  assert.equal(ja.cover_letter, 'Mong được làm việc');
  assert.equal(ja.resume_attachment, '/private/files/CV%20D.pdf');
  assert.deepEqual(erpApp.locals.files, [{ file_name: 'CV D.pdf', size: 12, is_private: '1' }]);
  const d = await db.collection('requests').findOne({ code: 'UV-000000-0010' });
  assert.equal(d!.erp.doctype, 'Job Applicant');
  assert.equal((await db.collection('integration_logs').findOne({ request_ref: 'UV-000000-0010' }))!.operation, 'Job Applicant');
});

test('hết số lần thử lại → failed (1 lần đầu + 2 lần thử lại theo cấu hình "1,5")', async () => {
  await stopErp();
  const r = await postJson(`${base}/api/lien-he/goi-lai`, { name: 'Khách F', tel: '0912345678', need: 'Báo giá' });
  const { id } = (await r.json()) as { id: string };
  const db = await getDb();
  const states = [];
  for (let i = 0; i < 3; i++) {
    await makeDue();
    await runOnce(db);
    const d = await db.collection('requests').findOne({ code: id });
    states.push(`${d!.erp.status}/${d!.erp.attempts}`);
  }
  assert.deepEqual(states, ['pending/1', 'pending/2', 'failed/3']);
  const d = await db.collection('requests').findOne({ code: id });
  assert.equal(d!.erp.next_try_at, null);
  assert.equal(await db.collection('integration_logs').countDocuments({ request_ref: id, ok: false }), 3);
});

test('mỗi loại phiếu gửi đúng method; phiếu đặt giữ (giai đoạn sau) → skipped', async () => {
  await startErp();
  const db = await getDb();
  await db.collection('requests').deleteMany({});
  await postJson(`${base}/api/mau-vat/dang-ky`, {
    tel: '0943888863', name: 'Đại lý G', role: 'Đại lý', recv: 'kho', items: [{ code: 'MC 1', kind: 'chip', qty: 1 }],
  });
  const now = new Date();
  await db.collection('requests').insertOne({
    code: 'TL-000000-0001', type: 'clearance_hold', status: 'moi', contact: { name: 'Khách H', phone: '0943888863' },
    payload: { recv: 'showroom_bn', lines: [{ item_code: 'X', qty: 1, rate: 1000 }] },
    erp: { status: 'pending', attempts: 0, next_try_at: now }, created_at: now, updated_at: now,
  });
  assert.deepEqual(await runOnce(db), { synced: 1, retry: 0, failed: 0, skipped: 1 });
  assert.equal((await db.collection('requests').findOne({ type: 'clearance_hold' }))!.erp.status, 'skipped');
  assert.equal((await db.collection('integration_logs').find({ ok: true }).sort({ created_at: -1 }).next())!.operation, 'ailinh_mau_vat');
});
