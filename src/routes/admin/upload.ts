import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { audit } from '../../admin/audit.js';
import { requireStaff, staffOf } from '../../admin/auth.js';
import { sendError } from '../../lib/http.js';

/*
 * Tải ảnh cho bài viết / vị trí tuyển dụng – editor, hr, admin.
 * TẠM lưu đĩa BE (UPLOAD_DIR), phục vụ công khai ở /uploads/… – chờ chốt S3/R2 (chốt tạm 23/11/2026).
 * Nhận jpg, png, webp theo byte đầu file; dung lượng TẠM ≤ UPLOAD_MAX_MB (mặc định 5).
 */
export const uploadDir = () => process.env.UPLOAD_DIR ?? path.resolve('storage/uploads');
const maxBytes = () => (Number(process.env.UPLOAD_MAX_MB) || 5) * 1024 * 1024;

function sniff(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

export const adminUpload = Router();
adminUpload.use(requireStaff('editor', 'hr'));

adminUpload.post('/', (req, res, next) => {
  multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes(), files: 1, fields: 2 } }).single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? `Ảnh tối đa ${maxBytes() / 1024 / 1024} MB` : 'Tệp gửi lên chưa hợp lệ';
      return sendError(res, 400, 'validation', msg, { file: msg });
    }
    if (err) return next(err);
    next();
  });
}, async (req, res) => {
  if (!req.file) return sendError(res, 400, 'validation', 'Chọn một ảnh', { file: 'Chọn một ảnh' });
  const ext = sniff(req.file.buffer);
  if (!ext) return sendError(res, 400, 'validation', 'Chỉ nhận ảnh jpg, png, webp', { file: 'Chỉ nhận ảnh jpg, png, webp' });
  const name = `${randomUUID()}.${ext}`;
  await mkdir(uploadDir(), { recursive: true });
  await writeFile(path.join(uploadDir(), name), req.file.buffer, { flag: 'wx' });
  await audit(staffOf(res)._id, 'create', 'uploads', name, { size: req.file.size });
  res.status(201).json({ src: `/uploads/${name}` });
});
