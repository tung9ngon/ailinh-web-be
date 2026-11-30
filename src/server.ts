import { app } from './app.js';

// Bản chạy thật: thiếu khoá bí mật thì dừng ngay lúc khởi động, không chờ tới lần đăng nhập/gửi form đầu tiên (B6)
if (process.env.NODE_ENV === 'production') {
  const missing = [
    (process.env.SESSION_SECRET ?? '').length < 32 && 'SESSION_SECRET (≥ 32 ký tự)',
    !process.env.IP_HASH_SALT && 'IP_HASH_SALT',
    !process.env.REVALIDATE_SECRET && 'REVALIDATE_SECRET',
  ].filter(Boolean);
  if (missing.length) {
    console.error(`Thiếu biến môi trường: ${missing.join(', ')}`);
    process.exit(1);
  }
}

const port = Number(process.env.PORT ?? 4000);
// HOST mặc định 127.0.0.1: BE chỉ nhận request qua Next/proxy trên cùng máy (plan B6)
const host = process.env.HOST ?? '127.0.0.1';
app.listen(port, host, () => console.log(`Ái Linh BE: http://${host}:${port}`));
