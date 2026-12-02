// Khởi tạo MongoDB cho website Ái Linh: collection + validator + index + dữ liệu gốc.
// Chạy: mongosh "<connection-string>" db/init-mongo.js
// Chạy lại nhiều lần được: collection đã có thì cập nhật validator, index tạo lại không lỗi.
// Dữ liệu gốc: mặc định CHỈ THÊM bản ghi còn thiếu, không ghi đè dữ liệu đã sửa qua trang quản trị.
// Muốn ghi đè về dữ liệu gốc (dev/test): đặt AILINH_SEED_OVERWRITE=1.
// Thiết kế chi tiết: docs/03-thiet-ke-db-mongodb.md

const DB_NAME = (typeof process !== 'undefined' && process.env.AILINH_DB) || 'ailinh_web';
db = db.getSiblingDB(DB_NAME);

// ---------- tiện ích ----------
const str = { bsonType: 'string' };
const strN = { bsonType: ['string', 'null'] };
const date = { bsonType: 'date' };
const dateN = { bsonType: ['date', 'null'] };
const bool = { bsonType: 'bool' };
const num = { bsonType: ['int', 'long', 'double', 'decimal'] };
const numN = { bsonType: ['int', 'long', 'double', 'decimal', 'null'] };
const phone = { bsonType: 'string', pattern: '^0[0-9]{9}$' };
const image = { bsonType: 'object', required: ['src'], properties: { src: str, alt: str, focal: str } };
const seo = { bsonType: 'object', properties: { title: str, description: str, og_image: str } };
const ts = { created_at: date, updated_at: date };

function ensure(name, schema, indexes = []) {
  const validator = { $jsonSchema: schema };
  if (db.getCollectionNames().includes(name)) {
    db.runCommand({ collMod: name, validator, validationLevel: 'strict', validationAction: 'error' });
  } else {
    db.createCollection(name, { validator, validationLevel: 'strict', validationAction: 'error' });
  }
  for (const [keys, opts] of indexes) db.getCollection(name).createIndex(keys, opts || {});
  print('✓ ' + name);
}

// ======================= 1. CẤU HÌNH & DANH MỤC =======================

ensure('site_settings', {
  bsonType: 'object',
  required: ['_id', 'company_name', 'hotline', 'updated_at'],
  properties: {
    _id: { enum: ['main'] },
    company_name: str,
    tagline: str,
    hotline: { bsonType: 'object', required: ['display', 'tel'], properties: { display: str, tel: str } },
    zalo_url: str,
    showroom_line: str, // dòng showroom ở chân trang (FOOT.showroom trong master.js)
    email: str,
    distributor_brands: { bsonType: 'array', items: str },
    erp_base_url: str,
    updated_at: date,
  },
});

ensure('pages', {
  bsonType: 'object',
  required: ['_id', 'name', 'status', 'updated_at'],
  properties: {
    _id: str, // slug trang, = id trong PAGES của prototype
    name: str,
    menu: { enum: ['l', 'r', null] },
    order: num,
    status: { enum: ['built', 'coming_soon'] },
    seo,
    updated_at: date,
  },
}, [[{ menu: 1, order: 1 }]]);

ensure('locations', {
  bsonType: 'object',
  required: ['slug', 'name', 'type', 'status'],
  properties: {
    slug: str,
    name: str,
    type: { enum: ['showroom', 'warehouse', 'office'] },
    status: { enum: ['open', 'coming_soon', 'closed'] },
    address: strN,
    phone: strN,
    email: strN,
    scale_note: strN,
    map_url: strN,
    summary: strN, // dòng mô tả trên bản đồ mạng lưới (PLACES[].d trong ve-ai-linh.html)
    map_pos: { // vị trí chấm trên bản đồ mạng lưới (PLACES[].x/y/lx/ly)
      bsonType: ['object', 'null'],
      required: ['x', 'y', 'lx', 'ly'],
      properties: { x: num, y: num, lx: num, ly: num },
    },
    geo: { bsonType: ['object', 'null'] }, // GeoJSON Point
    erp_warehouse: strN, // tên kho trong ERPNext, vd 'Tổng kho Thường Tín - AL'
    use_for: { bsonType: 'array', items: { enum: ['visit', 'pickup', 'sample_pickup', 'recruit'] } },
    order: num,
    ...ts,
  },
}, [[{ slug: 1 }, { unique: true }], [{ geo: '2dsphere' }, { sparse: true }]]);

