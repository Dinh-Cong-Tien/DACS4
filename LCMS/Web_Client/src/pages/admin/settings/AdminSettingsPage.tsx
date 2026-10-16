import { useEffect, useState } from 'react'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { TextInput } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { ServerStatusCard } from '../../../components/dashboard/ServerStatusCard'
import { useApi } from '../../../hooks/useApi'
import { useToast } from '../../../hooks/useToast'
import { settingApi } from '../../../services/api/settingApi'
import { userApi } from '../../../services/api/userApi'
import { errorMessage } from '../../../utils/errors'

const LABELS: Record<string, string> = {
  'heartbeat.interval.seconds': 'Chu kỳ heartbeat (giây)',
  'heartbeat.timeout.seconds': 'Timeout heartbeat → TIMEOUT/OFFLINE (giây)',
  'metric.interval.seconds': 'Chu kỳ gửi metric (giây)',
  'process.interval.seconds': 'Chu kỳ gửi danh sách process (giây)',
  'command.timeout.seconds': 'Timeout command (giây)',
  'screen.grid.fps': 'Grid View — FPS',
  'screen.grid.width': 'Grid View — độ rộng ảnh (px)',
  'screen.focus.fps': 'Focus View — FPS',
  'screen.focus.width': 'Focus View — độ rộng ảnh (px)',
  'lockdown.failsafe.seconds': 'Fail-safe: tự mở khóa khi mất Server quá (giây)',
  'lockdown.max.minutes': 'Fail-safe: thời gian khóa tối đa (phút)',
  'metrics.retention.hours': 'Thời gian lưu metric (giờ)',
}

export function AdminSettingsPage() {
  const toast = useToast()
  const { data, loading, error, reload } = useApi(() => settingApi.list(), [])
  const dash = useApi(() => userApi.adminDashboard(), [], 10_000)
  const [vals, setVals] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)

  useEffect(() => {
    if (data) setVals(Object.fromEntries(data.map((s) => [s.settingKey, s.settingValue])))
  }, [data])

  async function save(key: string) {
    setSaving(key)
    try {
      await settingApi.update(key, vals[key])
      toast.success('Đã lưu cấu hình. Agent áp dụng ở lần kết nối kế tiếp.')
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(null)
    }
  }

  if (loading && !data) return <PageLoader />
  return (
    <>
      <PageHeader title="Cài đặt hệ thống" subtitle="Tham số vận hành. Một số giá trị (chu kỳ gửi dữ liệu) được Agent nhận khi kết nối lại." />
      {error && <div className="mb-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Tham số" className="xl:col-span-2" bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {(data ?? []).map((s) => (
              <li key={s.settingKey} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{LABELS[s.settingKey] ?? s.settingKey}</div>
                  <div className="num truncate text-xs text-muted">{s.settingKey}{s.description ? ` — ${s.description}` : ''}</div>
                </div>
                <div className="flex items-center gap-2">
                  <TextInput className="num w-28 text-right" type="number" min={1} value={vals[s.settingKey] ?? ''} onChange={(e) => setVals({ ...vals, [s.settingKey]: e.target.value })} aria-label={s.settingKey} />
                  <Button size="sm" variant="primary" disabled={vals[s.settingKey] === s.settingValue} loading={saving === s.settingKey} onClick={() => void save(s.settingKey)}>Lưu</Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        {dash.data && <ServerStatusCard server={dash.data.server} detailed />}
      </div>
    </>
  )
}
