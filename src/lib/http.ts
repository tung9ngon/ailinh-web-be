import type { Response } from 'express';
import type { ZodError } from 'zod';

/** Định dạng lỗi theo plan BE mục 3: `{error: {code, message, fields?}}`. */
export function sendError(res: Response, status: number, code: string, message: string, fields?: Record<string, string>) {
  res.status(status).json({ error: fields ? { code, message, fields } : { code, message } });
}

/** Lỗi zod → 400 kèm thông báo theo từng trường (lấy lỗi đầu tiên của mỗi trường). */
export function sendValidation(res: Response, err: ZodError) {
  const fields: Record<string, string> = {};
  for (const i of err.issues) fields[String(i.path[0] ?? '_')] ??= i.message;
  sendError(res, 400, 'validation', 'Dữ liệu chưa hợp lệ', fields);
}
