import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { SearchBox, Select } from '../../../components/common/Field'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { DeviceCard } from '../../../components/device/DeviceCard'
import { DeviceTable } from '../../../components/device/DeviceTable'
import { useApi } from '../../../hooks/useApi'
import { useDebounce } from '../../../hooks/useDebounce'
import { useDevices } from '../../../hooks/useDevices'
import { roomApi } from '../../../services/api/roomApi'

export function UserDevicesPage() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const dq = useDebounce(q, 300)
  const status = params.get('status') ?? ''
  const roomId = params.get('room') ? Number(params.get('room')) : undefined
  const [view, setView] = useState<'table' | 'grid'>('table')
  const rooms = useApi(() => roomApi.listForMe(), [])
  const { devices, loading, error, reload } = useDevices({ q: dq, status: status || undefined, roomId }, 20_000)

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params)
    if (v) n.set(k, v)
    else n.delete(k)
    setParams(n, { replace: true })
  }

  return (
    <>
      <PageHeader title="Thiết bị" subtitle="Danh sách thiết bị bạn được phép theo dõi"
        actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>} />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <div className="min-w-[220px] flex-1"><SearchBox value={q} onChange={setQ} placeholder="Tìm theo mã máy, hostname, IP..." /></div>
          <Select className="w-44" value={status} onChange={(e) => set('status', e.target.value)} aria-label="Lọc trạng thái">
            <option value="">Mọi trạng thái</option>
            <option value="ONLINE">Online</option>
            <option value="OFFLINE">Offline</option>
            <option value="TIMEOUT">Mất tín hiệu</option>
          </Select>
          <Select className="w-44" value={roomId ?? ''} onChange={(e) => set('room', e.target.value)} aria-label="Lọc phòng">
            <option value="">Mọi phòng</option>
            {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
          <div className="flex rounded-lg border border-line p-0.5">
            {(['table', 'grid'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} aria-label={v === 'table' ? 'Dạng bảng' : 'Dạng lưới'} aria-pressed={view === v}
                className={`rounded-md p-1.5 ${view === v ? 'bg-accent/15 text-accent' : 'text-muted'}`}><Icon name={v === 'table' ? 'list' : 'grid'} size={16} /></button>
            ))}
          </div>
        </div>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && devices.length === 0 ? <PageLoader /> : view === 'table' ? (
          <DeviceTable devices={devices} linkTo={(d) => `/devices/${d.id}`} />
        ) : (
          <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-4">{devices.map((d) => <DeviceCard key={d.id} device={d} to={`/devices/${d.id}`} />)}</div>
        )}
      </Card>
    </>
  )
}
