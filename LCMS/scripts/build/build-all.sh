#!/usr/bin/env bash
# Build backend (jar), agent (jar) và frontend (dist). Cần JDK 17+, Maven 3.9+, Node 18+.
# Tham số: --with-tests để chạy cả unit test (mặc định bỏ qua để build nhanh).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SKIP="-DskipTests"; [ "${1:-}" = "--with-tests" ] && SKIP=""
echo "== Backend ==";  (cd "$ROOT/backend"  && mvn -B -q $SKIP package)
echo "== Agent ==";    (cd "$ROOT/agent"    && mvn -B -q $SKIP package)
echo "== Frontend =="; (cd "$ROOT/frontend" && npm install --no-audit --no-fund && npm run build)
echo "Hoàn tất:"
ls -1 "$ROOT/backend/target/lcms-server.jar" "$ROOT/agent/target/lcms-agent.jar" "$ROOT/frontend/dist/index.html"
