#!/usr/bin/env bash
# (Tùy chọn) Áp dụng thủ công các file SQL bằng psql, giống thứ tự backend tự chạy: migrations → indexes → views → seeds.
# Dùng khi muốn kiểm tra/chạy SQL ngoài backend. Cần database 'lcms' đã tồn tại.
set -euo pipefail
: "${PGHOST:=localhost}" "${PGPORT:=5432}" "${PGUSER:=postgres}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
for d in migrations indexes views seeds; do
  for f in "$ROOT"/database/$d/*.sql; do
    echo ">> $f"
    psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d lcms -v ON_ERROR_STOP=1 -f "$f"
  done
done
psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d lcms -v ON_ERROR_STOP=1 -f "$ROOT/database/functions/fn_maintenance.sql"
echo "Xong. Lưu ý: tài khoản admin/user được backend tạo khi khởi động (cần BCrypt)."
