#!/usr/bin/env bash
# Kịch bản demo "PC04 bị ngắt mạng → Server phát hiện Offline → PC04 kết nối lại → Online".
HERE="$(cd "$(dirname "$0")" && pwd)"
"$HERE/stop-demo-agents.sh" PC-04
echo "PC-04 đã ngắt. Chờ Dashboard hiển thị Offline (~vài giây). Nhấn Enter để cho PC-04 kết nối lại..."
read -r
HOST="${1:-127.0.0.1}"
ROOT="$(cd "$HERE/../.." && pwd)"; RUN="$ROOT/scripts/.run"; mkdir -p "$RUN"
nohup java -Dfile.encoding=UTF-8 -Dlcms.server.host="$HOST" -Dlcms.agent.device-code=PC-04 -Dlcms.agent.agent-id=agent-PC-04 \
  -Dlcms.agent.secret=lcms-secret-PC-04 -Dlcms.ui.mode=window -Dlcms.simulate.metrics=true -jar "$ROOT/agent/target/lcms-agent.jar" > "$RUN/PC-04.log" 2>&1 &
echo $! > "$RUN/PC-04.pid"; echo "PC-04 đã chạy lại."
