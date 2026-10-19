import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { COMMAND_STATUS_LABEL, COMMAND_STATUS_TONE, COMMAND_TYPE_LABEL, SEVERITY_LABEL, SEVERITY_TONE } from '../../constants'
import type { Alert, AppNotification, AuditLog, CommandGroup, Severity } from '../../types'
import { cx } from '../../utils/cx'
import { timeAgo } from '../../utils/format'
import { Badge } from '../common/Badge'
import { Card } from '../common/Card'
import { EmptyState } from '../common/EmptyState'
import { Icon, type IconName } from '../common/Icon'
import { NotificationItem } from '../notification/NotificationItem'

const RAIL: Record<string, string> = { ok: 'bg-ok', warn: 'bg-warn', crit: 'bg-crit', info: 'bg-info', accent: 'bg-accent', muted: 'bg-muted' }
const SOFT: Record<string, string> = { ok: 'bg-ok/[0.12] text-ok', warn: 'bg-warn/[0.12] text-warn', crit: 'bg-crit/[0.12] text-crit', info: 'bg-info/[0.12] text-info', accent: 'bg-accent/[0.12] text-accent', muted: 'bg-muted/[0.12] text-muted' }

function SeeAll({ to, label = 'Xem tất cả' }: { to: string; label?: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-xs font-semibold text-accent transition hover:gap-1.5 hover:text-accent-strong">
      {label} <Icon name="arrowRight" size={13} />
    </Link>
  )
}

function Row({ icon, tone, title, sub, right, to, onClick }: { icon: IconName; tone: string; title: ReactNode; sub: ReactNode; right?: ReactNode; to?: string; onClick?: () => void }) {
  const inner = (
    <>
      <span className={cx('absolute inset-y-0 left-0 w-0.5 opacity-0 transition group-hover:opacity-100', RAIL[tone])} aria-hidden="true" />
      <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', SOFT[tone])}><Icon name={icon} size={16} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted">{sub}</span>
      </span>
      {right && <span className="shrink-0">{right}</span>}
    </>
  )
  const cls = 'group relative flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-surface2/60'
  if (to) return <Link to={to} className={cls}>{inner}</Link>
  if (onClick) return <button type="button" onClick={onClick} className={cls}>{inner}</button>
  return <div className={cls}>{inner}</div>
}

