import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { SEVERITY_TONE } from '../../constants'
import type { Alert } from '../../types'
import { cx } from '../../utils/cx'
import { formatDateTime, timeAgo } from '../../utils/format'
import { EmptyState } from '../common/EmptyState'
import { TBody, TableWrap, THead } from '../common/DataTable'
import { Icon } from '../common/Icon'
import { AlertStatusBadge, SeverityBadge } from './SeverityBadge'

const RAIL = { ok: 'bg-ok', warn: 'bg-warn', crit: 'bg-crit', info: 'bg-info', accent: 'bg-accent', muted: 'bg-muted' }

export function AlertTable({ alerts, detailPath, devicePath, actions }: {
  alerts: Alert[]
  detailPath: (a: Alert) => string
  devicePath?: (a: Alert) => string
  actions?: (a: Alert) => ReactNode
}) {
  if (alerts.length === 0) return <EmptyState icon="shieldCheck" title="Không có cảnh báo" hint="Hệ thống đang hoạt động bình thường." />
  return (
    <TableWrap minWidth={820}>
      <THead cols={[{ label: 'Mức độ', className: 'pl-5' }, 'Thiết bị', 'Nội dung', 'Trạng thái', 'Thời gian', ...(actions ? [{ label: '', align: 'right' as const }] : [])]} />
      <TBody>
        {alerts.map((a) => (
          <tr key={a.id} className={cx('relative', a.status === 'OPEN' && 'bg-crit/[0.02]')}>
            <td className="td pl-5">
              <span className={cx('absolute inset-y-0 left-0 w-0.5', RAIL[SEVERITY_TONE[a.severity]])} aria-hidden="true" />
              <SeverityBadge severity={a.severity} />
            </td>
            <td className="td whitespace-nowrap">
              {devicePath ? <Link to={devicePath(a)} className="num font-semibold transition hover:text-accent">{a.deviceCode}</Link> : <span className="num font-semibold">{a.deviceCode}</span>}
              {a.hostname && <div className="text-xs text-muted">{a.hostname}</div>}
            </td>
            <td className="td max-w-[380px]">
              <Link to={detailPath(a)} className="group block">
                <div className="flex items-center gap-1.5 font-medium transition group-hover:text-accent">{a.title}<Icon name="arrowRight" size={12} className="opacity-0 transition group-hover:opacity-100" /></div>
                <div className="truncate text-xs text-muted">{a.message}</div>
              </Link>
            </td>
            <td className="td whitespace-nowrap"><AlertStatusBadge status={a.status} /></td>
            <td className="td whitespace-nowrap text-xs text-muted" title={formatDateTime(a.createdAt)}>
              <span className="flex items-center gap-1.5"><Icon name="clock" size={12} />{timeAgo(a.createdAt)}</span>
            </td>
            {actions && <td className="td text-right">{actions(a)}</td>}
          </tr>
        ))}
      </TBody>
    </TableWrap>
  )
}
