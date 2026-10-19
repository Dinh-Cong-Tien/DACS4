import { Link } from 'react-router-dom'
import type { Device } from '../../types'
import { cx } from '../../utils/cx'
import { formatPct, formatRate, usageTone } from '../../utils/format'
import { Card } from '../common/Card'
import { EmptyState } from '../common/EmptyState'
import { Icon, type IconName } from '../common/Icon'
import { ProgressBar } from '../common/ProgressBar'

const RANK = ['text-crit', 'text-warn', 'text-warn']

function Top({ devices, pick, title, icon, linkTo }: { devices: Device[]; pick: (d: Device) => number; title: string; icon: IconName; linkTo?: (d: Device) => string }) {
  const online = devices.filter((d) => d.status === 'ONLINE' && d.metric)
  const rows = [...online].sort((a, b) => pick(b) - pick(a)).slice(0, 6)
  const avg = online.length ? online.reduce((n, d) => n + pick(d), 0) / online.length : null
  return (
    <Card title={title} icon={icon} subtitle={avg == null ? 'Chưa có máy online' : `Trung bình ${formatPct(avg, 1)} trên ${online.length} máy`}>
      {rows.length === 0 ? <EmptyState icon="monitor" title="Chưa có thiết bị online" compact /> : (
        <ul className="space-y-3">
          {rows.map((d, i) => {
            const v = pick(d)
            const tone = usageTone(v)
            const name = <span className="num truncate font-medium">{d.deviceCode}</span>
            return (
              <li key={d.id}>
                <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cx('num w-4 shrink-0 text-2xs font-bold', RANK[i] ?? 'text-muted')}>{i + 1}</span>
                    {linkTo ? <Link to={linkTo(d)} className="min-w-0 truncate transition hover:text-accent">{name}</Link> : name}
                    <span className="truncate text-muted">{d.hostname || ''}</span>
                  </span>
                  <span className={cx('num shrink-0 font-semibold', tone === 'crit' ? 'text-crit' : tone === 'warn' ? 'text-warn' : 'text-ink')}>{formatPct(v)}</span>
                </div>
                <ProgressBar value={v} thin />
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

/** Tổng quan CPU / RAM / Network của các thiết bị đang online. */
export function ResourceOverview({ devices, linkTo }: { devices: Device[]; linkTo?: (d: Device) => string }) {
  const net = devices
    .filter((d) => d.status === 'ONLINE' && d.metric)
    .sort((a, b) => b.metric!.networkDownload + b.metric!.networkUpload - (a.metric!.networkDownload + a.metric!.networkUpload))
    .slice(0, 6)
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Top devices={devices} pick={(d) => d.metric!.cpuUsage} title="CPU cao nhất" icon="cpu" linkTo={linkTo} />
      <Top devices={devices} pick={(d) => d.metric!.memoryUsage} title="RAM cao nhất" icon="ram" linkTo={linkTo} />
      <Card title="Lưu lượng mạng" icon="network" subtitle={net.length ? `${net.length} máy có lưu lượng cao nhất` : 'Chưa có dữ liệu'}>
        {net.length === 0 ? <EmptyState icon="network" title="Chưa có dữ liệu mạng" compact /> : (
          <ul className="divide-y divide-line/60">
            {net.map((d) => {
              const name = <span className="num truncate font-medium">{d.deviceCode}</span>
              return (
                <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-xs first:pt-0 last:pb-0">
                  {linkTo ? <Link to={linkTo(d)} className="min-w-0 transition hover:text-accent">{name}</Link> : name}
                  <span className="num flex shrink-0 items-center gap-3 text-muted">
                    <span className="flex items-center gap-1"><Icon name="arrowUp" size={11} className="text-info" />{formatRate(d.metric!.networkUpload)}</span>
                    <span className="flex items-center gap-1"><Icon name="arrowDown" size={11} className="text-ok" />{formatRate(d.metric!.networkDownload)}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
