import type { ObjectId } from 'mongodb';
import { getDb } from '../db.js';

type Action = 'create' | 'update' | 'delete' | 'publish' | 'export' | 'login';

/** Ghi nhật ký thao tác quản trị vào `audit_logs` (plan BE mục 6). */
export async function audit(actor: ObjectId, action: Action, collection: string, docId: unknown, changes?: Record<string, unknown>) {
  await (await getDb()).collection('audit_logs').insertOne({
    actor_id: actor,
    action,
    collection,
    doc_id: docId,
    ...(changes ? { changes } : {}),
    at: new Date(),
  });
}
