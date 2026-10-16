#!/usr/bin/env bash
# Chạy MỘT Agent.   Dùng: run-agent.sh PC-03 [server-host]
# Máy demo seed: PC-01..PC-05, secret = lcms-secret-<mã máy>. Thiết bị thêm mới dùng secret do Dashboard cấp
# (đặt LCMS_AGENT_SECRET / LCMS_AGENT_AGENT_ID để ghi đè).
set -euo pipefail
CODE="${1:?Dùng: $0 <PC-01..PC-05> [server-host]}"
HOST="${2:-127.0.0.1}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
JAR="$ROOT/agent/target/lcms-agent.jar"
[ -f "$JAR" ] || { echo "Chưa build Agent. Chạy scripts/build/build-all.sh"; exit 1; }
exec java -Dfile.encoding=UTF-8 -Dlcms.server.host="$HOST" -Dlcms.agent.device-code="$CODE" \
  -Dlcms.agent.agent-id="${LCMS_AGENT_AGENT_ID:-agent-$CODE}" -Dlcms.agent.secret="${LCMS_AGENT_SECRET:-lcms-secret-$CODE}" \
  ${LCMS_AGENT_JAVA_OPTS:-} -jar "$JAR"
