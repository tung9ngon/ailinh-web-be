import express, { Router } from 'express';
import { adminArticles } from './articles.js';
import { adminAuth } from './auth.js';
import { adminJobs } from './jobs.js';
import { adminRequests } from './requests.js';
import { adminBanners, adminBrands, adminLocations, adminPages, adminPeople, adminPromotions, adminSettings, adminTiers } from './site-content.js';
import { adminUpload } from './upload.js';
import { adminUsers } from './users.js';

/** /api/quan-tri/* – API trang quản trị (plan BE mục 3.4). Đợt 1 (23/11/2026): phiếu, bài viết, việc làm, tài khoản, ảnh. Đợt 2 (24/11/2026): các mục còn lại + xuất Excel. */
export const admin = Router();
admin.use((_req, res, next) => {
  res.set('cache-control', 'private, no-store');
  next();
});
admin.use(express.json({ limit: '1mb' })); // bài viết dài hơn giới hạn 20 kB của form công khai
admin.use(adminAuth);
admin.use('/phieu', adminRequests);
admin.use('/bai-viet', adminArticles);
admin.use('/viec-lam', adminJobs);
admin.use('/nguoi-dung', adminUsers);
admin.use('/anh', adminUpload);
// đợt 2 (24/11/2026)
admin.use('/nguoi', adminPeople);
admin.use('/thuong-hieu', adminBrands);
admin.use('/diem-den', adminLocations);
admin.use('/banner', adminBanners);
admin.use('/cai-dat', adminSettings);
admin.use('/trang', adminPages);
admin.use('/hang-thanh-vien', adminTiers);
admin.use('/khuyen-mai', adminPromotions);
