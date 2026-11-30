/**
 * Báo FE (Next.js) làm mới trang ngay sau khi lưu nội dung – thay cho chờ ISR 5 phút (plan FE mục 5).
 * Gọi POST {FE_URL}/api/revalidate với header x-revalidate-secret. Lỗi không chặn việc lưu: trang vẫn tự làm mới theo ISR.
 */
export async function revalidate(paths: string[], opts: { layout?: boolean } = {}): Promise<boolean> {
  const fe = process.env.FE_URL ?? 'http://localhost:3000';
  const key = process.env.REVALIDATE_SECRET;
  if (!key) return false;
  try {
    const r = await fetch(`${fe.replace(/\/$/, '')}/api/revalidate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-revalidate-secret': key },
      body: JSON.stringify({ paths, layout: !!opts.layout }), // layout: làm mới mọi trang (cài đặt site, menu, SEO)
      signal: AbortSignal.timeout(5000),
    });
    return r.ok;
  } catch {
    return false;
  }
}
