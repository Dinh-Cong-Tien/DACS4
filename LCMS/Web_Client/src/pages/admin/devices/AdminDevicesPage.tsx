import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { SearchBox, Select } from '../../../components/common/Field'
import { Icon } from '../../../components/common/Icon'
import { Modal } from '../../../components/common/Modal'
import { PageHeader } from '../../../components/common/PageHeader'
import { SkeletonRows } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { Segmented } from '../../../components/common/Tabs'
import { DeviceCard } from '../../../components/device/DeviceCard'
import { DeviceForm } from '../../../components/device/DeviceForm'
import { DeviceTable } from '../../../components/device/DeviceTable'
import { LockPanel } from '../../../components/lockdown/LockPanel'
import { useApi } from '../../../hooks/useApi'
import { useDebounce } from '../../../hooks/useDebounce'
import { useDevices } from '../../../hooks/useDevices'
import { useToast } from '../../../hooks/useToast'
import { deviceApi } from '../../../services/api/deviceApi'
import { roomApi } from '../../../services/api/roomApi'
import type { Device } from '../../../types'
import { errorMessage } from '../../../utils/errors'

type StatusFilter = '' | 'ONLINE' | 'OFFLINE' | 'TIMEOUT'

export function AdminDevicesPage() {
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const dq = useDebounce(q, 300)
  const status = (params.get('status') ?? '') as StatusFilter
  const roomId = params.get('room') ? Number(params.get('room')) : undefined
  const [view, setView] = useState<'table' | 'grid'>('table')
  const rooms = useApi(() => roomApi.list(), [])
  const all = useDevices({ q: dq, roomId }, 15_000)
  const { loading, error, reload } = all
  const devices = useMemo(() => all.devices.filter((d) => !status || d.status === status), [all.devices, status])
  const [form, setForm] = useState<{ device: Device | null } | null>(null)
  const [del, setDel] = useState<Device | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [lockAll, setLockAll] = useState(false)
  const [lockSel, setLockSel] = useState(false)
  const [busy, setBusy] = useState(false)

  const counts = useMemo(() => ({
    total: all.devices.length,
    ONLINE: all.devices.filter((d) => d.status === 'ONLINE').length,
    OFFLINE: all.devices.filter((d) => d.status === 'OFFLINE').length,
    TIMEOUT: all.devices.filter((d) => d.status === 'TIMEOUT').length,
    locked: all.devices.filter((d) => d.locked).length,
    disabled: all.devices.filter((d) => !d.enabled).length,
  }), [all.devices])

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params)
    if (v) n.set(k, v)
    else n.delete(k)
    setParams(n, { replace: true })
  }
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const room = (rooms.data ?? []).find((r) => r.id === roomId)

  async function toggleEnabled(d: Device) {
    try {
      await deviceApi.setEnabled(d.id, !d.enabled)
      toast.success(d.enabled ? `Đã vô hiệu hóa ${d.deviceCode}` : `Đã kích hoạt ${d.deviceCode}`)
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  async function doDelete() {
    if (!del) return
    setBusy(true)
    try {
      await deviceApi.remove(del.id)
      toast.success(`Đã xóa ${del.deviceCode}`)
      setDel(null)
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Giám sát"
        title="Thiết bị"
        subtitle="Thêm, sửa, gán phòng, bật/tắt và theo dõi các máy trạm trong hệ thống"
        actions={<>
          <Button icon="lock" onClick={() => setLockAll(true)}>Khóa / mở khóa tất cả</Button>
          <Button variant="primary" icon="plus" onClick={() => setForm({ device: null })}>Thêm thiết bị</Button>
        </>}
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tổng thiết bị" value={counts.total} icon="monitor" tone="accent" hint={counts.disabled ? `${counts.disabled} vô hiệu hóa` : undefined} onClick={() => set('status', '')} />
        <StatCard label="Online" value={counts.ONLINE} icon="wifi" tone="ok" onClick={() => set('status', 'ONLINE')} />
        <StatCard label="Offline / mất tín hiệu" value={counts.OFFLINE + counts.TIMEOUT} icon="wifiOff" tone="muted" hint={counts.TIMEOUT ? `${counts.TIMEOUT} mất tín hiệu` : undefined} onClick={() => set('status', 'OFFLINE')} />
        <StatCard label="Đang khóa" value={counts.locked} icon="lock" tone={counts.locked ? 'warn' : 'muted'} />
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
          <Segmented<'table' | 'grid'> value={view} onChange={setView} items={[{ key: 'table', label: '', icon: 'list' }, { key: 'grid', label: '', icon: 'grid' }]} />
        </div>
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b border-accent/30 bg-accent/[0.06] px-4 py-2.5 text-sm animate-fadeIn">
            <span className="flex items-center gap-2 font-medium"><Icon name="checkCircle" size={16} className="text-accent" /> Đã chọn <span className="num">{selected.size}</span> thiết bị</span>
            <span className="ml-auto flex items-center gap-2">
              <Button size="sm" variant="primary" icon="lock" onClick={() => setLockSel(true)}>Khóa / mở khóa đã chọn</Button>
              <Button size="sm" variant="ghost" icon="x" onClick={() => setSelected(new Set())}>Bỏ chọn</Button>
            </span>
          </div>
        )}
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && devices.length === 0 ? <SkeletonRows rows={6} /> : view === 'grid' ? (
          devices.length === 0 ? <div className="p-6 text-center text-sm text-muted">Không có thiết bị phù hợp.</div> : (
            <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{devices.map((d) => <DeviceCard key={d.id} device={d} to={`/admin/devices/${d.id}`} />)}</div>
          )
        ) : (
          <DeviceTable
            devices={devices}
            linkTo={(d) => `/admin/devices/${d.id}`}
            selected={selected}
            onToggle={toggle}
            onToggleAll={(c) => setSelected(c ? new Set(devices.map((d) => d.id)) : new Set())}
            actions={(d) => (
              <span className="inline-flex gap-1">
                <Button size="sm" variant="ghost" icon="edit" onClick={() => setForm({ device: d })} aria-label={`Sửa ${d.deviceCode}`} title="Sửa" />
                <Button size="sm" variant="ghost" icon="power" onClick={() => void toggleEnabled(d)} aria-label={d.enabled ? 'Vô hiệu hóa' : 'Kích hoạt'} title={d.enabled ? 'Vô hiệu hóa' : 'Kích hoạt'} className={d.enabled ? '' : 'text-warn'} />
                <Button size="sm" variant="ghost" icon="trash" onClick={() => setDel(d)} aria-label={`Xóa ${d.deviceCode}`} title="Xóa" />
              </span>
            )}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-muted">
          <span>Hiển thị <span className="num font-semibold text-ink">{devices.length}</span> / {counts.total} thiết bị{room ? ` trong ${room.name}` : ''}</span>
          <span className="flex items-center gap-1.5"><Icon name="refresh" size={12} /> Tự làm mới mỗi 15 giây · cập nhật tức thời qua WebSocket</span>
        </div>
      </Card>

      {form && <DeviceForm device={form.device} rooms={rooms.data ?? []} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {del && <ConfirmDialog danger icon="trash" title={`Xóa ${del.deviceCode}?`} message="Thiết bị, credential Agent, số liệu và quyền liên quan sẽ bị xóa vĩnh viễn. Nhật ký thao tác vẫn được giữ lại." confirmLabel="Xóa thiết bị" loading={busy} onConfirm={() => void doDelete()} onCancel={() => setDel(null)} />}
      {lockAll && <Modal title="Toàn bộ thiết bị" description={`Áp dụng cho ${counts.ONLINE} máy đang online.`} icon="lock" onClose={() => setLockAll(false)}><LockPanel spec={{ scope: 'ALL' }} label="tất cả thiết bị" onDone={() => void reload()} /></Modal>}
      {lockSel && <Modal title={`${selected.size} thiết bị đã chọn`} description="Lệnh được gửi tới từng Agent qua kết nối TCP." icon="lock" onClose={() => setLockSel(false)}><LockPanel spec={{ scope: 'SELECTED', deviceIds: [...selected] }} label="thiết bị đã chọn" onDone={() => void reload()} /></Modal>}
    </>
  )
}
