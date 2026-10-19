import { useEffect, useMemo, useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Callout } from '../../../components/common/Callout'
import { Card } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { TextInput } from '../../../components/common/Field'
import { Icon, type IconName } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { ServerStatusCard } from '../../../components/dashboard/ServerStatusCard'
import { useApi } from '../../../hooks/useApi'
import { useToast } from '../../../hooks/useToast'
import { settingApi, type Setting } from '../../../services/api/settingApi'
import { userApi } from '../../../services/api/userApi'
import { cx } from '../../../utils/cx'
import { errorMessage } from '../../../utils/errors'
import { timeAgo } from '../../../utils/format'

interface Meta { label: string; unit: string; hint?: string }
const META: Record<string, Meta> = {
  'heartbeat.interval.seconds': { label: 'Chu kỳ heartbeat', unit: 'giây', hint: 'Agent gửi tín hiệu sống về máy chủ qua TCP.' },
  'heartbeat.timeout.seconds': { label: 'Timeout heartbeat', unit: 'giây', hint: 'Quá thời gian này thiết bị chuyển sang Mất tín hiệu / Offline.' },
  'metric.interval.seconds': { label: 'Chu kỳ gửi metric', unit: 'giây', hint: 'CPU, RAM, ổ đĩa, mạng.' },
  'process.interval.seconds': { label: 'Chu kỳ gửi danh sách process', unit: 'giây' },
  'command.timeout.seconds': { label: 'Timeout lệnh', unit: 'giây', hint: 'Lệnh không được Agent phản hồi sẽ đánh dấu Quá thời gian.' },
  'screen.grid.fps': { label: 'Grid View — FPS', unit: 'fps' },
  'screen.grid.width': { label: 'Grid View — độ rộng ảnh', unit: 'px' },
  'screen.focus.fps': { label: 'Focus View — FPS', unit: 'fps' },
  'screen.focus.width': { label: 'Focus View — độ rộng ảnh', unit: 'px' },
  'lockdown.failsafe.seconds': { label: 'Fail-safe: tự mở khóa khi mất máy chủ', unit: 'giây' },
  'lockdown.max.minutes': { label: 'Fail-safe: thời gian khóa tối đa', unit: 'phút' },
  'metrics.retention.hours': { label: 'Thời gian lưu metric', unit: 'giờ' },
}
const GROUPS: { key: string; title: string; icon: IconName; desc: string; match: (k: string) => boolean }[] = [
  { key: 'conn', title: 'Kết nối Agent', icon: 'agent', desc: 'Heartbeat và timeout của kết nối TCP giữa Agent và máy chủ.', match: (k) => k.startsWith('heartbeat.') || k.startsWith('command.') },
  { key: 'collect', title: 'Thu thập dữ liệu', icon: 'activity', desc: 'Tần suất Agent gửi số liệu và danh sách process.', match: (k) => k.startsWith('metric.') || k.startsWith('process.') || k.startsWith('metrics.') },
  { key: 'screen', title: 'Truyền màn hình', icon: 'monitor', desc: 'Chất lượng và tốc độ khung hình khi xem màn hình.', match: (k) => k.startsWith('screen.') },
  { key: 'lock', title: 'Khóa máy & an toàn', icon: 'lock', desc: 'Cơ chế fail-safe để máy trạm không bị khóa vĩnh viễn.', match: (k) => k.startsWith('lockdown.') },
]

