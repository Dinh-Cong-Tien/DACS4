import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Alert } from '../../types'
import { formatDateTime, timeAgo } from '../../utils/format'
import { EmptyState } from '../common/EmptyState'
import { TableWrap, THead } from '../common/DataTable'
import { AlertStatusBadge, SeverityBadge } from './SeverityBadge'

export function AlertTable({ alerts, detailPath, actions }: { alerts: Alert[]; detailPath: (a: Alert) => string; actions?: (a: Alert) => ReactNode }) {
  if (alerts.length === 0) return <EmptyState icon="shield" title="Không có cảnh báo" hint="Hệ thống đang hoạt động bình thường." />
  return (
    <TableWrap>
      <THead cols={['Mức độ', 'Thiết bị', 'Nội dung', 'Trạng thái', 'Thời gian', ...(actions ? [{ label: '' }] : [])]} />
      <tbody className="divide-y divide-line">
        {alerts.map((a) => (
          <tr key={a.id} className="hover:bg-surface2/60">
            <td className="td"><SeverityBadge severity={a.severity} /></td>
            <td className="td font-medium">{a.deviceCode}</td>
            <td className="td max-w-[360px]">
              <Link to={detailPath(a)} className="hover:text-accent">
                <div className="font-medium">{a.title}</div>
                <div className="truncate text-xs text-muted">{a.message}</div>
              </Link>
            </td>
            <td className="td"><AlertStatusBadge status={a.status} /></td>
            <td className="td text-xs text-muted" title={formatDateTime(a.createdAt)}>{timeAgo(a.createdAt)}</td>
            {actions && <td className="td text-right">{actions(a)}</td>}
          </tr>
        ))}
      </tbody>
    </TableWrap>
  )
}
