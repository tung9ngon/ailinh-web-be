import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Db, Document } from 'mongodb';

/**
 * Lớp gọi ERP (MBW Next = ERPNext) cho worker outbox. Hợp đồng: docs/04-yeu-cau-api-erp.md (bản 0.2).
 * - Gọi lại, đăng ký sự kiện → **Lead**; ứng tuyển → **Job Applicant**: dùng API chuẩn `/api/resource/<DocType>`
 *   (chốt 26/11/2026), chống trùng bằng trường tuỳ biến WEB_CODE_FIELD trên ERP.
 * - Mẫu vật → method riêng `ailinh_mau_vat`, chờ MBW làm.
 */
export const OPERATIONS: Record<string, string | null> = {
  callback: 'Lead',
  event_registration: 'Lead',
  job_application: 'Job Applicant',
  sample_request: 'ailinh_mau_vat',
  clearance_hold: null, // giai đoạn sau (luồng khách lẻ)
};

/** Custom Field "web_code" (Unique) trên Lead và Job Applicant – Frappe v15 tự thêm tiền tố `custom_`. Cần MBW tạo. */
export const WEB_CODE_FIELD = 'custom_web_code';

export class ErpError extends Error {
  constructor(message: string, readonly httpStatus: number | null) {
    super(message);
  }
}

export type ErpResult = { doctype: string; name: string; httpStatus: number };

const ymd = (d: Date | null | undefined) =>
  d ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(d) : null;
/** "05/12/2026 09:00" theo giờ Việt Nam. */
const vnTime = (d: Date | null | undefined) =>
  d
    ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
        .format(d)
        .replace(',', '')
    : '?';

