/**
 * Tạo hoặc đặt lại mật khẩu tài khoản nhân viên trang quản trị.
 *   npm run staff:create -- <email> "<Họ tên>" <vai trò,vai trò>      (vai trò: admin, editor, sales, hr)
 * Mật khẩu nhập ẩn trên màn hình (không ghi vào lịch sử lệnh). Email đã có thì cập nhật tên, vai trò, mật khẩu.
 */
import { createInterface } from 'node:readline';
import { hashPassword } from '../admin/auth.js';
import { closeDb, getDb } from '../db.js';

const ROLES = ['admin', 'editor', 'sales', 'hr'];

function askHidden(q: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void };
    let asked = false;
    out._writeToOutput = (s: string) => {
      if (!asked) { process.stdout.write(s); asked = true; }
    };
    rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}

async function main() {
  const [email, name, rolesArg] = process.argv.slice(2);
  const roles = (rolesArg ?? '').split(',').map((r) => r.trim()).filter(Boolean);
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email) || !name || !roles.length || roles.some((r) => !ROLES.includes(r))) {
    console.error('Cách dùng: npm run staff:create -- <email> "<Họ tên>" <vai trò,vai trò>   (vai trò: admin, editor, sales, hr)');
    process.exit(1);
  }
  const pw = process.env.STAFF_PASSWORD ?? (await askHidden('Mật khẩu (tối thiểu 10 ký tự): '));
  if (pw.length < 10) { console.error('Mật khẩu tối thiểu 10 ký tự'); process.exit(1); }
  const now = new Date();
  const r = await (await getDb()).collection('staff_users').updateOne(
    { email: email.toLowerCase() },
    { $set: { name, roles, status: 'active', password_hash: await hashPassword(pw), updated_at: now }, $setOnInsert: { email: email.toLowerCase(), last_login_at: null, created_at: now } },
    { upsert: true },
  );
  console.log(r.upsertedCount ? `Đã tạo tài khoản ${email} (${roles.join(', ')})` : `Đã cập nhật tài khoản ${email} (${roles.join(', ')})`);
  await closeDb();
}
main();
