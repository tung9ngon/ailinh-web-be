// Chạy: npm test (dùng DB ailinh_web_test, khởi tạo bằng db/init-mongo.js trước khi test)
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { app } from '../src/app.js';
import { closeDb, getDb } from '../src/db.js';
import { normalizePhone } from '../src/lib/phone.js';

let base = '';
const server = app.listen(0);

before(async () => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const db = await getDb();
  assert.equal(db.databaseName, 'ailinh_web_test', 'chỉ chạy test trên DB test');
  await db.collection('requests').deleteMany({});
  await db.collection('counters').deleteMany({});
});
after(async () => {
  server.close();
  await closeDb();
});

const post = (body: unknown) =>
  fetch(`${base}/api/lien-he/goi-lai`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('chuẩn hoá SĐT', () => {
  assert.equal(normalizePhone('0943 888 863'), '0943888863');
  assert.equal(normalizePhone('0943.8888.63'), '0943888863');
  assert.equal(normalizePhone('+84943888863'), '0943888863');
  assert.equal(normalizePhone('094388886'), null);
  assert.equal(normalizePhone('1943888863'), null);
});

test('health báo DB đang chạy', async () => {
  const r = await fetch(`${base}/health`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, db: 'up', outbox: { failed: 0, pending: 0, oldest_pending_min: 0 } });
});

test('gửi đúng → 201, mã GL-yyMMdd-0001 rồi 0002, bản ghi lưu đúng', async () => {
  const r1 = await post({ name: '  Nguyễn Văn A ', tel: '0943 888 863', need: 'Báo giá' });
  assert.equal(r1.status, 201);
  const { id } = (await r1.json()) as { id: string };
  assert.match(id, /^GL-\d{6}-0001$/);

  const r2 = await post({ name: 'Trần B', tel: '0912345678', need: 'Hợp tác đại lý' });
  assert.match(((await r2.json()) as { id: string }).id, /^GL-\d{6}-0002$/);

  const doc = await (await getDb()).collection('requests').findOne({ code: id });
  assert.ok(doc);
  assert.equal(doc.type, 'callback');
  assert.equal(doc.status, 'moi');
  assert.equal(doc.contact.name, 'Nguyễn Văn A');
  assert.equal(doc.contact.phone, '0943888863');
  assert.equal(doc.payload.need, 'Báo giá');
  assert.equal(doc.erp.status, 'pending');
  assert.equal(typeof doc.source.ip_hash, 'string'); // không lưu IP thô
});

test('nhập sai → 400, báo đúng từng trường, không lưu', async () => {
  const db = await getDb();
  const before = await db.collection('requests').countDocuments();
  const r = await post({ name: 'A', tel: '12345', need: 'Khác' });
  assert.equal(r.status, 400);
  const body = (await r.json()) as { error: { code: string; fields: Record<string, string> } };
  assert.equal(body.error.code, 'validation'); // định dạng lỗi theo plan BE mục 3
  assert.deepEqual(Object.keys(body.error.fields).sort(), ['name', 'need', 'tel']);
  assert.equal(await db.collection('requests').countDocuments(), before);
});

test('thiếu body / JSON hỏng → 400', async () => {
  assert.equal((await post({})).status, 400);
  const r = await fetch(`${base}/api/lien-he/goi-lai`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{x' });
  assert.equal(r.status, 400);
});
