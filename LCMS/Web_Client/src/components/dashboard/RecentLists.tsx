import { Link, useNavigate } from 'react-router-dom'
import { COMMAND_STATUS_LABEL, COMMAND_STATUS_TONE, COMMAND_TYPE_LABEL, SEVERITY_LABEL, SEVERITY_TONE } from '../../constants'
import type { Alert, AppNotification, AuditLog, CommandGroup, Severity } from '../../types'
import { timeAgo } from '../../utils/format'
import { Badge } from '../common/Badge'
import { Card } from '../common/Card'
import { EmptyState } from '../common/EmptyState'
import { NotificationItem } from '../notification/NotificationItem'

export function RecentAlertsCard({ alerts, alertPath, allPath }: { alerts: Alert[]; alertPath: (id: number) => string; allPath: string }) {
  return (
    <Card title="Cảnh báo gần đây" actions={<Link to={allPath} className="text-xs text-accent hover:underline">Xem tất cả</Link>} bodyClassName="p-0">
      {alerts.length === 0 ? <EmptyState icon="shield" title="Không có cảnh báo" /> : (
        <ul className="divide-y divide-line">
          {alerts.map((a) => (
            <li key={a.id}>
              <Link to={alertPath(a.id)} className="flex items-start gap-3 px-5 py-3 hover:bg-surface2/60">
                <Badge tone={SEVERITY_TONE[a.severity]}>{SEVERITY_LABEL[a.severity]}</Badge>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{a.deviceCode} · {a.title}</span>
                  <span className="block truncate text-xs text-muted">{a.message}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{timeAgo(a.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function RecentNotificationsCard({ items, allPath, alertPath }: { items: AppNotification[]; allPath: string; alertPath: (id: number) => string }) {
  const nav = useNavigate()
  return (
    <Card title="Thông báo gần đây" actions={<Link to={allPath} className="text-xs text-accent hover:underline">Xem tất cả</Link>} bodyClassName="p-0">
      {items.length === 0 ? <EmptyState icon="bell" title="Chưa có thông báo" /> : (
        <div className="divide-y divide-line">{items.map((n) => <NotificationItem key={n.id} n={n} dense onClick={() => nav(n.alertId ? alertPath(n.alertId) : allPath)} />)}</div>
      )}
    </Card>
  )
}

export function AlertStatsCard({ stats }: { stats: { severity: Severity; total: number }[] }) {
  const order: Severity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO']
  const map = new Map(stats.map((s) => [s.severity, Number(s.total)]))
  const max = Math.max(1, ...order.map((s) => map.get(s) ?? 0))
  return (
    <Card title="Thống kê cảnh báo đang mở">
      <ul className="space-y-2.5">
        {order.map((s) => (
          <li key={s} className="flex items-center gap-3 text-xs">
            <span className="w-24 text-muted">{SEVERITY_LABEL[s]}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-line/60">
              <span className={`block h-full rounded-full ${SEVERITY_TONE[s] === 'crit' ? 'bg-crit' : SEVERITY_TONE[s] === 'warn' ? 'bg-warn' : 'bg-info'}`} style={{ width: `${((map.get(s) ?? 0) / max) * 100}%` }} />
            </span>
            <span className="num w-6 text-right">{map.get(s) ?? 0}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function RecentCommandsCard({ items }: { items: CommandGroup[] }) {
  return (
    <Card title="Lệnh gần đây" actions={<Link to="/admin/devices" className="text-xs text-accent hover:underline">Thiết bị</Link>} bodyClassName="p-0">
      {items.length === 0 ? <EmptyState icon="list" title="Chưa có lệnh nào" /> : (
        <ul className="divide-y divide-line">
          {items.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">{COMMAND_TYPE_LABEL[g.commandType] ?? g.commandType} · {g.scope}</span>
                <span className="block text-xs text-muted">{g.username ?? 'hệ thống'} · {timeAgo(g.createdAt)}</span>
              </span>
              <Badge tone={COMMAND_STATUS_TONE[g.status]}>{COMMAND_STATUS_LABEL[g.status]}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function RecentAuditCard({ items }: { items: AuditLog[] }) {
  return (
    <Card title="Nhật ký gần đây" actions={<Link to="/admin/audit" className="text-xs text-accent hover:underline">Xem tất cả</Link>} bodyClassName="p-0">
      {items.length === 0 ? <EmptyState icon="audit" title="Chưa có nhật ký" /> : (
        <ul className="divide-y divide-line">
          {items.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">{a.action} <span className="font-normal text-muted">{a.targetId ?? ''}</span></span>
                <span className="block text-xs text-muted">{a.username ?? '—'} · {timeAgo(a.createdAt)}</span>
              </span>
              <Badge tone={a.status === 'SUCCESS' ? 'ok' : a.status === 'FAILED' ? 'crit' : 'warn'}>{a.status}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
