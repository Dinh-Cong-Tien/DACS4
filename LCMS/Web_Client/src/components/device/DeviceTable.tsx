import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Device } from '../../types'
import { formatPct, timeAgo } from '../../utils/format'
import { cx } from '../../utils/cx'
import { EmptyState } from '../common/EmptyState'
import { TBody, TableWrap } from '../common/DataTable'
import { Icon } from '../common/Icon'
import { ProgressBar } from '../common/ProgressBar'
import { DeviceStatusBadge } from './DeviceStatusBadge'

export function DeviceTable({ devices, linkTo, actions, selected, onToggle, onToggleAll, compact }: {
  devices: Device[]
  linkTo: (d: Device) => string
  actions?: (d: Device) => ReactNode
  selected?: Set<number>
  onToggle?: (id: number) => void
  onToggleAll?: (checked: boolean) => void
  compact?: boolean
}) {
  if (devices.length === 0) return <EmptyState icon="monitor" title="Không có thiết bị nào" hint="Thử đổi bộ lọc hoặc thêm thiết bị mới." />
  const selectable = !!selected && !!onToggle
  const allChecked = selectable && devices.length > 0 && devices.every((d) => selected!.has(d.id))
  const metricCell = (d: Device, v: number | undefined, tone?: 'info') =>
    d.status === 'ONLINE' && d.metric ? (
      <div className="w-32">
        <ProgressBar value={v} label="" thin tone={tone} />
      </div>
    ) : (
      <span className="text-muted">—</span>
    )
  return (
    <TableWrap minWidth={880}>
      <thead className="border-b border-line bg-surface2/70">
        <tr>
          {selectable && (
            <th className="th w-10">
              <input type="checkbox" checked={allChecked} onChange={(e) => onToggleAll?.(e.target.checked)} aria-label="Chọn tất cả" />
            </th>
          )}
          {['Thiết bị', 'Phòng', 'Trạng thái', 'CPU', 'RAM', 'IP', 'Hoạt động cuối'].map((c) => <th key={c} className="th">{c}</th>)}
          {actions && <th className="th" />}
        </tr>
      </thead>
      <TBody>
        {devices.map((d) => (
          <tr key={d.id} className={cx(selected?.has(d.id) && 'bg-accent/[0.05]')}>
            {selectable && (
              <td className="td w-10">
                <input type="checkbox" checked={selected!.has(d.id)} onChange={() => onToggle!(d.id)} aria-label={`Chọn ${d.deviceCode}`} />
              </td>
            )}
            <td className={cx('td', compact && 'py-2')}>
              <div className="flex items-center gap-3">
                <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', d.status === 'ONLINE' ? 'bg-accent/10 text-accent' : 'bg-surface3 text-muted')}>
                  <Icon name={d.locked ? 'lock' : 'monitor'} size={16} />
                </span>
                <div className="min-w-0">
                  <Link to={linkTo(d)} className="num font-semibold text-ink transition hover:text-accent">{d.deviceCode}</Link>
                  <div className="truncate text-xs text-muted">{d.hostname || '—'}</div>
                </div>
              </div>
            </td>
            <td className="td whitespace-nowrap text-muted">{d.roomName || '—'}</td>
            <td className="td whitespace-nowrap"><DeviceStatusBadge device={d} /></td>
            <td className="td" title={d.metric ? formatPct(d.metric.cpuUsage) : undefined}>{metricCell(d, d.metric?.cpuUsage)}</td>
            <td className="td" title={d.metric ? formatPct(d.metric.memoryUsage) : undefined}>{metricCell(d, d.metric?.memoryUsage, 'info')}</td>
            <td className="td num text-xs text-muted">{d.ipAddress || '—'}</td>
            <td className="td text-xs text-muted">{timeAgo(d.lastSeen)}</td>
            {actions && <td className="td text-right">{actions(d)}</td>}
          </tr>
        ))}
      </TBody>
    </TableWrap>
  )
}
