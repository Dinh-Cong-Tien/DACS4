import { useMemo, useState } from 'react'
import { AlertTable } from '../../../components/alert/AlertTable'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { SearchBox, Select } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { SkeletonRows } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { Segmented } from '../../../components/common/Tabs'
import { SEVERITY_LABEL } from '../../../constants'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { alertApi } from '../../../services/api/alertApi'
import type { AlertStatus } from '../../../types'

type StatusFilter = '' | AlertStatus

export function UserAlertsPage() {
  const [status, setStatus] = useState<StatusFilter>('')
  const [severity, setSeverity] = useState('')
  const [q, setQ] = useState('')
  const alerts = useApi(() => alertApi.list({ status: status || undefined, severity: severity || undefined, limit: 200 }), [status, severity], 20_000)
  const all = useApi(() => alertApi.list({ limit: 300 }), [], 30_000)
  useRealtimeEvent(['ALERT_CREATED', 'ALERT_UPDATED'], () => { void alerts.reload(); void all.reload() })

  const counts = useMemo(() => {
    const a = all.data ?? []
    return { total: a.length, OPEN: a.filter((x) => x.status === 'OPEN').length, ACKNOWLEDGED: a.filter((x) => x.status === 'ACKNOWLEDGED').length, RESOLVED: a.filter((x) => x.status === 'RESOLVED').length, critical: a.filter((x) => x.status !== 'RESOLVED' && (x.severity === 'CRITICAL' || x.severity === 'HIGH')).length }
  }, [all.data])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    const items = alerts.data ?? []
    return s ? items.filter((a) => [a.deviceCode, a.hostname, a.title, a.message].some((v) => v?.toLowerCase().includes(s))) : items
  }, [alerts.data, q])

  return (
    <>
      <PageHeader eyebrow="Giám sát" title="Cảnh báo" subtitle="Cảnh báo từ các thiết bị bạn được phép theo dõi, cập nhật theo thời gian thực" actions={<Button icon="refresh" onClick={() => void alerts.reload()}>Làm mới</Button>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="Đang mở" value={counts.OPEN} icon="alert" tone={counts.OPEN ? 'crit' : 'ok'} onClick={() => setStatus('OPEN')} />
        <StatCard label="Mức cao / nghiêm trọng" value={counts.critical} icon="zap" tone={counts.critical ? 'crit' : 'muted'} hint="chưa giải quyết" />
        <StatCard label="Đã giải quyết" value={counts.RESOLVED} icon="checkCircle" tone="ok" onClick={() => setStatus('RESOLVED')} />
      </div>
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface2/40 p-4">
          <div className="min-w-[220px] flex-1"><SearchBox value={q} onChange={setQ} placeholder="Tìm theo thiết bị, tiêu đề, nội dung..." /></div>
          <Segmented<StatusFilter>
            value={status}
            onChange={setStatus}
            items={[
              { key: '', label: 'Tất cả', count: counts.total },
              { key: 'OPEN', label: 'Đang mở', tone: 'crit', count: counts.OPEN },
              { key: 'ACKNOWLEDGED', label: 'Đã xác nhận', tone: 'warn', count: counts.ACKNOWLEDGED },
              { key: 'RESOLVED', label: 'Đã giải quyết', tone: 'ok', count: counts.RESOLVED },
            ]}
          />
          <Select className="w-44" value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Lọc mức độ">
            <option value="">Mọi mức độ</option>
            {Object.entries(SEVERITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </div>
        {alerts.error && <div className="p-4"><ErrorBanner message={alerts.error} onRetry={() => void alerts.reload()} /></div>}
        {alerts.loading && !alerts.data ? <SkeletonRows rows={6} /> : <AlertTable alerts={list} detailPath={(a) => `/alerts/${a.id}`} devicePath={(a) => `/devices/${a.deviceId}`} />}
      </Card>
    </>
  )
}
