import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Device } from '../../types'
import { formatPct, timeAgo, usageTone } from '../../utils/format'
import { cx } from '../../utils/cx'
import { EmptyState } from '../common/EmptyState'
import { TableWrap } from '../common/DataTable'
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
  return (
    <TableWrap>
      <thead className="border-b border-line bg-surface2/60">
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
      <tbody className="divide-y divide-line">
        {devices.map((d) => (
          <tr key={d.id} className="transition hover:bg-surface2/60">
            {selectable && (
              <td className="td w-10">
                <input type="checkbox" checked={selected!.has(d.id)} onChange={() => onToggle!(d.id)} aria-label={`Chọn ${d.deviceCode}`} />
              </td>
            )}
            <td className={cx('td', compact && 'py-2')}>
              <Link to={linkTo(d)} className="font-medium text-ink hover:text-accent">{d.deviceCode}</Link>
              <div className="text-xs text-muted">{d.hostname || '—'}</div>
            </td>
            <td className="td text-muted">{d.roomName || '—'}</td>
            <td className="td"><DeviceStatusBadge device={d} /></td>
            <td className="td w-36">
              {d.status === 'ONLINE' && d.metric ? (
                <div>
                  <span className={cx('num text-xs', usageTone(d.metric.cpuUsage) === 'crit' && 'text-crit')}>{formatPct(d.metric.cpuUsage)}</span>
                  <ProgressBar value={d.metric.cpuUsage} thin />
                </div>
              ) : <span className="text-muted">—</span>}
            </td>
            <td className="td w-36">
              {d.status === 'ONLINE' && d.metric ? (
                <div>
                  <span className={cx('num text-xs', usageTone(d.metric.memoryUsage) === 'crit' && 'text-crit')}>{formatPct(d.metric.memoryUsage)}</span>
                  <ProgressBar value={d.metric.memoryUsage} thin />
                </div>
              ) : <span className="text-muted">—</span>}
            </td>
            <td className="td num text-xs text-muted">{d.ipAddress || '—'}</td>
            <td className="td text-xs text-muted">{timeAgo(d.lastSeen)}</td>
            {actions && <td className="td text-right">{actions(d)}</td>}
          </tr>
        ))}
      </tbody>
    </TableWrap>
  )
}
