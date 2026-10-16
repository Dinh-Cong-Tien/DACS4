import type { DashboardData } from '../../types'
import { Card } from '../common/Card'

/** Thanh tỷ lệ trạng thái thiết bị: online / offline / đã khóa. */
export function DeviceStatusBar({ counts }: { counts: DashboardData['counts'] }) {
  const total = Math.max(1, counts.total)
  const seg = (n: number, cls: string, label: string) => (n > 0 ? <div className={cls} style={{ width: `${(n / total) * 100}%` }} title={`${label}: ${n}`} /> : null)
  return (
    <Card title="Trạng thái thiết bị">
      <div className="flex h-3 overflow-hidden rounded-full bg-line/60">
        {seg(counts.online - counts.locked > 0 ? counts.online - counts.locked : 0, 'bg-ok', 'Online')}
        {seg(counts.locked, 'bg-warn', 'Đã khóa')}
        {seg(counts.offline, 'bg-muted/60', 'Offline')}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
        <span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-ok" />Online {counts.online}</span>
        <span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-warn" />Đã khóa {counts.locked}</span>
        <span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-muted/60" />Offline {counts.offline}</span>
      </div>
    </Card>
  )
}