ensure('brands', {
  bsonType: 'object',
  required: ['slug', 'name'],
  properties: {
    slug: str,
    name: str,
    logo: { bsonType: ['object', 'null'], required: ['src', 'w', 'h'], properties: { src: str, w: num, h: num } }, // w/h: kích thước gốc của file
    caption: strN, // chú thích ngắn (ô thương hiệu, ve-ai-linh.html)
    description: strN, // mô tả (khối thương hiệu, san-pham.html)
    website: strN,
    order: num,
    active: bool,
    updated_at: date,
  },
}, [[{ slug: 1 }, { unique: true }]]);

ensure('banners', {
  bsonType: 'object',
  required: ['placement', 'image', 'active'],
  properties: {
    placement: { enum: ['home_hero'] },
    image,
    variant: { enum: ['sky', null] }, // 'sky': lớp phủ trời xanh của ảnh đầu (trang-chu.html)
    title: strN,
    link_page: strN,
    order: num,
    active: bool,
    start_at: dateN,
    end_at: dateN,
    ...ts,
  },
}, [[{ placement: 1, active: 1, order: 1 }]]);

ensure('people', {
  bsonType: 'object',
  required: ['kind', 'name', 'active'],
  properties: {
    kind: { enum: ['leader', 'story'] }, // lãnh đạo (Về Ái Linh) | "Người Ái Linh" (Tuyển dụng)
    name: str,
    title: strN,
    quote: strN,
    story: strN,
    photo: { bsonType: ['object', 'null'] },
    cutout: { bsonType: ['object', 'null'] }, // ảnh người tách nền {src, w, h} – lãnh đạo (ve-ai-linh.html)
    job_group: strN, // "job" trong prototype tuyen-dung.html: khối việc gắn với người này
    cta_label: strN, // "go" trong prototype: chữ trên nút
    order: num,
    active: bool,
    ...ts,
  },
}, [[{ kind: 1, active: 1, order: 1 }]]);

// ======================= 2. NỘI DUNG =======================

const ARTICLE_CATS = ['tin-ai-linh', 'su-kien', 'cam-nang', 'khuyen-mai', 'noi-bo'];

