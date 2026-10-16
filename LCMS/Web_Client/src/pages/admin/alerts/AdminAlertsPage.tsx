import { useState } from 'react'
import { AlertTable } from '../../../components/alert/AlertTable'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { Select } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { RouteTabs } from '../../../components/common/Tabs'
import { ALERT_STATUS_LABEL, SEVERITY_LABEL } from '../../../constants'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { useToast } from '../../../hooks/useToast'
import { alertApi } from '../../../services/api/alertApi'
import { errorMessage } from '../../../utils/errors'

export function AlertsTabs() {
  return (
    <div className="mb-5">
      <RouteTabs items={[{ to: '/admin/alerts', label: 'Cảnh báo', icon: 'alert', end: true }, { to: '/admin/alert-rules', label: 'Quy tắc cảnh báo', icon: 'settings' }]} />
    </div>
  )
}

export function AdminAlertsPage() {
  const toast = useToast()
  const [status, setStatus] = useState('')
  const [severity, setSeverity] = useState('')
  const alerts = useApi(() => alertApi.list({ status: status || undefined, severity: severity || undefined, limit: 300 }), [status, severity], 15_000)
  useRealtimeEvent(['ALERT_CREATED', 'ALERT_UPDATED'], () => void alerts.reload())

  async function act(kind: 'ack' | 'resolve', id: number) {
    try {
      if (kind === 'ack') await alertApi.acknowledge(id)
      else await alertApi.resolve(id)
      toast.success(kind === 'ack' ? 'Đã xác nhận cảnh báo' : 'Đã giải quyết cảnh báo')
      void alerts.reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <>
      <PageHeader title="Cảnh báo" subtitle="Xác nhận và giải quyết cảnh báo từ Alert Engine" actions={<Button icon="refresh" onClick={() => void alerts.reload()}>Làm mới</Button>} />
      <AlertsTabs />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap gap-3 border-b border-line p-4">
          <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Lọc trạng thái"><option value="">Mọi trạng thái</option>{Object.entries(ALERT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <Select className="w-48" value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Lọc mức độ"><option value="">Mọi mức độ</option>{Object.entries(SEVERITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        </div>
        {alerts.error && <div className="p-4"><ErrorBanner message={alerts.error} onRetry={() => void alerts.reload()} /></div>}
        {alerts.loading && !alerts.data ? <PageLoader /> : (
          <AlertTable alerts={alerts.data ?? []} detailPath={(a) => `/admin/alerts/${a.id}`}
            actions={(a) => a.status === 'RESOLVED' ? null : (
              <span className="inline-flex gap-1">
                {a.status === 'OPEN' && <Button size="sm" onClick={() => void act('ack', a.id)}>Xác nhận</Button>}
                <Button size="sm" variant="primary" onClick={() => void act('resolve', a.id)}>Giải quyết</Button>
              </span>
            )} />
        )}
      </Card>
    </>
  )
}
