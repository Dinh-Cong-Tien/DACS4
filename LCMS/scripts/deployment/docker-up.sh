#!/usr/bin/env bash
# Chạy toàn bộ hệ thống bằng Docker.   docker-up.sh            → postgres + backend + frontend
#                                      docker-up.sh --agents   → thêm 5 Agent demo (headless, số liệu giả lập)
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f .env ] || cp .env.example .env
if [ "${1:-}" = "--agents" ]; then docker compose --profile agents up -d --build; else docker compose up -d --build; fi
echo "Dashboard: http://localhost:${LCMS_WEB_PORT:-8081}   (admin / Admin@123)"
