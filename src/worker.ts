// Tiến trình worker outbox, chạy riêng với API: npm run worker
import { getDb } from './db.js';
import { startOutboxLoop } from './outbox/worker.js';

startOutboxLoop(getDb);
