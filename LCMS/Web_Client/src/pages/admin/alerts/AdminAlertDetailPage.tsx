import { Link, useParams } from 'react-router-dom'
import { AlertStatusBadge, SeverityBadge } from '../../../components/alert/SeverityBadge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { useToast } from '../../../hooks/useToast'
import { alertApi } from '../../../services/api/alertApi'
import { errorMessage } from '../../../utils/errors'
import { formatDateTime } from '../../../utils/format'

export function AdminAlertDetailPage() {
  const id = Number(useParams().id)
  const toast = useToast()
  const { data: a, loading, error, reload } = useApi(() => alertApi.get(id), [id])
  useRealtimeEvent('ALERT_UPDATED', (e) => e.id === id && void reload())
  if (loading) return <PageLoader />
  if (!a) return <ErrorBanner message={error ?? 'Không tìm thấy cảnh báo'} onRetry={() => void reload()} />

  async function act(kind: 'ack' | 'resolve') {
    try {
      if (kind === 'ack') await alertApi.acknowledge(id)
      else await alertApi.resolve(id)
      toast.success('Đã cập nhật cảnh báo')
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  const rows: [string, React.ReactNode][] = [
    ['Thiết bị', <Link key="d" to={`/admin/devices/${a.deviceId}`} className="text-accent hover:underline">{a.deviceCode}</Link>],
    ['Mức độ', <SeverityBadge key="s" severity={a.severity} />],
    ['Trạng thái', <AlertStatusBadge key="st" status={a.status} />],
    ['Giá trị', a.value != null ? String(a.value) : '—'],
    ['Phát sinh', formatDateTime(a.createdAt)],
    ['Xác nhận', formatDateTime(a.acknowledgedAt)],
    ['Giải quyết', formatDateTime(a.resolvedAt)],
  ]
  return (
    <>
      <PageHeader title={a.title} subtitle={<><Link to="/admin/alerts" className="text-accent hover:underline">Cảnh báo</Link> / #{a.id}</>}
        actions={a.status !== 'RESOLVED' ? <>{a.status === 'OPEN' && <Button onClick={() => void act('ack')}>Xác nhận</Button>}<Button variant="primary" onClick={() => void act('resolve')}>Giải quyết</Button></> : undefined} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Nội dung" className="lg:col-span-2"><p className="text-sm leading-relaxed">{a.message}</p></Card>
        <Card title="Chi tiết"><dl className="space-y-2.5 text-sm">{rows.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-3"><dt className="text-muted">{k}</dt><dd className="num text-right">{v}</dd></div>)}</dl></Card>
      </div>
    </>
  )
}
