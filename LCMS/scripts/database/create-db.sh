#!/usr/bin/env bash
# Tạo database "lcms" (bảng được backend tự tạo khi khởi động lần đầu).
# Biến tùy chọn: PGHOST (localhost), PGPORT (5432), PGUSER (postgres), PGPASSWORD
set -euo pipefail
: "${PGHOST:=localhost}" "${PGPORT:=5432}" "${PGUSER:=postgres}"
if psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -tAc "SELECT 1 FROM pg_database WHERE datname='lcms'" | grep -q 1; then
  echo "Database 'lcms' đã tồn tại."
else
  psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -c "CREATE DATABASE lcms ENCODING 'UTF8'"
  echo "Đã tạo database 'lcms'."
fi
