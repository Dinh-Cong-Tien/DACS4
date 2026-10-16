import { useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Field, SearchBox, Select, TextInput } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { Pagination } from '../../../components/common/Pagination'
import { TableWrap, THead } from '../../../components/common/DataTable'
import { useApi } from '../../../hooks/useApi'
import { useDebounce } from '../../../hooks/useDebounce'
import { auditApi } from '../../../services/api/auditApi'
import { formatDateTime } from '../../../utils/format'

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
  const actions = useApi(() => auditApi.actions(), [])
  const { data, loading, error, reload } = useApi(
    () => auditApi.search({ q: dq, action: action || undefined, status: status || undefined, from: from ? new Date(from).toISOString() : undefined, to: to ? new Date(to + 'T23:59:59').toISOString() : undefined, page, size: SIZE }),
    [dq, action, status, from, to, page],
  )
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(0) }

  return (
    <>
      <PageHeader title="Nhật ký (Audit)" subtitle="Truy vết mọi thao tác quan trọng: ai, làm gì, trên đối tượng nào, kết quả ra sao" actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>} />
      <Card bodyClassName="p-0">
        <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 xl:grid-cols-5">
          <SearchBox value={q} onChange={reset(setQ)} placeholder="Tìm theo người dùng, đối tượng..." />
          <Select value={action} onChange={(e) => reset(setAction)(e.target.value)} aria-label="Lọc hành động"><option value="">Mọi hành động</option>{(actions.data ?? []).map((a) => <option key={a.action}>{a.action}</option>)}</Select>
          <Select value={status} onChange={(e) => reset(setStatus)(e.target.value)} aria-label="Lọc kết quả"><option value="">Mọi kết quả</option><option value="SUCCESS">SUCCESS</option><option value="PARTIAL_SUCCESS">PARTIAL_SUCCESS</option><option value="FAILED">FAILED</option><option value="TIMEOUT">TIMEOUT</option></Select>
          <Field><TextInput type="date" value={from} onChange={(e) => reset(setFrom)(e.target.value)} aria-label="Từ ngày" /></Field>
          <Field><TextInput type="date" value={to} onChange={(e) => reset(setTo)(e.target.value)} aria-label="Đến ngày" /></Field>
        </div>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <PageLoader /> : (data?.items ?? []).length === 0 ? <EmptyState icon="audit" title="Không có bản ghi phù hợp" /> : (
          <>
            <TableWrap>
              <THead cols={['Thời gian', 'Người dùng', 'Hành động', 'Đối tượng', 'Kết quả', 'IP', 'Chi tiết']} />
              <tbody className="divide-y divide-line">
                {data!.items.map((a) => (
                  <tr key={a.id} className="hover:bg-surface2/60">
                    <td className="td num whitespace-nowrap text-xs text-muted">{formatDateTime(a.createdAt)}</td>
                    <td className="td font-medium">{a.username ?? '—'}</td>
                    <td className="td num text-xs">{a.action}</td>
                    <td className="td text-xs text-muted">{a.targetType ? `${a.targetType}: ` : ''}{a.targetId ?? '—'}</td>
                    <td className="td"><Badge tone={tone(a.status)}>{a.status}</Badge></td>
                    <td className="td num text-xs text-muted">{a.ipAddress ?? '—'}</td>
                    <td className="td max-w-[280px] truncate text-xs text-muted" title={a.details ?? ''}>{a.details ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <Pagination page={page} size={SIZE} total={data!.total} onChange={setPage} />
          </>
        )}
      </Card>
    </>
  )
}