export function AdminSettingsPage() {
  const toast = useToast()
  const { data, loading, error, reload } = useApi(() => settingApi.list(), [])
  const dash = useApi(() => userApi.adminDashboard(), [], 10_000)
  const [vals, setVals] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [savingAll, setSavingAll] = useState(false)

  useEffect(() => {
    if (data) setVals(Object.fromEntries(data.map((s) => [s.settingKey, s.settingValue])))
  }, [data])

  const dirty = useMemo(() => (data ?? []).filter((s) => vals[s.settingKey] !== undefined && vals[s.settingKey] !== s.settingValue), [data, vals])
  const invalid = (s: Setting) => { const v = vals[s.settingKey]; return v === '' || Number(v) < 1 || Number.isNaN(Number(v)) }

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
  async function saveAll() {
    setSavingAll(true)
    try {
      for (const s of dirty) await settingApi.update(s.settingKey, vals[s.settingKey])
      toast.success(`Đã lưu ${dirty.length} cấu hình.`)
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
      void reload()
    } finally {
      setSavingAll(false)
    }
  }
  const revert = () => data && setVals(Object.fromEntries(data.map((s) => [s.settingKey, s.settingValue])))

  if (loading && !data) return <PageLoader />
  const settings = data ?? []
  const grouped = GROUPS.map((g) => ({ ...g, items: settings.filter((s) => g.match(s.settingKey)) })).filter((g) => g.items.length)
  const rest = settings.filter((s) => !GROUPS.some((g) => g.match(s.settingKey)))
  if (rest.length) grouped.push({ key: 'other', title: 'Khác', icon: 'settings', desc: '', match: () => true, items: rest })

  const row = (s: Setting) => {
    const meta = META[s.settingKey]
    const changed = vals[s.settingKey] !== undefined && vals[s.settingKey] !== s.settingValue
    const bad = invalid(s)
    return (
      <li key={s.settingKey} className={cx('flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition', changed && 'bg-accent/[0.04]')}>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-medium">{meta?.label ?? s.settingKey}{changed && <Badge tone="accent" size="sm">Chưa lưu</Badge>}</div>
          <div className="mt-0.5 text-xs text-muted">{meta?.hint ?? s.description ?? ''}</div>
          <div className="num mt-0.5 text-2xs text-muted/70">{s.settingKey}{s.updatedAt ? ` · cập nhật ${timeAgo(s.updatedAt)}` : ''}</div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <TextInput className={cx('num w-32 pr-12 text-right', bad && 'border-crit focus:border-crit focus:ring-crit/15')} type="number" min={1} value={vals[s.settingKey] ?? ''} onChange={(e) => setVals({ ...vals, [s.settingKey]: e.target.value })} aria-label={meta?.label ?? s.settingKey} />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{meta?.unit ?? ''}</span>
          </div>
          <Button size="sm" variant={changed ? 'primary' : 'secondary'} icon="check" disabled={!changed || bad} loading={saving === s.settingKey} onClick={() => void save(s.settingKey)}>Lưu</Button>
        </div>
      </li>
    )
  }

  return (
    <>
      <PageHeader eyebrow="Hệ thống" title="Cài đặt hệ thống" subtitle="Tham số vận hành của máy chủ và Agent. Các chu kỳ gửi dữ liệu được Agent nhận khi kết nối lại."
        actions={dirty.length > 0 ? <><Button variant="ghost" icon="rotate" onClick={revert}>Hoàn tác</Button><Button variant="primary" icon="check" loading={savingAll} disabled={dirty.some(invalid)} onClick={() => void saveAll()}>Lưu {dirty.length} thay đổi</Button></> : undefined} />
      {error && <div className="mb-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {grouped.map((g) => (
            <Card key={g.key} title={g.title} icon={g.icon} subtitle={g.desc || undefined} bodyClassName="p-0">
              <ul className="divide-y divide-line">{g.items.map(row)}</ul>
            </Card>
          ))}
        </div>
        <div className="space-y-4">
          {dash.data && <ServerStatusCard server={dash.data.server} detailed />}
          <Callout tone="info" title="Lưu ý khi thay đổi">
            <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
              <li>Timeout heartbeat nên lớn hơn chu kỳ heartbeat ít nhất 2–3 lần.</li>
              <li>FPS và độ rộng ảnh cao làm tăng băng thông LAN và CPU máy trạm.</li>
              <li>Fail-safe giúp máy tự mở khóa khi mất máy chủ, tránh khóa vĩnh viễn.</li>
            </ul>
          </Callout>
          <div className="card flex items-center gap-3 p-4 text-xs text-muted"><Icon name="shield" size={16} className="shrink-0 text-accent" /> Mọi thay đổi cấu hình đều được ghi vào Nhật ký (Audit).</div>
        </div>
      </div>
    </>
  )
}
