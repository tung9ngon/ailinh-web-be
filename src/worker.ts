// Tiến trình worker outbox, chạy riêng với API: npm run worker
import { getDb } from './db.js';
import { runOnce } from './outbox/worker.js';

const every = Number(process.env.OUTBOX_POLL_MS) || 10_000;
let busy = false;

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const r = await runOnce(await getDb());
    if (r.synced || r.retry || r.failed || r.skipped) console.log(`[outbox] ${new Date().toISOString()}`, r);
  } catch (e) {
    console.error('[outbox] lỗi vòng xử lý', e);
  } finally {
    busy = false;
  }
}

console.log(`Ái Linh outbox worker: quét mỗi ${every / 1000}s, ERP = ${process.env.ERP_BASE_URL ?? '(chưa cấu hình)'}`);
setInterval(tick, every);
tick();
