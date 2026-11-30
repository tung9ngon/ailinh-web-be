#!/usr/bin/env bash
# Sao lưu website Ái Linh (GĐ B6, 24/11/2026): MongoDB + file trên đĩa BE (CV, ảnh tải lên – TẠM lưu đĩa, chờ S3/R2).
# Chạy: npm run backup   (từ thư mục backend/; đọc .env nếu có)
# Cron hằng ngày, ví dụ 02:30:  30 2 * * * cd /duong-dan/backend && npm run backup >> storage/backup.log 2>&1
# Giữ BACKUP_KEEP_DAYS ngày (TẠM 14, chờ chốt), bản cũ hơn tự xoá.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a

URI="${MONGODB_URI:-mongodb://127.0.0.1:27017}"
DB="${AILINH_DB:-ailinh_web}"
OUT="${BACKUP_DIR:-storage/backup}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
CV="${CV_DIR:-storage/cv}"
UP="${UPLOAD_DIR:-storage/uploads}"
STAMP="$(TZ=Asia/Ho_Chi_Minh date +%Y%m%d-%H%M%S)"

mkdir -p "$OUT"
# rate_limits chỉ là bộ đếm tạm thời – không cần sao lưu
mongodump --uri="$URI" --db="$DB" --excludeCollection=rate_limits --gzip --archive="$OUT/$DB-$STAMP.archive.gz" --quiet
files=()
for d in "$CV" "$UP"; do [ -d "$d" ] && files+=("$d"); done
if [ ${#files[@]} -gt 0 ]; then tar czf "$OUT/files-$STAMP.tar.gz" "${files[@]}"; fi

find "$OUT" -maxdepth 1 -type f \( -name "$DB-*.archive.gz" -o -name 'files-*.tar.gz' \) -mtime +"$KEEP" -delete
echo "Đã sao lưu $DB → $OUT/$DB-$STAMP.archive.gz ${files[*]:+(kèm files-$STAMP.tar.gz)}"
