import { useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { TBody, TableWrap, THead } from '../../../components/common/DataTable'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { SearchBox, Select, TextInput } from '../../../components/common/Field'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { Pagination } from '../../../components/common/Pagination'
import { SkeletonRows } from '../../../components/common/Spinner'
import { useApi } from '../../../hooks/useApi'
import { useDebounce } from '../../../hooks/useDebounce'
import { auditApi } from '../../../services/api/auditApi'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatTime, timeAgo } from '../../../utils/format'

const SIZE = 25
const tone = (s: string) => (s === 'SUCCESS' ? 'ok' : s === 'FAILED' ? 'crit' : 'warn')

export function AdminAuditPage() {
  const [q, setQ] = useState('')
  const dq = useDebounce(q, 350)
  const [action, setAction] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const actions = useApi(() => auditApi.actions(), [])
  const { data, loading, error, reload } = useApi(
    () => auditApi.search({ q: dq, action: action || undefined, status: status || undefined, from: from ? new Date(from).toISOString() : undefined, to: to ? new Date(to + 'T23:59:59').toISOString() : undefined, page, size: SIZE }),
    [dq, action, status, from, to, page],
  )
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(0) }
  const hasFilter = !!(q || action || status || from || to)
  const clear = () => { setQ(''); setAction(''); setStatus(''); setFrom(''); setTo(''); setPage(0) }

  return (
    <>
      <PageHeader eyebrow="Hệ thống" title="Nhật ký (Audit)" subtitle="Truy vết mọi thao tác quan trọng: ai, làm gì, trên đối tượng nào, kết quả ra sao. Bản ghi không thể sửa hoặc xóa."
        meta={data && <Badge tone="muted"><span className="num">{data.total}</span>&nbsp;bản ghi</Badge>}
        actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>} />
      <Card bodyClassName="p-0">
        <div className="grid gap-3 border-b border-line bg-surface2/40 p-4 sm:grid-cols-2 xl:grid-cols-[1.6fr_1fr_1fr_1fr_1fr_auto]">
          <SearchBox value={q} onChange={reset(setQ)} placeholder="Tìm theo người dùng, đối tượng, chi tiết..." />
          <Select value={action} onChange={(e) => reset(setAction)(e.target.value)} aria-label="Lọc hành động"><option value="">Mọi hành động</option>{(actions.data ?? []).map((a) => <option key={a.action}>{a.action}</option>)}</Select>
          <Select value={status} onChange={(e) => reset(setStatus)(e.target.value)} aria-label="Lọc kết quả"><option value="">Mọi kết quả</option><option value="SUCCESS">Thành công</option><option value="PARTIAL_SUCCESS">Thành công một phần</option><option value="FAILED">Thất bại</option><option value="TIMEOUT">Quá thời gian</option></Select>
          <TextInput className="num" type="date" value={from} onChange={(e) => reset(setFrom)(e.target.value)} aria-label="Từ ngày" />
          <TextInput className="num" type="date" value={to} onChange={(e) => reset(setTo)(e.target.value)} aria-label="Đến ngày" />
          <Button variant="ghost" icon="x" disabled={!hasFilter} onClick={clear}>Xóa lọc</Button>
        </div>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <SkeletonRows rows={8} /> : (data?.items ?? []).length === 0 ? (
          <EmptyState icon="audit" title="Không có bản ghi phù hợp" hint={hasFilter ? 'Thử nới rộng bộ lọc hoặc khoảng thời gian.' : undefined} action={hasFilter ? <Button size="sm" onClick={clear}>Xóa bộ lọc</Button> : undefined} />
        ) : (
          <>
            <TableWrap minWidth={960}>
              <THead cols={['Thời gian', 'Người dùng', 'Hành động', 'Đối tượng', 'Kết quả', 'IP', 'Chi tiết']} />
              <TBody>
                {data!.items.map((a) => {
                  const expanded = open === a.id
                  return (
                    <tr key={a.id} className={cx('cursor-pointer', expanded && 'bg-surface2/60')} onClick={() => setOpen(expanded ? null : a.id)}>
                      <td className="td whitespace-nowrap">
                        <div className="num text-sm">{formatTime(a.createdAt)}</div>
                        <div className="num text-2xs text-muted" title={formatDateTime(a.createdAt)}>{new Date(a.createdAt).toLocaleDateString('vi-VN')} · {timeAgo(a.createdAt)}</div>
                      </td>
                      <td className="td font-medium">{a.username ?? <span className="text-muted">hệ thống</span>}</td>
                      <td className="td"><span className="num rounded-md bg-surface3 px-1.5 py-0.5 text-xs font-semibold">{a.action}</span></td>
                      <td className="td text-xs">
                        {a.targetType && <span className="text-muted">{a.targetType} </span>}
                        <span className="num">{a.targetId ?? '—'}</span>
                      </td>
                      <td className="td"><Badge tone={tone(a.status)} size="sm">{a.status}</Badge></td>
                      <td className="td num text-xs text-muted">{a.ipAddress ?? '—'}</td>
                      <td className={cx('td text-xs text-muted', expanded ? 'whitespace-pre-wrap break-words' : 'max-w-[280px] truncate')} title={expanded ? undefined : a.details ?? ''}>
                        <span className="flex items-start gap-1.5">
                          {a.details && <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={12} className="mt-0.5 shrink-0" />}
                          <span className="min-w-0">{a.details ?? '—'}</span>
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </TBody>
            </TableWrap>
            <Pagination page={page} size={SIZE} total={data!.total} onChange={setPage} />
          </>
        )}
      </Card>
    </>
  )
}
