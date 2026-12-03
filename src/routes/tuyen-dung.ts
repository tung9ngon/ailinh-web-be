import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getDb } from '../db.js';
import { sendError, sendValidation } from '../lib/http.js';
import { normalizePhone } from '../lib/phone.js';
import { createRequest } from '../lib/requests.js';
import { limitContact, limitIp } from '../lib/rate-limit.js';
import { nameField, optText, telField } from './fields.js';

/*
 * CV: TẠM lưu trên đĩa của BE (thư mục CV_DIR, không phục vụ ra web) – chờ chốt S3/R2 (plan BE mục 6).
 * Định dạng theo `accept` của prototype tuyen-dung.html: pdf, doc, docx, jpg, png. Dung lượng TẠM 5 MB (CV_MAX_MB) – chờ chốt.
 */
const cvDir = () => process.env.CV_DIR ?? path.resolve('storage/cv');
const cvMax = () => (Number(process.env.CV_MAX_MB) || 5) * 1024 * 1024;

/** Nhận diện định dạng thật theo byte đầu file – không tin tên file/mime trình duyệt gửi. */
const SIGNATURES: { ext: string; mime: string; magic: number[] }[] = [
  { ext: 'pdf', mime: 'application/pdf', magic: [0x25, 0x50, 0x44, 0x46] },
  { ext: 'png', mime: 'image/png', magic: [0x89, 0x50, 0x4e, 0x47] },
  { ext: 'jpg', mime: 'image/jpeg', magic: [0xff, 0xd8, 0xff] },
  { ext: 'doc', mime: 'application/msword', magic: [0xd0, 0xcf, 0x11, 0xe0] },
  { ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: [0x50, 0x4b, 0x03, 0x04] },
];
const ALLOWED_EXT = new Set(['pdf', 'png', 'jpg', 'jpeg', 'doc', 'docx']);

function sniff(buf: Buffer, filename: string) {
  const ext = path.extname(filename).slice(1).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) return null;
  const sig = SIGNATURES.find((s) => s.magic.every((b, i) => buf[i] === b));
  if (!sig) return null;
  const extOk = sig.ext === ext || (sig.ext === 'jpg' && ext === 'jpeg');
  return extOk ? sig : null;
}

// defParamCharset utf8: trình duyệt gửi tên file dạng UTF-8; mặc định latin1 làm "ẢNH THẺ.pdf" thành "áº¢NH THáºº.pdf"
const upload = () => multer({ storage: multer.memoryStorage(), defParamCharset: 'utf8', limits: { fileSize: cvMax(), files: 1, fields: 10 } });

const schema = z.object({
  name: nameField,
  tel: telField,
  pos: z.string({ error: 'Vui lòng chọn vị trí' }).trim().min(1, { error: 'Vui lòng chọn vị trí' }).max(200),
  loc: optText(200),
  msg: optText(2000),
});

export const tuyenDung = Router();

/** POST /api/tuyen-dung/ung-tuyen – multipart {name, tel, pos, loc, msg, cv?}. Trả UV-… */
tuyenDung.post('/ung-tuyen', limitIp, (req, res, next) => {
  upload().single('cv')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? `CV tối đa ${cvMax() / 1024 / 1024} MB` : 'Tệp gửi lên chưa hợp lệ';
      return sendError(res, 400, 'validation', msg, { cv: msg });
    }
    if (err) return next(err);
    next();
  });
}, async (req, res) => {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) return sendValidation(res, parsed.error);
  const d = parsed.data;
  if (!(await limitContact(res, 'ung-tuyen', normalizePhone(d.tel)!))) return;

  let cv = null;
  if (req.file) {
    const sig = sniff(req.file.buffer, req.file.originalname);
    if (!sig) return sendError(res, 400, 'validation', 'CV chỉ nhận pdf, doc, docx, jpg, png', { cv: 'CV chỉ nhận pdf, doc, docx, jpg, png' });
    const key = `${randomUUID()}.${sig.ext}`;
    await mkdir(cvDir(), { recursive: true });
    await writeFile(path.join(cvDir(), key), req.file.buffer, { flag: 'wx' });
    // cắt tên gốc rồi gắn lại đuôi đã kiểm – cắt cả chuỗi có thể để lộ đuôi khác giấu ở giữa (vd. "…​.cmd.pdf")
    const filename = `${path.parse(req.file.originalname).name.slice(0, 190)}.${sig.ext}`;
    cv = { storage_key: key, filename, mime: sig.mime, size: req.file.size };
  }

  const db = await getDb();
  const job = await db.collection('jobs').findOne({ title: d.pos, status: 'open' }, { projection: { _id: 1 } });
  const id = await createRequest(db, req, {
    prefix: 'UV',
    type: 'job_application',
    page: 'tuyen-dung',
    contact: { name: d.name, phone: normalizePhone(d.tel)! },
    payload: { job_id: job?._id ?? null, position: d.pos, location: d.loc ?? 'Bất kỳ đâu', message: d.msg, cv },
  });
  res.status(201).json({ id });
});
