import { useState } from 'react'
import { AlertTable } from '../../../components/alert/AlertTable'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { Select } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { ALERT_STATUS_LABEL, SEVERITY_LABEL } from '../../../constants'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { alertApi } from '../../../services/api/alertApi'

export function UserAlertsPage() {
  const [status, setStatus] = useState('')
  const [severity, setSeverity] = useState('')
  const alerts = useApi(() => alertApi.list({ status: status || undefined, severity: severity || undefined, limit: 200 }), [status, severity], 20_000)
  useRealtimeEvent(['ALERT_CREATED', 'ALERT_UPDATED'], () => void alerts.reload())

  return (
    <>
      <PageHeader title="Cảnh báo" subtitle="Cảnh báo từ các thiết bị bạn được phép theo dõi" actions={<Button icon="refresh" onClick={() => void alerts.reload()}>Làm mới</Button>} />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap gap-3 border-b border-line p-4">
          <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Lọc trạng thái">
            <option value="">Mọi trạng thái</option>
            {Object.entries(ALERT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select className="w-48" value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Lọc mức độ">
            <option value="">Mọi mức độ</option>
            {Object.entries(SEVERITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </div>
        {alerts.error && <div className="p-4"><ErrorBanner message={alerts.error} onRetry={() => void alerts.reload()} /></div>}
        {alerts.loading && !alerts.data ? <PageLoader /> : <AlertTable alerts={alerts.data ?? []} detailPath={(a) => `/alerts/${a.id}`} />}
      </Card>
    </>
  )
}
