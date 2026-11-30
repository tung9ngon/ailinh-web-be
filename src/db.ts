import { MongoClient, type Db } from 'mongodb';

const client = new MongoClient(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017');
let db: Db | null = null;

export async function getDb(): Promise<Db> {
  if (!db) {
    await client.connect();
    db = client.db(process.env.AILINH_DB ?? 'ailinh_web');
  }
  return db;
}

export async function closeDb(): Promise<void> {
  await client.close();
  db = null;
}
