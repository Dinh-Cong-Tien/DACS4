import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { SearchBox, Select } from '../../../components/common/Field'
import { Modal } from '../../../components/common/Modal'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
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

export function AdminDevicesPage() {
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const dq = useDebounce(q, 300)
  const status = params.get('status') ?? ''
  const roomId = params.get('room') ? Number(params.get('room')) : undefined
  const rooms = useApi(() => roomApi.list(), [])
  const { devices, loading, error, reload } = useDevices({ q: dq, status: status || undefined, roomId }, 15_000)
  const [form, setForm] = useState<{ device: Device | null } | null>(null)
  const [del, setDel] = useState<Device | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [lockAll, setLockAll] = useState(false)
  const [lockSel, setLockSel] = useState(false)
  const [busy, setBusy] = useState(false)

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params)
    if (v) n.set(k, v)
    else n.delete(k)
    setParams(n, { replace: true })
  }
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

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
      <PageHeader title="Thiết bị" subtitle="Thêm, sửa, gán phòng, bật/tắt và theo dõi các máy trong hệ thống"
        actions={<>
          <Button icon="lock" onClick={() => setLockAll(true)}>Khóa / mở khóa tất cả</Button>
          <Button variant="primary" icon="plus" onClick={() => setForm({ device: null })}>Thêm thiết bị</Button>
        </>} />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <div className="min-w-[220px] flex-1"><SearchBox value={q} onChange={setQ} placeholder="Tìm theo mã máy, hostname, IP..." /></div>
          <Select className="w-44" value={status} onChange={(e) => set('status', e.target.value)} aria-label="Lọc trạng thái">
            <option value="">Mọi trạng thái</option><option value="ONLINE">Online</option><option value="OFFLINE">Offline</option><option value="TIMEOUT">Mất tín hiệu</option>
          </Select>
          <Select className="w-44" value={roomId ?? ''} onChange={(e) => set('room', e.target.value)} aria-label="Lọc phòng">
            <option value="">Mọi phòng</option>
            {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
          {selected.size > 0 && (
            <>
              <span className="text-sm text-muted">Đã chọn {selected.size}</span>
              <Button size="sm" icon="lock" onClick={() => setLockSel(true)}>Khóa / mở khóa đã chọn</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Bỏ chọn</Button>
            </>
          )}
        </div>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && devices.length === 0 ? <PageLoader /> : (
          <DeviceTable
            devices={devices}
            linkTo={(d) => `/admin/devices/${d.id}`}
            selected={selected}
            onToggle={toggle}
            onToggleAll={(c) => setSelected(c ? new Set(devices.map((d) => d.id)) : new Set())}
            actions={(d) => (
              <span className="inline-flex gap-1">
                <Button size="sm" variant="ghost" icon="edit" onClick={() => setForm({ device: d })} aria-label={`Sửa ${d.deviceCode}`} />
                <Button size="sm" variant="ghost" icon="power" onClick={() => void toggleEnabled(d)} aria-label={d.enabled ? 'Vô hiệu hóa' : 'Kích hoạt'} title={d.enabled ? 'Vô hiệu hóa' : 'Kích hoạt'} />
                <Button size="sm" variant="ghost" icon="trash" onClick={() => setDel(d)} aria-label={`Xóa ${d.deviceCode}`} />
              </span>
            )}
          />
        )}
      </Card>

      {form && <DeviceForm device={form.device} rooms={rooms.data ?? []} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {del && <ConfirmDialog danger title={`Xóa ${del.deviceCode}?`} message="Thiết bị, Agent, metric và quyền liên quan sẽ bị xóa vĩnh viễn." confirmLabel="Xóa" loading={busy} onConfirm={() => void doDelete()} onCancel={() => setDel(null)} />}
      {lockAll && <Modal title="Toàn bộ thiết bị" onClose={() => setLockAll(false)}><LockPanel spec={{ scope: 'ALL' }} label="tất cả thiết bị" onDone={() => void reload()} /></Modal>}
      {lockSel && <Modal title={`${selected.size} thiết bị đã chọn`} onClose={() => setLockSel(false)}><LockPanel spec={{ scope: 'SELECTED', deviceIds: [...selected] }} label="thiết bị đã chọn" onDone={() => void reload()} /></Modal>}
    </>
  )
}