/** Gọi ERP, xác thực token của Frappe. Lỗi mạng / HTTP ≠ 2xx / thân không phải JSON → ErpError. */
async function request(urlPath: string, init: { method?: string; json?: unknown; form?: FormData } = {}) {
  const base = process.env.ERP_BASE_URL;
  if (!base) throw new ErpError('Chưa cấu hình ERP_BASE_URL', null);
  const headers: Record<string, string> = {
    accept: 'application/json',
    authorization: `token ${process.env.ERP_API_KEY ?? ''}:${process.env.ERP_API_SECRET ?? ''}`,
  };
  if (init.json !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/$/, '')}${urlPath}`, {
      method: init.method ?? (init.json !== undefined || init.form ? 'POST' : 'GET'),
      headers,
      body: init.form ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined),
      signal: AbortSignal.timeout(Number(process.env.ERP_TIMEOUT_MS) || 15000),
    });
  } catch (e) {
    throw new ErpError(`Không kết nối được ERP: ${(e as Error).message}`, null);
  }
  const text = await res.text();
  if (!res.ok) throw new ErpError(`ERP trả HTTP ${res.status}: ${text.slice(0, 300)}`, res.status);
  try {
    return { status: res.status, body: JSON.parse(text) as Record<string, any> };
  } catch {
    throw new ErpError(`ERP trả dữ liệu không phải JSON: ${text.slice(0, 300)}`, res.status);
  }
}

/**
 * Tạo chứng từ qua API chuẩn, chống trùng: đã có bản ghi mang web_code này thì trả lại bản ghi đó, không tạo mới.
 * `build` chỉ chạy khi cần tạo (để không tải CV lên lại khi gửi lặp).
 */
async function createOnce(doctype: string, code: string, build: () => Promise<Record<string, unknown>>): Promise<ErpResult> {
  const res = `/api/resource/${encodeURIComponent(doctype)}`;
  const q = new URLSearchParams({ filters: JSON.stringify([[WEB_CODE_FIELD, '=', code]]), fields: '["name"]', limit_page_length: '1' });
  const found = await request(`${res}?${q}`);
  const old = found.body.data?.[0]?.name;
  if (typeof old === 'string') return { doctype, name: old, httpStatus: found.status };

  const made = await request(res, { json: { ...(await build()), [WEB_CODE_FIELD]: code } });
  const name = made.body.data?.name;
  if (typeof name !== 'string') throw new ErpError(`ERP trả dữ liệu không đúng hợp đồng: ${JSON.stringify(made.body).slice(0, 300)}`, made.status);
  return { doctype, name, httpStatus: made.status };
}

/** Lead chung cho gọi lại và đăng ký sự kiện. `note` ghi vào bảng ghi chú (CRM Note) của Lead. */
const lead = (r: Document, note: string, extra: Record<string, unknown> = {}) => ({
  first_name: r.contact.name,
  mobile_no: r.contact.phone,
  ...(r.contact.email ? { email_id: r.contact.email } : {}),
  ...(r.contact.org ? { company_name: r.contact.org } : {}),
  notes: [{ note: `${note}\nMã phiếu website: ${r.code} · gửi lúc ${vnTime(r.created_at)}` }],
  ...extra,
});

/** Tải CV lên ERP bằng `upload_file` chuẩn (file riêng tư), trả đường dẫn file. */
async function uploadCv(cv: { storage_key: string; filename: string; mime: string }): Promise<string> {
  const dir = process.env.CV_DIR ?? path.resolve('storage/cv');
  const form = new FormData();
  form.append('file', new Blob([await readFile(path.join(dir, cv.storage_key))], { type: cv.mime }), cv.filename);
  form.append('is_private', '1');
  const { status, body } = await request('/api/method/upload_file', { form });
  const url = body.message?.file_url;
  if (typeof url !== 'string') throw new ErpError(`ERP trả dữ liệu tải file không đúng: ${JSON.stringify(body).slice(0, 300)}`, status);
  return url;
}

/** Đẩy một phiếu sang ERP theo loại. */
export async function pushToErp(db: Db, r: Document): Promise<ErpResult> {
  const p = r.payload;
  switch (r.type) {
    case 'callback':
      return createOnce('Lead', r.code, async () => lead(r, `Website – khách nhờ gọi lại. Nhu cầu: ${p.need}`));
    case 'event_registration': {
      const a = await db.collection('articles').findOne({ _id: p.article_id }, { projection: { title: 1, event: 1 } });
      const campaign = a?.event?.erp_campaign;
      return createOnce('Lead', r.code, async () =>
        lead(
          r,
          `Website – đăng ký sự kiện "${a?.title ?? p.article_slug}" (bắt đầu ${vnTime(a?.event?.start)}). Số người: ${p.attendees}`,
          campaign ? { campaign_name: campaign } : {},
        ),
      );
    }
    case 'job_application':
      return createOnce('Job Applicant', r.code, async () => ({
        applicant_name: r.contact.name,
        // ERP đang bắt buộc email_id mà form chưa thu email → ERP sẽ từ chối cho tới khi MBW bỏ bắt buộc (tài liệu 04 mục 3.4)
        ...(r.contact.email ? { email_id: r.contact.email } : {}),
        phone_number: r.contact.phone,
        source: 'Website Listing',
        notes: `Vị trí: ${p.position} · Nơi làm việc: ${p.location}`.slice(0, 140),
        ...(p.message ? { cover_letter: p.message } : {}),
        ...(p.cv ? { resume_attachment: await uploadCv(p.cv) } : {}),
      }));
    case 'sample_request':
      return callMethod('ailinh_mau_vat', {
        web_code: r.code,
        web_type: r.type,
        created_at: (r.created_at as Date).toISOString(),
        contact: { name: r.contact.name, phone: r.contact.phone, email: r.contact.email ?? null, org: r.contact.org ?? null, role: r.contact.role ?? null },
        recv: p.recv,
        address: p.address ?? null,
        date_needed: ymd(p.date_needed),
        note: p.note ?? null,
        items: p.items,
      });
    default:
      throw new ErpError(`Loại phiếu ${r.type} chưa có cách đẩy ERP`, null);
  }
}

/** Method riêng `POST /api/method/{method}` – trả `{message: {doctype, name}}` (tài liệu 04 mục 2). */
async function callMethod(method: string, body: Record<string, unknown>): Promise<ErpResult> {
  const { status, body: res } = await request(`/api/method/${method}`, { json: body });
  const msg = res.message;
  if (typeof msg?.doctype !== 'string' || typeof msg?.name !== 'string') {
    throw new ErpError(`ERP trả dữ liệu không đúng hợp đồng: ${JSON.stringify(res).slice(0, 300)}`, status);
  }
  return { doctype: msg.doctype, name: msg.name, httpStatus: status };
}
