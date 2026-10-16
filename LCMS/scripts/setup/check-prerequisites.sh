#!/usr/bin/env bash
ok=0
chk() { if command -v "$1" >/dev/null 2>&1; then echo "[OK]   $1: $($1 $2 2>&1 | head -1)"; else echo "[THIẾU] $1"; ok=1; fi; }
chk java -version; chk mvn -v; chk node -v; chk npm -v; chk psql --version
command -v docker >/dev/null 2>&1 && echo "[OK]   docker (tùy chọn)" || echo "[bỏ qua] docker (tùy chọn)"
exit $ok
