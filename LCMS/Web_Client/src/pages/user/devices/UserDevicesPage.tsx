import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { SearchBox, Select } from '../../../components/common/Field'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { SkeletonRows } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { Segmented } from '../../../components/common/Tabs'
import { DeviceCard } from '../../../components/device/DeviceCard'
import { DeviceTable } from '../../../components/device/DeviceTable'
import { useApi } from '../../../hooks/useApi'
import { useDebounce } from '../../../hooks/useDebounce'
import { useDevices } from '../../../hooks/useDevices'
import { roomApi } from '../../../services/api/roomApi'

type StatusFilter = '' | 'ONLINE' | 'OFFLINE' | 'TIMEOUT'

export function UserDevicesPage() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const dq = useDebounce(q, 300)
  const status = (params.get('status') ?? '') as StatusFilter
  const roomId = params.get('room') ? Number(params.get('room')) : undefined
  const [view, setView] = useState<'grid' | 'table'>('grid')
  const rooms = useApi(() => roomApi.listForMe(), [])
  const all = useDevices({ q: dq, roomId }, 20_000)
  const { loading, error, reload } = all
  const devices = useMemo(() => all.devices.filter((d) => !status || d.status === status), [all.devices, status])
  const counts = useMemo(() => ({
    total: all.devices.length,
    ONLINE: all.devices.filter((d) => d.status === 'ONLINE').length,
    OFFLINE: all.devices.filter((d) => d.status === 'OFFLINE').length,
    TIMEOUT: all.devices.filter((d) => d.status === 'TIMEOUT').length,
    screen: all.devices.filter((d) => d.canViewScreen !== false).length,
  }), [all.devices])

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params)
    if (v) n.set(k, v)
    else n.delete(k)
    setParams(n, { replace: true })
  }

  return (
    <>
      <PageHeader eyebrow="Giám sát" title="Thiết bị" subtitle="Danh sách máy trạm bạn được phép theo dõi, cập nhật trạng thái theo thời gian thực"
        actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="Được cấp quyền" value={counts.total} icon="monitor" tone="accent" hint={`${counts.screen} máy được xem màn hình`} onClick={() => set('status', '')} />
        <StatCard label="Online" value={counts.ONLINE} icon="wifi" tone="ok" onClick={() => set('status', 'ONLINE')} />
        <StatCard label="Offline / mất tín hiệu" value={counts.OFFLINE + counts.TIMEOUT} icon="wifiOff" tone="muted" onClick={() => set('status', 'OFFLINE')} />
      </div>
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface2/40 p-4">
          <div className="min-w-[220px] flex-1"><SearchBox value={q} onChange={setQ} placeholder="Tìm theo mã máy, hostname, IP..." /></div>
          <Segmented<StatusFilter>
            value={status}
            onChange={(v) => set('status', v)}
            items={[
              { key: '', label: 'Tất cả', count: counts.total },
              { key: 'ONLINE', label: 'Online', tone: 'ok', count: counts.ONLINE },
              { key: 'OFFLINE', label: 'Offline', tone: 'muted', count: counts.OFFLINE },
              { key: 'TIMEOUT', label: 'Mất tín hiệu', tone: 'warn', count: counts.TIMEOUT },
            ]}
          />
          <Select className="w-44" value={roomId ?? ''} onChange={(e) => set('room', e.target.value)} aria-label="Lọc phòng">
            <option value="">Mọi phòng</option>
            {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
          <Segmented<'grid' | 'table'> value={view} onChange={setView} items={[{ key: 'grid', label: '', icon: 'grid' }, { key: 'table', label: '', icon: 'list' }]} />
        </div>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && devices.length === 0 ? <SkeletonRows rows={6} /> : devices.length === 0 ? (
          <EmptyState icon="monitor" title={counts.total === 0 ? 'Bạn chưa được cấp quyền xem thiết bị nào' : 'Không có thiết bị phù hợp'} hint={counts.total === 0 ? 'Liên hệ quản trị viên để được cấp quyền theo phòng hoặc từng máy.' : 'Thử đổi bộ lọc hoặc từ khóa.'} />
        ) : view === 'table' ? (
          <DeviceTable devices={devices} linkTo={(d) => `/devices/${d.id}`} />
        ) : (
          <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{devices.map((d) => <DeviceCard key={d.id} device={d} to={`/devices/${d.id}`} />)}</div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-muted">
          <span>Hiển thị <span className="num font-semibold text-ink">{devices.length}</span> / {counts.total} thiết bị</span>
          <span className="flex items-center gap-1.5"><Icon name="refresh" size={12} /> Tự làm mới mỗi 20 giây · cập nhật tức thời qua WebSocket</span>
        </div>
      </Card>
    </>
  )
}