ensure('articles', {
  bsonType: 'object',
  required: ['slug', 'category', 'title', 'status', 'created_at', 'updated_at'],
  properties: {
    slug: { bsonType: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$' },
    category: { enum: ARTICLE_CATS },
    title: str,
    excerpt: str,
    body: {
      bsonType: 'array',
      items: {
        bsonType: 'object',
        required: ['type'],
        properties: { type: { enum: ['p', 'h', 'img', 'quote', 'list'] }, text: str, src: str, items: { bsonType: 'array' } },
      },
    },
    cover: { bsonType: ['object', 'null'] },
    swatch: { bsonType: ['string', 'null'] }, // "sw" trong prototype: hoạ tiết thay ảnh
    featured: bool,
    read_minutes: num,
    status: { enum: ['draft', 'published', 'archived'] },
    published_at: dateN,
    event: {
      bsonType: ['object', 'null'],
      required: ['start'],
      properties: {
        start: date,
        end: dateN,
        where: strN,
        audience: strN, // "who" trong prototype
        capacity: numN,
        erp_campaign: strN,
        registration_open: bool,
        partner: bool, // "partner" trong prototype: sự kiện dành cho đối tác
      },
    },
    link: { // "link" trong prototype: nút dẫn tới một trang của site
      bsonType: ['object', 'null'],
      required: ['page', 'label'],
      properties: { page: str, label: str },
    },
    search_text: str, // tiêu đề + tóm tắt đã bỏ dấu, chữ thường – phục vụ "tìm không dấu"
    seo,
    author_id: { bsonType: ['objectId', 'null'] },
    ...ts,
  },
}, [
  [{ slug: 1 }, { unique: true }],
  [{ status: 1, category: 1, published_at: -1 }],
  [{ status: 1, featured: 1, published_at: -1 }],
  [{ 'event.start': 1 }, { partialFilterExpression: { category: 'su-kien' } }],
  [{ search_text: 'text' }, { default_language: 'none', name: 'search_text_text' }],
]);

ensure('jobs', {
  bsonType: 'object',
  required: ['slug', 'group', 'title', 'status'],
  properties: {
    slug: str,
    group: { enum: ['ban', 'mua', 'vp', 'xe', 'kho', 'sx'] }, // khối trong tuyen-dung.html
    title: str,
    summary: str,
    image: { bsonType: ['object', 'null'] },
    duties: { bsonType: 'array', items: str }, // "mt" – mô tả công việc
    requirements: { bsonType: 'array', items: str }, // "yc" – yêu cầu
    location_slugs: { bsonType: 'array', items: str },
    status: { enum: ['open', 'closed', 'draft'] },
    order: num,
    published_at: dateN,
    ...ts,
  },
}, [[{ slug: 1 }, { unique: true }], [{ status: 1, group: 1, order: 1 }]]);

ensure('membership_tiers', {
  bsonType: 'object',
  required: ['policy_year', 'code', 'name', 'order', 'threshold_goods_vnd', 'threshold_accessory_vnd',
    'discount_material_pct', 'discount_noline_pct', 'discount_accessory_pct'],
  properties: {
    policy_year: num,
    code: { enum: ['silver', 'gold', 'ruby', 'platinum', 'diamond'] },
    name: str,
    order: num,
    threshold_goods_vnd: num, // ngưỡng doanh số hàng hoá/năm
    threshold_accessory_vnd: num, // ngưỡng doanh số phụ kiện/năm
    discount_material_pct: num, // CK nguyên vật liệu (%)
    discount_noline_pct: num, // CK noline (%)
    discount_accessory_pct: num, // CK phụ kiện (%)
    source: str,
    updated_at: date,
  },
}, [[{ policy_year: 1, code: 1 }, { unique: true }], [{ policy_year: 1, order: 1 }]]);

ensure('promotions', {
  bsonType: 'object',
  required: ['slug', 'title', 'type', 'status', 'rules'],
  properties: {
    slug: str,
    title: str,
    type: { enum: ['accessory_tiers', 'noline_first_order', 'volume_price'] },
    status: { enum: ['draft', 'active', 'ended'] },
    valid_from: dateN,
    valid_to: dateN,
    rules: { bsonType: 'object' }, // cấu trúc theo type, xem tài liệu mục 4.10
    erp_refs: { bsonType: 'object' },
    note: strN,
    order: num,
    updated_at: date,
  },
}, [[{ slug: 1 }, { unique: true }], [{ status: 1, order: 1 }]]);

// ======================= 3. YÊU CẦU TỪ FORM =======================

const RECV = ['showroom_bn', 'kho_thuong_tin', 'cong_trinh'];
const CALLBACK_NEEDS = ['Tư vấn vật liệu', 'Báo giá', 'Hẹn xem showroom', 'Hợp tác đại lý', 'Báo tin khai trương Hưng Yên'];
const SAMPLE_ROLES = ['Đại lý', 'Xưởng sản xuất', 'Kiến trúc sư', 'Nhà thầu'];

const payloadBranch = (type, payload) => ({
  properties: { type: { enum: [type] }, payload },
});

ensure('requests', {
  bsonType: 'object',
  required: ['code', 'type', 'status', 'contact', 'payload', 'erp', 'created_at', 'updated_at'],
  properties: {
    code: { bsonType: 'string', pattern: '^(GL|MV|TL|SK|UV)-[0-9]{6}([0-9]{2})?-[0-9]{4}$' }, // UV từ 02/12/2026: yyyyMMdd; mã cũ yyMMdd vẫn hợp lệ
    type: { enum: ['callback', 'sample_request', 'clearance_hold', 'event_registration', 'job_application'] },
    status: { enum: ['moi', 'dang_xu_ly', 'da_lien_he', 'hoan_tat', 'huy', 'spam'] },
    contact: {
      bsonType: 'object',
      required: ['name', 'phone'],
      properties: { name: { bsonType: 'string', minLength: 2 }, phone, email: strN, org: strN, role: strN },
    },
    payload: { bsonType: 'object' },
    flags: { bsonType: 'array', items: { enum: ['stock_unverified', 'duplicate_suspect'] } },
    source: {
      bsonType: 'object',
      properties: { page: str, ref: strN, utm: { bsonType: 'object' }, user_agent: strN, ip_hash: strN },
    },
    consent: {
      bsonType: 'object',
      required: ['accepted', 'at'],
      properties: { accepted: bool, at: date, text_version: strN },
    },
    assignee_id: { bsonType: ['objectId', 'null'] },
    notes: {
      bsonType: 'array',
      items: { bsonType: 'object', required: ['by', 'at', 'text'], properties: { by: { bsonType: 'objectId' }, at: date, text: str } },
    },
    erp: {
      bsonType: 'object',
      required: ['status', 'attempts'],
      properties: {
        status: { enum: ['pending', 'synced', 'failed', 'skipped'] },
        doctype: strN,
        name: strN, // mã chứng từ ERPNext trả về
        attempts: num,
        next_try_at: dateN,
        last_error: strN,
        synced_at: dateN,
      },
    },
    retain_until: dateN, // hạn xoá dữ liệu cá nhân, theo chính sách lưu trữ [thiếu]
    ...ts,
  },
  oneOf: [
    payloadBranch('callback', {
      bsonType: 'object', required: ['need'],
      properties: { need: { enum: CALLBACK_NEEDS } },
    }),
    payloadBranch('sample_request', {
      bsonType: 'object', required: ['recv', 'items'],
      properties: {
        role: { enum: SAMPLE_ROLES },
        recv: { enum: RECV },
        address: strN,
        date_needed: dateN,
        note: strN,
        items: {
          bsonType: 'array', minItems: 1, maxItems: 20,
          items: {
            bsonType: 'object', required: ['code', 'kind', 'qty'],
            properties: {
              code: { bsonType: 'string', maxLength: 30 },
              kind: { enum: ['chip', 'tam', 'cat'] },
              qty: { bsonType: 'int', minimum: 1, maximum: 10 },
            },
          },
        },
      },
    }),
    payloadBranch('clearance_hold', {
      bsonType: 'object', required: ['recv', 'lines'],
      properties: {
        recv: { enum: RECV },
        note: strN,
        lines: {
          bsonType: 'array', minItems: 1,
          items: {
            bsonType: 'object', required: ['item_code', 'qty', 'rate'],
            properties: { item_code: str, item_name: strN, qty: { bsonType: ['int', 'double'], minimum: 0, exclusiveMinimum: true }, rate: num, uom: strN },
          },
        },
        subtotal_vnd: num, // tạm tính theo giá ERP tại thời điểm nhận phiếu
      },
    }),
    payloadBranch('event_registration', {
      bsonType: 'object', required: ['article_id', 'article_slug', 'attendees'],
      properties: { article_id: { bsonType: 'objectId' }, article_slug: str, attendees: { bsonType: 'int', minimum: 1, maximum: 20 } },
    }),
    payloadBranch('job_application', {
      bsonType: 'object', required: ['position'],
      properties: {
        job_id: { bsonType: ['objectId', 'null'] },
        position: str,
        location: str,
        message: strN,
        cv: {
          bsonType: ['object', 'null'],
          required: ['storage_key', 'filename', 'mime', 'size'],
          properties: { storage_key: str, filename: str, mime: str, size: num },
        },
      },
    }),
  ],
}, [
  [{ code: 1 }, { unique: true }],
  [{ type: 1, status: 1, created_at: -1 }],
  [{ 'contact.phone': 1, created_at: -1 }],
  [{ 'erp.status': 1, 'erp.next_try_at': 1 }, { partialFilterExpression: { 'erp.status': 'pending' } }],
  [{ assignee_id: 1, status: 1 }],
  [{ 'payload.article_id': 1 }, { partialFilterExpression: { type: 'event_registration' } }],
  [{ retain_until: 1 }, { expireAfterSeconds: 0 }],
]);

ensure('newsletter_subscribers', {
  bsonType: 'object',
  required: ['contact', 'contact_type', 'topics', 'status', 'created_at', 'updated_at'],
  properties: {
    contact: str, // email chữ thường hoặc SĐT dạng 0xxxxxxxxx
    contact_type: { enum: ['email', 'phone'] },
    name: strN,
    topics: { bsonType: 'array', items: { enum: ['su-kien', 'khuyen-mai', 'cam-nang', 'tin-ai-linh'] } },
    status: { enum: ['subscribed', 'unsubscribed'] },
    consent: { bsonType: 'object' },
    unsubscribed_at: dateN,
    resubscribe_requested_at: dateN, // người đã huỷ gửi lại form – chờ nhân viên xác nhận, không tự bật lại
    ...ts,
  },
}, [[{ contact: 1 }, { unique: true }], [{ status: 1, topics: 1 }]]);

// ======================= 4. HỆ THỐNG =======================

ensure('staff_users', {
  bsonType: 'object',
  required: ['email', 'name', 'roles', 'status', 'created_at'],
  properties: {
    email: { bsonType: 'string', pattern: '^[^@\\s]+@[^@\\s]+$' },
    name: str,
    roles: { bsonType: 'array', minItems: 1, items: { enum: ['admin', 'editor', 'sales', 'hr'] } },
    status: { enum: ['active', 'disabled'] },
    password_hash: strN, // null nếu đăng nhập SSO / CMS tự quản lý
    session_ver: num, // tăng khi đăng xuất / đổi mật khẩu → mọi phiên cũ hết hiệu lực
    last_login_at: dateN,
    ...ts,
  },
}, [[{ email: 1 }, { unique: true }]]);

// Giới hạn tần suất form công khai (backend/src/lib/rate-limit.ts). _id = sha256 của khoá IP/SĐT, không lưu thô.
ensure('rate_limits', {
  bsonType: 'object',
  required: ['_id', 'count', 'expire_at'],
  properties: { _id: str, count: num, expire_at: date },
}, [[{ expire_at: 1 }, { expireAfterSeconds: 0 }]]);

ensure('counters', {
  bsonType: 'object',
  required: ['_id', 'seq'],
  properties: { _id: str, seq: num }, // _id = '<tiền tố>-<yyMMdd>', vd 'MV-261120', riêng UV là yyyyMMdd
});

ensure('api_cache', {
  bsonType: 'object',
  required: ['_id', 'source', 'data', 'fetched_at', 'expires_at'],
  properties: { _id: str, source: { enum: ['erp', 'mbw'] }, data: {}, fetched_at: date, expires_at: date },
}, [[{ expires_at: 1 }, { expireAfterSeconds: 0 }], [{ source: 1 }]]);

ensure('integration_logs', {
  bsonType: 'object',
  required: ['source', 'operation', 'ok', 'created_at'],
  properties: {
    source: { enum: ['erp', 'mbw'] },
    operation: str, // vd 'ailinh_dat_giu', 'login-cors-check'
    request_ref: strN, // mã phiếu requests.code nếu có
    http_status: numN,
    duration_ms: numN,
    ok: bool,
    error: strN,
    created_at: date,
  },
}, [[{ created_at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 }], [{ source: 1, ok: 1, created_at: -1 }], [{ request_ref: 1 }]]);

ensure('audit_logs', {
  bsonType: 'object',
  required: ['actor_id', 'action', 'collection', 'at'],
  properties: {
    actor_id: { bsonType: 'objectId' },
    action: { enum: ['create', 'update', 'delete', 'publish', 'export', 'login'] },
    collection: str,
    doc_id: {},
    changes: { bsonType: 'object' },
    at: date,
  },
}, [[{ collection: 1, doc_id: 1, at: -1 }], [{ actor_id: 1, at: -1 }]]);

// ======================= 5. DỮ LIỆU GỐC (chỉ số liệu có trong prototype) =======================
const now = new Date();
const OVERWRITE = typeof process !== 'undefined' && process.env.AILINH_SEED_OVERWRITE === '1';
const up = (coll, filter, doc) =>
  db.getCollection(coll).updateOne(filter, OVERWRITE ? { $set: doc } : { $setOnInsert: doc }, { upsert: true });

up('site_settings', { _id: 'main' }, {
  company_name: 'CÔNG TY CỔ PHẦN THƯƠNG MẠI VÀ XNK ÁI LINH',
  tagline: 'Tổng đại lý An Cường tại miền Bắc',
  hotline: { display: '0943.8888.63', tel: '0943888863' },
  zalo_url: 'https://zalo.me/0943888863',
  showroom_line: 'Showroom: Lạc Long Quân, TP. Bắc Ninh',
  email: 'info.srbn@ailinh.com.vn',
  distributor_brands: ['An Cường', 'AConcept', 'Malloca', 'Hettich', 'Imundex', 'Schneider'],
  erp_base_url: 'https://erp.ailinh.com.vn',
  updated_at: now,
});

[
  ['trang-chu', 'Trang chủ', null, 0],
  ['ve-ai-linh', 'Về Ái Linh', 'l', 1],
  ['san-pham', 'Sản phẩm', 'l', 2],
  ['khach-hang-uu-tien', 'Khách hàng ưu tiên', 'l', 3],
  ['tin-tuc', 'Tin tức', 'r', 4],
  ['tuyen-dung', 'Tuyển dụng', 'r', 5],
  ['lien-he', 'Liên hệ', 'r', 6],
  ['cong-doi-tac', 'Cổng Đối tác', null, 7],
  ['dang-ky-mau-vat', 'Đăng ký mẫu vật', null, 8],
  ['hang-thanh-ly', 'Hàng thanh lý', null, 9],
  ['khuyen-mai', 'Chương trình khuyến mại', null, 10],
].forEach(([id, name, menu, order]) => up('pages', { _id: id }, { name, menu, order, status: 'built', updated_at: now }));

[
  { slug: 'showroom-bac-ninh', name: 'Showroom Bắc Ninh', type: 'showroom', status: 'open',
    address: 'Đường Lạc Long Quân, P. Kinh Bắc, TP. Bắc Ninh', phone: '0222 3989 986', email: 'info.srbn@ailinh.com.vn',
    scale_note: 'Toà nhà 6 tầng, hơn 5.000 m² trưng bày', erp_warehouse: 'Showroom Bắc Ninh - AL',
    use_for: ['visit', 'pickup', 'sample_pickup', 'recruit'], order: 1,
    summary: 'Ái Linh One-Stop Shopping Center · Đường Lạc Long Quân, P. Kinh Bắc, TP. Bắc Ninh', map_pos: { x: 525, y: 165, lx: -60, ly: -20 },
    map_url: 'https://www.google.com/maps/search/?api=1&query=%C3%81i+Linh+L%E1%BA%A1c+Long+Qu%C3%A2n+B%E1%BA%AFc+Ninh' },
  { slug: 'tong-kho-thuong-tin', name: 'Tổng kho Thường Tín', type: 'warehouse', status: 'open',
    address: 'Đê Hữu Hồng, Xâm Dương, Ninh Sở, Thường Tín, Hà Nội', phone: '024 3931 0377', email: null,
    scale_note: null, erp_warehouse: 'Tổng kho Thường Tín - AL', use_for: ['pickup', 'sample_pickup', 'recruit'], order: 2,
    summary: 'Đê Hữu Hồng, Xâm Dương, Ninh Sở, Thường Tín, Hà Nội', map_pos: { x: 398, y: 350, lx: -160, ly: 24 },
    map_url: 'https://www.google.com/maps/search/?api=1&query=Ninh+S%E1%BB%9F+Th%C6%B0%E1%BB%9Dng+T%C3%ADn+H%C3%A0+N%E1%BB%99i' },
  { slug: 'showroom-hung-yen', name: 'Showroom Hưng Yên', type: 'showroom', status: 'coming_soon',
    address: 'Vin OCP 2', phone: null, email: null, scale_note: null, erp_warehouse: null, use_for: ['recruit'], order: 3,
    summary: 'Vin OCP 2 · Sắp ra mắt', map_pos: { x: 462, y: 310, lx: 16, ly: 28 }, map_url: null },
  // Hai điểm dưới chưa có địa chỉ; mô tả và vị trí bản đồ lấy từ PLACES trong ve-ai-linh.html.
  { slug: 'tru-so-ha-noi', name: 'Trụ sở Hà Nội', type: 'office', status: 'open', address: null, phone: null, email: null,
    scale_note: null, erp_warehouse: null, use_for: ['recruit'], order: 4,
    summary: 'Điều hành chung toàn hệ thống', map_pos: { x: 388, y: 250, lx: -118, ly: -14 }, map_url: null },
  { slug: 'kho-phu-tho', name: 'Kho Phú Thọ', type: 'warehouse', status: 'open', address: null, phone: null, email: null,
    scale_note: null, erp_warehouse: null, use_for: ['recruit'], order: 5,
    summary: 'Kho hàng khu vực phía tây bắc', map_pos: { x: 120, y: 90, lx: -4, ly: -18 }, map_url: null },
].forEach((l) => up('locations', { slug: l.slug }, { ...l, geo: null, updated_at: now }));

// Logo: kích thước gốc của file SVG. caption: ô thương hiệu (ve-ai-linh.html); description, website: san-pham.html.
[
  { slug: 'ancuong', name: 'An Cường', logo: { src: '/img/brands/ancuong.svg', w: 420, h: 110 }, caption: null, description: null, website: null },
  { slug: 'aconcept', name: 'AConcept', logo: null, caption: 'Giải pháp nội thất', description: 'Giải pháp nội thất, hỏi đội tư vấn Ái Linh.', website: null },
  { slug: 'malloca', name: 'Malloca', logo: { src: '/img/brands/malloca.svg', w: 500, h: 130 }, caption: 'Thiết bị bếp', description: 'Thiết bị bếp đồng bộ với tủ bếp An Cường.', website: 'https://malloca.com/' },
  { slug: 'hettich', name: 'Hettich', logo: { src: '/img/brands/hettich.svg', w: 500, h: 310 }, caption: 'Phụ kiện nội thất', description: 'Bản lề, ray trượt, hệ phụ kiện nội thất.', website: 'https://www.hettich.com/' },
  { slug: 'imundex', name: 'Imundex', logo: { src: '/img/brands/imundex.svg', w: 500, h: 100 }, caption: 'Phụ kiện kiến trúc', description: 'Tay nắm và phụ kiện kiến trúc.', website: 'https://imundex.com.vn/' },
  { slug: 'schneider', name: 'Schneider', logo: { src: '/img/brands/schneider.svg', w: 218, h: 64 }, caption: 'Nhà thông minh', description: 'Thiết bị điện và nhà thông minh.', website: 'https://www.se.com/vn/vi/' },
].forEach((b, i) => up('brands', { slug: b.slug }, { ...b, order: i + 1, active: true, updated_at: now }));

// Bảng D.3 "Hạng khách hàng 2026 (chính sách VIP Benefit)" – khach-hang-uu-tien.html.
// Prototype ghi ngưỡng theo triệu đồng: VND = triệu × 1.000.000.
const M = 1000000;
[
  ['silver', 'Silver', 1, 1000, 50, 0.5, 2, 37],
  ['gold', 'Gold', 2, 2000, 100, 1, 3, 37],
  ['ruby', 'Ruby', 3, 3000, 150, 1.5, 4, 38],
  ['platinum', 'Platinum', 4, 4000, 200, 2, 5, 38],
  ['diamond', 'Diamond', 5, 5000, 250, 3, 6, 40],
].forEach(([code, name, order, hh, pk, nvl, nl, ck]) => up('membership_tiers', { policy_year: 2026, code }, {
  name, order,
  threshold_goods_vnd: hh * M, threshold_accessory_vnd: pk * M,
  discount_material_pct: nvl, discount_noline_pct: nl, discount_accessory_pct: ck,
  source: 'Bảng D.3 Hạng khách hàng 2026 (VIP Benefit), gửi 15/11/2026', updated_at: now,
}));

// Biến PROMO trong khuyen-mai.html. hieuLuc = null trong prototype → valid_from/valid_to = null.
// qty_label: cột "Số lượng" của bảng giá MDF trong prototype.
up('promotions', { slug: 'chiet-khau-phu-kien' }, {
  title: 'Chiết khấu phụ kiện theo giá trị đơn', type: 'accessory_tiers', status: 'active', valid_from: null, valid_to: null, order: 1,
  rules: {
    basis: 'Giá trị đơn SAU chiết khấu, TRƯỚC VAT phải đạt ngưỡng của bậc',
    retail: [
      { min_vnd: 0, rate: 0, label: 'Dưới 5tr' },
      { min_vnd: 5 * M, rate: 0, label: '5 – 10tr', free_shipping: true },
      { min_vnd: 10 * M, rate: 0.36, label: '10 – 15tr' },
      { min_vnd: 15 * M, rate: 0.37, label: '15 – 25tr' },
      { min_vnd: 25 * M, rate: 0.38, label: '25 – 35tr' },
      { min_vnd: 35 * M, rate: 0.39, label: '35 – 40tr' },
      { min_vnd: 40 * M, rate: 0.40, label: 'Từ 40tr' },
    ],
    dealer: [{ min_vnd: 7 * M, rate: 0.40, label: 'Từ 7tr' }],
  },
  erp_refs: { item_group: '24 - Phụ Kiện', sub_groups: ['24.01 Hettich', '24.02 Imundex'] },
  note: null, updated_at: now,
});
up('promotions', { slug: 'noline-don-dau' }, {
  title: 'Ưu đãi đơn Noline', type: 'noline_first_order', status: 'active', valid_from: null, valid_to: null, order: 2,
  rules: { rate: 0.05, condition: 'Đơn hàng Noline đầu tiên hoặc >3 tháng chưa có đơn Noline' },
  erp_refs: {}, note: null, updated_at: now,
});
up('promotions', { slug: 'van-mdf-17mm' }, {
  title: 'Giá ván MDF 17mm theo số lượng', type: 'volume_price', status: 'active', valid_from: null, valid_to: null, order: 3,
  rules: {
    list_price_vnd: 475000, sheets_per_container: 700,
    tiers: [
      { group: 'Theo số tấm', label: 'Mua lẻ', qty_label: 'Dưới 100 tấm', from: 1, to: 99, price_vnd: 475000 },
      { group: 'Theo số tấm', label: 'Bậc 1', qty_label: '100 – 299 tấm', from: 100, to: 299, price_vnd: null },
      { group: 'Theo số tấm', label: 'Bậc 2', qty_label: 'Từ 300 tấm', from: 300, to: 699, price_vnd: null },
      { group: 'Theo cont (700 tấm)', label: '1 cont', qty_label: '700 tấm', containers: 1, price_vnd: null },
      { group: 'Theo cont (700 tấm)', label: '2 cont', qty_label: '1.400 tấm', containers: 2, price_vnd: null },
      { group: 'Theo cont (700 tấm)', label: '3 cont', qty_label: '2.100 tấm', containers: 3, price_vnd: null },
      { group: 'Theo cont (700 tấm)', label: '4 cont', qty_label: '2.800 tấm', containers: 4, price_vnd: null },
      { group: 'Theo cont (700 tấm)', label: '5 cont', qty_label: '3.500 tấm', containers: 5, price_vnd: null },
    ],
    null_price_display: 'Liên hệ',
  },
  erp_refs: { item_code: '200000045' }, note: null, updated_at: now,
});

print('Xong: ' + DB_NAME);
