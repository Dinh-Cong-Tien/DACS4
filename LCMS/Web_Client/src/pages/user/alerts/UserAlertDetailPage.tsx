import { Link, useParams } from 'react-router-dom'
import { AlertStatusBadge, SeverityBadge } from '../../../components/alert/SeverityBadge'
import { Card } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { useApi } from '../../../hooks/useApi'
import { useAuth } from '../../../hooks/useAuth'
import { alertApi } from '../../../services/api/alertApi'
import { formatDateTime } from '../../../utils/format'

/** Chi tiết cảnh báo — dùng chung cho USER (/alerts/:id) và ADMIN (/admin/alerts/:id). */
export function UserAlertDetailPage() {
  const id = Number(useParams().id)
  const { isAdmin } = useAuth()
  const base = isAdmin ? '/admin' : ''
  const { data: a, loading, error, reload } = useApi(() => alertApi.get(id), [id])
  if (loading) return <PageLoader />
  if (!a) return <ErrorBanner message={error ?? 'Không tìm thấy cảnh báo'} onRetry={() => void reload()} />
  const rows: [string, React.ReactNode][] = [
    ['Thiết bị', <Link key="d" to={`${base}/devices/${a.deviceId}`} className="text-accent hover:underline">{a.deviceCode}{a.hostname ? ` (${a.hostname})` : ''}</Link>],
    ['Mức độ', <SeverityBadge key="s" severity={a.severity} />],
    ['Trạng thái', <AlertStatusBadge key="st" status={a.status} />],
    ['Giá trị đo được', a.value != null ? `${a.value}` : '—'],
    ['Phát sinh lúc', formatDateTime(a.createdAt)],
    ['Xác nhận lúc', formatDateTime(a.acknowledgedAt)],
    ['Giải quyết lúc', formatDateTime(a.resolvedAt)],
  ]
  return (
    <>
      <PageHeader title={a.title} subtitle={<><Link to={`${base}/alerts`} className="text-accent hover:underline">Cảnh báo</Link> / #{a.id}</>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Nội dung" className="lg:col-span-2"><p className="text-sm leading-relaxed">{a.message}</p></Card>
        <Card title="Chi tiết">
          <dl className="space-y-2.5 text-sm">
            {rows.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-3"><dt className="text-muted">{k}</dt><dd className="num text-right">{v}</dd></div>)}
          </dl>
        </Card>
      </div>
    </>
  )
}