export function RecentAlertsCard({ alerts, alertPath, allPath }: { alerts: Alert[]; alertPath: (id: number) => string; allPath: string }) {
  const open = alerts.filter((a) => a.status === 'OPEN').length
  return (
    <Card title="Cảnh báo gần đây" icon="alert" subtitle={open ? `${open} cảnh báo đang mở` : 'Không có cảnh báo đang mở'} actions={<SeeAll to={allPath} />} bodyClassName="p-0">
      {alerts.length === 0 ? <EmptyState icon="shieldCheck" title="Không có cảnh báo" hint="Mọi thiết bị đang trong ngưỡng an toàn." compact /> : (
        <ul className="divide-y divide-line">
          {alerts.map((a) => (
            <li key={a.id}>
              <Row
                icon="alert"
                tone={SEVERITY_TONE[a.severity]}
                to={alertPath(a.id)}
                title={<><span className="num">{a.deviceCode}</span> · {a.title}</>}
                sub={a.message}
                right={<span className="flex flex-col items-end gap-1"><Badge tone={SEVERITY_TONE[a.severity]} size="sm">{SEVERITY_LABEL[a.severity]}</Badge><span className="text-2xs text-muted">{timeAgo(a.createdAt)}</span></span>}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function RecentNotificationsCard({ items, allPath, alertPath }: { items: AppNotification[]; allPath: string; alertPath: (id: number) => string }) {
  const nav = useNavigate()
  const unread = items.filter((n) => !n.isRead).length
  return (
    <Card title="Thông báo gần đây" icon="bell" subtitle={unread ? `${unread} chưa đọc` : undefined} actions={<SeeAll to={allPath} />} bodyClassName="p-0">
      {items.length === 0 ? <EmptyState icon="bell" title="Chưa có thông báo" compact /> : (
        <div className="divide-y divide-line">{items.map((n) => <NotificationItem key={n.id} n={n} dense onClick={() => nav(n.alertId ? alertPath(n.alertId) : allPath)} />)}</div>
      )}
    </Card>
  )
}

export function AlertStatsCard({ stats }: { stats: { severity: Severity; total: number }[] }) {
  const order: Severity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO']
  const map = new Map(stats.map((s) => [s.severity, Number(s.total)]))
  const total = order.reduce((n, s) => n + (map.get(s) ?? 0), 0)
  const max = Math.max(1, ...order.map((s) => map.get(s) ?? 0))
  return (
    <Card title="Cảnh báo đang mở" icon="layers" subtitle="Phân bố theo mức độ" actions={<span className="num text-2xl font-bold leading-none">{total}</span>}>
      <ul className="space-y-3">
        {order.map((s) => {
          const n = map.get(s) ?? 0
          const tone = SEVERITY_TONE[s]
          return (
            <li key={s} className="flex items-center gap-3 text-xs">
              <span className="w-24 shrink-0 font-medium text-muted">{SEVERITY_LABEL[s]}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-line/60">
                <span className={cx('block h-full rounded-full transition-[width] duration-500', RAIL[tone])} style={{ width: `${(n / max) * 100}%` }} />
              </span>
              <span className={cx('num w-8 text-right font-semibold', n === 0 ? 'text-muted' : 'text-ink')}>{n}</span>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

const CMD_ICON: Record<string, IconName> = { LOCK: 'lock', LOCK_ALL: 'lock', UNLOCK: 'unlock', UNLOCK_ALL: 'unlock', VIEW_SCREEN: 'eye', STOP_VIEW: 'eyeOff', CONTROL_REQUEST: 'mouse', BROADCAST_START: 'broadcast', BROADCAST_STOP: 'broadcast' }

export function RecentCommandsCard({ items }: { items: CommandGroup[] }) {
  return (
    <Card title="Lệnh gần đây" icon="terminal" actions={<SeeAll to="/admin/devices" label="Thiết bị" />} bodyClassName="p-0">
      {items.length === 0 ? <EmptyState icon="terminal" title="Chưa có lệnh nào" compact /> : (
        <ul className="divide-y divide-line">
          {items.map((g) => (
            <li key={g.id}>
              <Row
                icon={CMD_ICON[g.commandType] ?? 'terminal'}
                tone={COMMAND_STATUS_TONE[g.status]}
                title={<>{COMMAND_TYPE_LABEL[g.commandType] ?? g.commandType} <span className="font-normal text-muted">· {g.scope}</span></>}
                sub={<>{g.username ?? 'hệ thống'} · {timeAgo(g.createdAt)}{g.total ? ` · ${g.total} máy` : ''}</>}
                right={<Badge tone={COMMAND_STATUS_TONE[g.status]} size="sm" dot pulse={g.status === 'PENDING'}>{COMMAND_STATUS_LABEL[g.status]}</Badge>}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function RecentAuditCard({ items }: { items: AuditLog[] }) {
  return (
    <Card title="Nhật ký gần đây" icon="audit" actions={<SeeAll to="/admin/audit" />} bodyClassName="p-0">
      {items.length === 0 ? <EmptyState icon="audit" title="Chưa có nhật ký" compact /> : (
        <ul className="divide-y divide-line">
          {items.map((a) => {
            const tone = a.status === 'SUCCESS' ? 'ok' : a.status === 'FAILED' ? 'crit' : 'warn'
            return (
              <li key={a.id}>
                <Row
                  icon={a.status === 'SUCCESS' ? 'checkCircle' : a.status === 'FAILED' ? 'xCircle' : 'alertCircle'}
                  tone={tone}
                  title={<><span className="num">{a.action}</span> {a.targetId && <span className="font-normal text-muted">{a.targetType ? `${a.targetType} ` : ''}{a.targetId}</span>}</>}
                  sub={<>{a.username ?? '—'} · {timeAgo(a.createdAt)}</>}
                  right={<Badge tone={tone} size="sm">{a.status}</Badge>}
                />
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
