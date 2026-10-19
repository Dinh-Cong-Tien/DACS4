import type { DashboardData } from '../../types'
import { Card } from '../common/Card'

/** Thanh tỷ lệ trạng thái thiết bị: online / offline / đã khóa. */
export function DeviceStatusBar({ counts }: { counts: DashboardData['counts'] }) {
  const total = Math.max(1, counts.total)
  const free = Math.max(0, counts.online - counts.locked)
  const pct = (n: number) => `${((n / total) * 100).toFixed(1)}%`
  const rows = [
    { label: 'Online', n: free, cls: 'bg-ok' },
    { label: 'Đã khóa', n: counts.locked, cls: 'bg-warn' },
    { label: 'Offline', n: counts.offline, cls: 'bg-muted/50' },
  ]
  return (
    <Card title="Trạng thái thiết bị" icon="monitor" subtitle={`${counts.online}/${counts.total} máy đang trực tuyến`}>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-line/60">
        {rows.filter((r) => r.n > 0).map((r) => <div key={r.label} className={`${r.cls} transition-[width] duration-500`} style={{ width: pct(r.n) }} title={`${r.label}: ${r.n}`} />)}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        {rows.map((r) => (
          <div key={r.label} className="rounded-xl border border-line bg-surface2/60 px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-xs text-muted"><i className={`inline-block h-2 w-2 rounded-full ${r.cls}`} />{r.label}</div>
            <div className="num mt-1 text-xl font-bold leading-none">{r.n}</div>
            <div className="num mt-1 text-2xs text-muted">{pct(r.n)}</div>
          </div>
        ))}
      </div>
    </Card>
  )
}
