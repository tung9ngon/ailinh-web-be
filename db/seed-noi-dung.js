// Nạp nội dung ban đầu (bài viết, vị trí tuyển dụng, "Người Ái Linh", lãnh đạo, banner trang chủ) từ db/seed/noi-dung.json.
// Nguồn: prototype "Ái Linh – Website tổng" – xem trường _nguon trong file JSON.
// Chạy sau db/init-mongo.js:  mongosh "<connection-string>" db/seed-noi-dung.js
// Chạy lại được: theo slug (bài viết, việc làm), kind + name (người), placement + ảnh (banner).
// Mặc định CHỈ THÊM bản ghi còn thiếu, không ghi đè nội dung đã sửa qua trang quản trị; ghi đè: AILINH_SEED_OVERWRITE=1.
const fs = require('fs');
const path = require('path');
const DB_NAME = (typeof process !== 'undefined' && process.env.AILINH_DB) || 'ailinh_web';
db = db.getSiblingDB(DB_NAME);

const file = path.join(process.env.AILINH_SEED_DIR || path.resolve('db/seed'), 'noi-dung.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const now = new Date();
const d = (v) => (v ? new Date(v) : null);
const OVERWRITE = process.env.AILINH_SEED_OVERWRITE === '1';
const put = (coll, filter, doc) =>
  db.getCollection(coll).updateOne(filter, OVERWRITE ? { $set: doc, $setOnInsert: { created_at: now } } : { $setOnInsert: { ...doc, created_at: now } }, { upsert: true });

for (const a of data.articles) {
  const doc = { ...a, published_at: d(a.published_at), updated_at: now };
  if (a.event) doc.event = { ...a.event, start: d(a.event.start), end: d(a.event.end) };
  put('articles', { slug: a.slug }, doc);
}
for (const j of data.jobs) {
  put('jobs', { slug: j.slug }, { ...j, published_at: d(j.published_at), updated_at: now });
}
for (const p of data.people) {
  put('people', { kind: p.kind, name: p.name }, { ...p, updated_at: now });
}
for (const b of data.banners ?? []) {
  // không upsert được vì khoá nằm trong `image` – kiểm tra rồi thêm / ghi đè
  const key = { placement: b.placement, 'image.src': b.image.src };
  const doc = { ...b, start_at: d(b.start_at), end_at: d(b.end_at), updated_at: now };
  if (!db.banners.findOne(key)) db.banners.insertOne({ ...doc, created_at: now });
  else if (OVERWRITE) db.banners.updateOne(key, { $set: doc });
}
print(`Xong ${DB_NAME}: ${data.articles.length} bài viết, ${data.jobs.length} vị trí, ${data.people.length} người, ${(data.banners ?? []).length} banner${OVERWRITE ? ' (ghi đè)' : ''}`);
