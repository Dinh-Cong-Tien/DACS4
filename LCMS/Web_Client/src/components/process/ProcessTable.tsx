import type { ProcessRow } from '../../types'
import { cx } from '../../utils/cx'
import { formatBytes, formatDateTime, timeAgo } from '../../utils/format'
import { EmptyState } from '../common/EmptyState'
import { Icon } from '../common/Icon'
import { TBody, TableWrap } from '../common/DataTable'

export type SortKey = 'process_name' | 'pid' | 'cpu_usage' | 'memory_usage'

export function ProcessTable({ rows, sort, desc, onSort }: { rows: ProcessRow[]; sort: SortKey; desc: boolean; onSort: (k: SortKey) => void }) {
  if (rows.length === 0) return <EmptyState icon="list" title="Chưa có dữ liệu process" hint="Agent gửi danh sách process định kỳ khi thiết bị online." />
  const maxMem = Math.max(1, ...rows.map((p) => p.memoryUsage))
  const head = (k: SortKey, label: string, right?: boolean) => {
    const active = sort === k
    return (
      <th className={cx('th', right && 'text-right')} aria-sort={active ? (desc ? 'descending' : 'ascending') : 'none'}>
        <button type="button" onClick={() => onSort(k)} className={cx('inline-flex items-center gap-1 rounded-md transition hover:text-ink', active && 'text-accent')}>
          {label}
          <Icon name={active ? (desc ? 'arrowDown' : 'arrowUp') : 'chevronDown'} size={11} className={cx(!active && 'opacity-40')} />
        </button>
      </th>
    )
  }
  return (
    <TableWrap minWidth={720}>
      <thead className="border-b border-line bg-surface2/70">
        <tr>
          <th className="th w-10 text-right">#</th>
          {head('process_name', 'Tên process')}
          {head('pid', 'PID', true)}
          {head('cpu_usage', 'CPU', true)}
          {head('memory_usage', 'Bộ nhớ', true)}
          <th className="th">Bắt đầu</th>
        </tr>
      </thead>
      <TBody>
        {rows.map((p, i) => (
          <tr key={`${p.pid}-${p.processName}`}>
            <td className="td num text-right text-xs text-muted">{i + 1}</td>
            <td className="td">
              <span className="flex items-center gap-2.5">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-surface3 text-muted"><Icon name="terminal" size={13} /></span>
                <span className="num truncate font-medium" title={p.processName}>{p.processName}</span>
              </span>
            </td>
            <td className="td num text-right text-xs text-muted">{p.pid}</td>
            <td className="td text-right">
              <span className={cx('num inline-block min-w-[52px] rounded-md px-1.5 py-0.5 text-xs font-semibold', p.cpuUsage >= 50 ? 'bg-crit/[0.12] text-crit' : p.cpuUsage >= 20 ? 'bg-warn/[0.12] text-warn' : 'text-ink')}>{p.cpuUsage.toFixed(1)}%</span>
            </td>
            <td className="td text-right">
              <span className="inline-flex items-center justify-end gap-2">
                <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-line/60 sm:block"><span className="block h-full rounded-full bg-info" style={{ width: `${(p.memoryUsage / maxMem) * 100}%` }} /></span>
                <span className="num text-sm">{formatBytes(p.memoryUsage)}</span>
              </span>
            </td>
            <td className="td whitespace-nowrap text-xs text-muted" title={formatDateTime(p.startTime)}>{p.startTime ? timeAgo(p.startTime) : '—'}</td>
          </tr>
        ))}
      </TBody>
    </TableWrap>
  )
}
