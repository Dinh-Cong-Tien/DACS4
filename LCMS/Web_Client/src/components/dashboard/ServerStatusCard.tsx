import { useLive } from '../../stores/liveStore'
import type { ServerStatus } from '../../types'
import { formatUptime } from '../../utils/format'
import { Badge } from '../common/Badge'
import { Card } from '../common/Card'
import { ProgressBar } from '../common/ProgressBar'

/** Tình trạng máy chủ và kết nối realtime (Connection health). */
export function ServerStatusCard({ server, detailed }: { server: ServerStatus; detailed?: boolean }) {
  const conn = useLive((s) => s.connection)
  const latency = useLive((s) => s.latencyMs)
  const heapPct = server.heapMaxMb ? (server.heapUsedMb / server.heapMaxMb) * 100 : 0
  const row = 'flex items-center justify-between gap-3 py-2.5 border-b border-line/70 last:border-0'
  return (
    <Card title="Máy chủ & kết nối" icon="server" actions={<Badge tone={server.status === 'UP' ? 'ok' : 'crit'} dot pulse={server.status === 'UP'}>{server.status === 'UP' ? 'Hoạt động' : 'Lỗi'}</Badge>}>
      <dl className="text-sm">
        <div className={row}><dt className="text-muted">Realtime (WebSocket)</dt><dd><Badge tone={conn === 'open' ? 'ok' : conn === 'connecting' ? 'warn' : 'crit'} dot>{conn === 'open' ? 'Đã kết nối' : conn === 'connecting' ? 'Đang kết nối' : 'Mất kết nối'}</Badge></dd></div>
        <div className={row}><dt className="text-muted">Độ trễ</dt><dd className="num font-medium">{latency == null ? '—' : `${latency} ms`}</dd></div>
        <div className={row}><dt className="text-muted">Agent đang kết nối</dt><dd className="num font-medium">{server.connectedAgents}</dd></div>
        <div className={row}><dt className="text-muted">Uptime máy chủ</dt><dd className="num font-medium">{formatUptime(server.uptimeSeconds)}</dd></div>
        {detailed && (
          <>
            <div className={row}><dt className="text-muted">Cổng TCP (Agent)</dt><dd className="num font-medium">{server.tcpPort}</dd></div>
            <div className={row}><dt className="text-muted">Java</dt><dd className="num font-medium">{server.javaVersion}</dd></div>
            <div className="pt-3"><ProgressBar value={heapPct} label="Bộ nhớ heap" sub={`${server.heapUsedMb} / ${server.heapMaxMb} MB`} /></div>
          </>
        )}
      </dl>
    </Card>
  )
}
