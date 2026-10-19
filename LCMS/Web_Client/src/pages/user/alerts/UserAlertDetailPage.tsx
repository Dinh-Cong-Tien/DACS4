import { useParams } from 'react-router-dom'
import { AlertDetail } from '../../../components/alert/AlertDetail'
import { Callout } from '../../../components/common/Callout'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { useApi } from '../../../hooks/useApi'
import { useAuth } from '../../../hooks/useAuth'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { alertApi } from '../../../services/api/alertApi'

/** Chi tiết cảnh báo (chỉ xem) — dùng cho USER (/alerts/:id). */
export function UserAlertDetailPage() {
  const id = Number(useParams().id)
  const { isAdmin } = useAuth()
  const base = isAdmin ? '/admin' : ''
  const { data: a, loading, error, reload } = useApi(() => alertApi.get(id), [id])
  useRealtimeEvent('ALERT_UPDATED', (e) => e.id === id && void reload())
  if (loading && !a) return <PageLoader />
  if (!a) return <ErrorBanner message={error ?? 'Không tìm thấy cảnh báo'} onRetry={() => void reload()} />
  return (
    <>
      <PageHeader crumbs={[{ label: 'Cảnh báo', to: `${base}/alerts` }, { label: `#${a.id}` }]} eyebrow={a.deviceCode} title={a.title} />
      <AlertDetail
        alert={a}
        devicePath={`${base}/devices/${a.deviceId}`}
        extra={a.status === 'RESOLVED'
          ? <Callout tone="ok" title="Cảnh báo đã được giải quyết" compact>Quản trị viên đã xử lý sự cố này.</Callout>
          : <Callout tone="info" compact>Cảnh báo được quản trị viên xác nhận và giải quyết. Bạn chỉ có quyền xem.</Callout>}
      />
    </>
  )
}
