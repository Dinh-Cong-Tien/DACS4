#!/usr/bin/env bash
# Dừng Agent demo.   stop-demo-agents.sh            → dừng cả 5
#                    stop-demo-agents.sh PC-04      → chỉ dừng PC-04
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; RUN="$ROOT/scripts/.run"
if [ -n "${1:-}" ]; then LIST="$1"; else LIST="PC-01 PC-02 PC-03 PC-04 PC-05"; fi
for c in $LIST; do
  if [ -f "$RUN/$c.pid" ]; then kill "$(cat "$RUN/$c.pid")" 2>/dev/null && echo "Đã dừng $c" || echo "$c không chạy"; rm -f "$RUN/$c.pid"; fi
done
