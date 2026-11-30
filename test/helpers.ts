import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { app } from '../src/app.js';
import { getDb } from '../src/db.js';

/** Mở BE trên cổng ngẫu nhiên; chỉ cho chạy trên DB test. */
export async function startApp(): Promise<{ base: string; server: Server }> {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const db = await getDb();
  assert.equal(db.databaseName, 'ailinh_web_test', 'chỉ chạy test trên DB test');
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}

export const postJson = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export type ErrBody = { error: { code: string; message: string; fields?: Record<string, string> } };
