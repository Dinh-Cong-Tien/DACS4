import type { ProcessRow } from '../../types'
import { cx } from '../../utils/cx'
import { formatBytes, formatDateTime } from '../../utils/format'
import { EmptyState } from '../common/EmptyState'
import { Icon } from '../common/Icon'
import { TableWrap } from '../common/DataTable'

export type SortKey = 'process_name' | 'pid' | 'cpu_usage' | 'memory_usage'

export function ProcessTable({ rows, sort, desc, onSort }: { rows: ProcessRow[]; sort: SortKey; desc: boolean; onSort: (k: SortKey) => void }) {
  if (rows.length === 0) return <EmptyState icon="list" title="Chưa có dữ liệu process" hint="Agent gửi danh sách process định kỳ khi thiết bị online." />
  const head = (k: SortKey, label: string, right?: boolean) => (
    <th className={cx('th cursor-pointer select-none hover:text-ink', right && 'text-right')} onClick={() => onSort(k)} aria-sort={sort === k ? (desc ? 'descending' : 'ascending') : 'none'}>
      <span className="inline-flex items-center gap-1">{label}{sort === k && <Icon name="chevronDown" size={12} className={desc ? '' : 'rotate-180'} />}</span>
    </th>
  )
  return (
    <TableWrap>
      <thead className="border-b border-line bg-surface2/60">
        <tr>
          {head('process_name', 'Tên process')}
          {head('pid', 'PID', true)}
          {head('cpu_usage', 'CPU %', true)}
          {head('memory_usage', 'Bộ nhớ', true)}
          <th className="th">Bắt đầu</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((p) => (
          <tr key={`${p.pid}-${p.processName}`} className="hover:bg-surface2/60">
            <td className="td font-medium">{p.processName}</td>
            <td className="td num text-right text-muted">{p.pid}</td>
            <td className={cx('td num text-right', p.cpuUsage >= 50 && 'text-warn')}>{p.cpuUsage.toFixed(1)}</td>
            <td className="td num text-right">{formatBytes(p.memoryUsage)}</td>
            <td className="td text-xs text-muted">{formatDateTime(p.startTime)}</td>
          </tr>
        ))}
      </tbody>
    </TableWrap>
  )
}
