/** Chuẩn hoá SĐT về dạng 0xxxxxxxxx (khớp validator `^0[0-9]{9}$` trong db/init-mongo.js). Sai thì trả null. */
export function normalizePhone(input: string): string | null {
  let s = input.replace(/[\s.\-()]/g, '');
  if (s.startsWith('+84')) s = '0' + s.slice(3);
  return /^0\d{9}$/.test(s) ? s : null;
}
