import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { AlertDetail } from '../../../components/alert/AlertDetail'
import { Button } from '../../../components/common/Button'
import { Callout } from '../../../components/common/Callout'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { useToast } from '../../../hooks/useToast'
import { alertApi } from '../../../services/api/alertApi'
import { errorMessage } from '../../../utils/errors'

export function AdminAlertDetailPage() {
  const id = Number(useParams().id)
  const toast = useToast()
  const { data: a, loading, error, reload } = useApi(() => alertApi.get(id), [id])
  useRealtimeEvent('ALERT_UPDATED', (e) => e.id === id && void reload())
  const [busy, setBusy] = useState<'ack' | 'resolve' | null>(null)
  if (loading && !a) return <PageLoader />
  if (!a) return <ErrorBanner message={error ?? 'Không tìm thấy cảnh báo'} onRetry={() => void reload()} />

  async function act(kind: 'ack' | 'resolve') {
    setBusy(kind)
    try {
      if (kind === 'ack') await alertApi.acknowledge(id)
      else await alertApi.resolve(id)
      toast.success(kind === 'ack' ? 'Đã xác nhận cảnh báo' : 'Đã giải quyết cảnh báo')
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Cảnh báo', to: '/admin/alerts' }, { label: `#${a.id}` }]}
        eyebrow={a.deviceCode}
        title={a.title}
        actions={a.status !== 'RESOLVED' ? (
          <>
            {a.status === 'OPEN' && <Button icon="check" loading={busy === 'ack'} onClick={() => void act('ack')}>Xác nhận</Button>}
            <Button variant="primary" icon="checkCircle" loading={busy === 'resolve'} onClick={() => void act('resolve')}>Đánh dấu đã giải quyết</Button>
          </>
        ) : undefined}
      />
      <AlertDetail
        alert={a}
        devicePath={`/admin/devices/${a.deviceId}`}
        extra={a.status === 'RESOLVED'
          ? <Callout tone="ok" title="Cảnh báo đã được giải quyết">Nếu sự cố tái diễn, Alert Engine sẽ tạo cảnh báo mới theo quy tắc hiện hành.</Callout>
          : <Callout tone={a.status === 'OPEN' ? 'warn' : 'info'} title={a.status === 'OPEN' ? 'Cảnh báo đang mở' : 'Đã xác nhận, đang xử lý'}>Xác nhận để báo cho người khác biết bạn đang xử lý; đánh dấu đã giải quyết khi sự cố kết thúc.</Callout>}
      />
    </>
  )
}
