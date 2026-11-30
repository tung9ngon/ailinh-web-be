#!/usr/bin/env bash
# Khôi phục bản sao lưu ra MỘT DB MỚI để kiểm tra/đối chiếu (plan BE mục 8, B6). Không ghi đè DB đang chạy.
# Chạy: npm run restore -- <file .archive.gz> <tên DB mới>
# File CV/ảnh: giải nén files-<thời điểm>.tar.gz vào thư mục tuỳ chọn:  tar xzf files-….tar.gz -C <thư mục>
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a

ARCHIVE="${1:?Thiếu đường dẫn file .archive.gz}"
TARGET="${2:?Thiếu tên DB mới}"
URI="${MONGODB_URI:-mongodb://127.0.0.1:27017}"
LIVE="${AILINH_DB:-ailinh_web}"
if [ "$TARGET" = "$LIVE" ]; then echo "Không khôi phục đè lên DB đang chạy ($LIVE). Chọn tên DB khác." >&2; exit 1; fi

# tên DB nguồn nằm trong tên file: <db>-yyyymmdd-hhmmss.archive.gz
SRC="$(basename "$ARCHIVE" | sed -E 's/-[0-9]{8}-[0-9]{6}\.archive\.gz$//')"
mongorestore --uri="$URI" --gzip --archive="$ARCHIVE" --nsFrom="$SRC.*" --nsTo="$TARGET.*" --quiet
echo "Đã khôi phục $ARCHIVE → DB $TARGET"
