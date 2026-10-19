#!/usr/bin/env bash
# Chạy giao diện ở chế độ phát triển: http://localhost:5173 (proxy /api và /ws tới backend :8080)
set -euo pipefail
cd "$(dirname "$0")/../../frontend"
[ -d node_modules ] || npm install --no-audit --no-fund
exec npm run dev
