#!/usr/bin/env bash
# Chạy Central Server (REST :8080, WebSocket /ws, TCP Agent :9090).
# Cấu hình DB qua biến môi trường: LCMS_DB_URL, LCMS_DB_USER, LCMS_DB_PASSWORD (mặc định postgres/postgres @ localhost:5432/lcms)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
JAR="$ROOT/backend/target/lcms-server.jar"
[ -f "$JAR" ] || { echo "Chưa build. Chạy scripts/build/build-all.sh"; exit 1; }
exec java -Dfile.encoding=UTF-8 -jar "$JAR"
