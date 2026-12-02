import type { Db } from 'mongodb';

/** Ngày yyMMdd (hoặc yyyyMMdd nếu `fullYear`) theo giờ Việt Nam (+07:00). */
function ymd(d: Date, fullYear = false): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', year: fullYear ? 'numeric' : '2-digit', month: '2-digit', day: '2-digit' })
    .formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return get('year') + get('month') + get('day');
}

/** Sinh mã phiếu `<tiền tố>-<yyMMdd>-<4 số>` (riêng UV: `UV-<yyyyMMdd>-<4 số>`), đếm lại mỗi ngày qua collection `counters`. */
export async function nextCode(db: Db, prefix: 'GL' | 'MV' | 'TL' | 'SK' | 'UV', now = new Date()): Promise<string> {
  const id = `${prefix}-${ymd(now, prefix === 'UV')}`;
  const doc = await db
    .collection<{ _id: string; seq: number }>('counters')
    .findOneAndUpdate({ _id: id }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return `${id}-${String(doc!.seq).padStart(4, '0')}`;
}
