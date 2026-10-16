#!/usr/bin/env bash
# XÓA TOÀN BỘ dữ liệu LCMS rồi tạo lại database trống (backend sẽ tự nạp lại schema + seed demo khi khởi động).
set -euo pipefail
: "${PGHOST:=localhost}" "${PGPORT:=5432}" "${PGUSER:=postgres}"
read -r -p "Thao tác này XÓA database 'lcms'. Gõ YES để tiếp tục: " ans
[ "$ans" = "YES" ] || { echo "Đã hủy."; exit 1; }
psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -c "DROP DATABASE IF EXISTS lcms"
psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -c "CREATE DATABASE lcms ENCODING 'UTF8'"
echo "Đã tạo lại database trống. Khởi động backend để nạp schema và dữ liệu demo."
