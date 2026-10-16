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
  return (
    <Card title="Máy chủ & kết nối">
      <dl className="space-y-2.5 text-sm">
        <div className="flex justify-between"><dt className="text-muted">Central Server</dt><dd><Badge tone={server.status === 'UP' ? 'ok' : 'crit'} dot>{server.status === 'UP' ? 'Hoạt động' : 'Lỗi'}</Badge></dd></div>
        <div className="flex justify-between"><dt className="text-muted">Realtime (WebSocket)</dt><dd><Badge tone={conn === 'open' ? 'ok' : conn === 'connecting' ? 'warn' : 'crit'} dot>{conn === 'open' ? 'Đã kết nối' : conn === 'connecting' ? 'Đang kết nối' : 'Mất kết nối'}</Badge></dd></div>
        <div className="flex justify-between"><dt className="text-muted">Độ trễ</dt><dd className="num">{latency == null ? '—' : `${latency} ms`}</dd></div>
        <div className="flex justify-between"><dt className="text-muted">Agent đang kết nối</dt><dd className="num">{server.connectedAgents}</dd></div>
        <div className="flex justify-between"><dt className="text-muted">Uptime máy chủ</dt><dd className="num">{formatUptime(server.uptimeSeconds)}</dd></div>
        {detailed && (
          <>
            <div className="flex justify-between"><dt className="text-muted">Cổng TCP (Agent)</dt><dd className="num">{server.tcpPort}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Java</dt><dd className="num">{server.javaVersion}</dd></div>
            <ProgressBar value={heapPct} label={`Heap ${server.heapUsedMb}/${server.heapMaxMb} MB`} />
          </>
        )}
      </dl>
    </Card>
  )
}
