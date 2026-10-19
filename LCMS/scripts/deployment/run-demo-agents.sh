#!/usr/bin/env bash
# Chạy 5 Agent demo PC-01..PC-05 trên CÙNG MỘT máy (cửa sổ nhỏ thay vì khóa toàn màn hình, số liệu giả lập).
#   run-demo-agents.sh [server-host] [--real]     --real: dùng số liệu thật thay vì giả lập
#   Đặt DEMO_SPIKE=PC-02:60 để CPU của PC-02 tăng vọt sau 60 giây (kích hoạt cảnh báo).
set -euo pipefail
HOST="${1:-127.0.0.1}"; SIM=true; [ "${2:-}" = "--real" ] && SIM=false
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
JAR="$ROOT/agent/target/lcms-agent.jar"
[ -f "$JAR" ] || { echo "Chưa build Agent. Chạy scripts/build/build-all.sh"; exit 1; }
RUN="$ROOT/scripts/.run"; mkdir -p "$RUN"
for i in 1 2 3 4 5; do
  CODE="PC-0$i"; SPIKE=0
  if [ -n "${DEMO_SPIKE:-}" ] && [ "${DEMO_SPIKE%%:*}" = "$CODE" ]; then SPIKE="${DEMO_SPIKE##*:}"; fi
  nohup java -Dfile.encoding=UTF-8 -Dlcms.server.host="$HOST" -Dlcms.agent.device-code="$CODE" \
    -Dlcms.agent.agent-id="agent-$CODE" -Dlcms.agent.secret="lcms-secret-$CODE" \
    -Dlcms.ui.mode=window -Dlcms.simulate.metrics="$SIM" -Dlcms.simulate.spike-after-seconds="$SPIKE" \
    -jar "$JAR" > "$RUN/$CODE.log" 2>&1 &
  echo $! > "$RUN/$CODE.pid"
  echo "Đã chạy $CODE (pid $!), log: scripts/.run/$CODE.log"
done
