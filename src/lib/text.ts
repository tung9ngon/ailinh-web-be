/** Bỏ dấu tiếng Việt + chữ thường – khớp trường `search_text` (tìm không dấu). */
export function unaccent(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Ngày yyyy-mm-dd hôm nay theo giờ Việt Nam. */
export function todayVN(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(d);
}
