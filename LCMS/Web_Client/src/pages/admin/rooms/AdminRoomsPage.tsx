import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { SearchBox } from '../../../components/common/Field'
import { Icon } from '../../../components/common/Icon'
import { Modal } from '../../../components/common/Modal'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { DeviceStatusBadge } from '../../../components/device/DeviceStatusBadge'
import { LockPanel } from '../../../components/lockdown/LockPanel'
import { RoomForm } from '../../../components/room/RoomForm'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { useToast } from '../../../hooks/useToast'
import { roomApi } from '../../../services/api/roomApi'
import type { Device, Room } from '../../../types'
import { cx } from '../../../utils/cx'
import { errorMessage } from '../../../utils/errors'

function OccupancyBar({ room }: { room: Room }) {
  const total = Math.max(1, room.deviceCount ?? 0)
  const locked = room.lockedCount ?? 0
  const online = Math.max(0, (room.onlineCount ?? 0) - locked)
  const pct = (n: number) => `${(n / total) * 100}%`
  return (
    <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-line/60">
      {online > 0 && <div className="bg-ok transition-[width] duration-500" style={{ width: pct(online) }} title={`${online} online`} />}
      {locked > 0 && <div className="bg-warn transition-[width] duration-500" style={{ width: pct(locked) }} title={`${locked} đã khóa`} />}
    </div>
  )
}

function RoomDetailModal({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const { data, reload } = useApi(() => roomApi.get(id), [id], 10_000)
  useRealtimeEvent(['DEVICE_ONLINE', 'DEVICE_OFFLINE', 'DEVICE_UPDATED'], () => void reload())
  if (!data) return <Modal title="Phòng" onClose={onClose}><PageLoader /></Modal>
  const devices = data.devices ?? []
  const online = devices.filter((d) => d.status === 'ONLINE').length
  return (
    <Modal title={data.name} description={data.description || 'Chưa có mô tả'} icon="rooms" onClose={onClose} size="lg">
      <div className="mb-5 grid grid-cols-3 gap-3 text-center">
        {[
          { label: 'Thiết bị', n: devices.length, cls: 'text-ink' },
          { label: 'Online', n: online, cls: 'text-ok' },
          { label: 'Đã khóa', n: devices.filter((d) => d.locked).length, cls: 'text-warn' },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-line bg-surface2/60 px-3 py-2.5">
            <div className={cx('num text-xl font-bold leading-none', s.cls)}>{s.n}</div>
            <div className="mt-1 text-2xs font-semibold uppercase tracking-wider text-muted">{s.label}</div>
          </div>
        ))}
      </div>
      <h3 className="eyebrow mb-2">Thiết bị trong phòng</h3>
      {devices.length === 0 ? (
        <EmptyState icon="monitor" title="Chưa có thiết bị" hint="Gán phòng ở trang Thiết bị → Sửa thiết bị." compact />
      ) : (
        <ul className="mb-5 max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="flex min-w-0 items-center gap-3">
                <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-lg', d.status === 'ONLINE' ? 'bg-accent/10 text-accent' : 'bg-surface3 text-muted')}><Icon name={d.locked ? 'lock' : 'monitor'} size={14} /></span>
                <span className="min-w-0">
                  <Link to={`/admin/devices/${d.id}`} className="num block truncate font-semibold transition hover:text-accent">{d.deviceCode}</Link>
                  <span className="block truncate text-xs text-muted">{d.hostname || '—'}</span>
                </span>
              </span>
              <DeviceStatusBadge device={d as Device} />
            </li>
          ))}
        </ul>
      )}
      {devices.length > 0 && (
        <>
          <h3 className="eyebrow mb-2">Thao tác theo nhóm</h3>
          <div className="rounded-xl border border-line bg-surface2/40 p-4">
            <LockPanel spec={{ scope: 'ROOM', roomId: id }} label={data.name} onDone={onChanged} />
          </div>
        </>
      )}
    </Modal>
  )
}

export function AdminRoomsPage() {
  const toast = useToast()
  const { data, loading, error, reload } = useApi(() => roomApi.list(), [], 15_000)
  useRealtimeEvent(['DEVICE_ONLINE', 'DEVICE_OFFLINE', 'DEVICE_UPDATED'], () => void reload())
  const [q, setQ] = useState('')
  const [form, setForm] = useState<{ room: Room | null } | null>(null)
  const [detail, setDetail] = useState<number | null>(null)
  const [del, setDel] = useState<Room | null>(null)
  const rooms = data ?? []
  const s = q.trim().toLowerCase()
  const list = s ? rooms.filter((r) => r.name.toLowerCase().includes(s) || r.description?.toLowerCase().includes(s)) : rooms
  const totals = rooms.reduce((a, r) => ({ devices: a.devices + (r.deviceCount ?? 0), online: a.online + (r.onlineCount ?? 0), locked: a.locked + (r.lockedCount ?? 0) }), { devices: 0, online: 0, locked: 0 })

  async function doDelete() {
    if (!del) return
    try {
      await roomApi.remove(del.id)
      toast.success(`Đã xóa ${del.name}`)
      setDel(null)
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <>
      <PageHeader eyebrow="Quản lý" title="Phòng / Nhóm" subtitle="Gom thiết bị theo phòng máy để khóa, broadcast hàng loạt và phân quyền theo phòng"
        actions={<Button variant="primary" icon="plus" onClick={() => setForm({ room: null })}>Thêm phòng</Button>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Phòng máy" value={rooms.length} icon="rooms" tone="accent" />
        <StatCard label="Thiết bị đã gán" value={totals.devices} icon="monitor" tone="info" />
        <StatCard label="Online" value={totals.online} icon="wifi" tone="ok" />
        <StatCard label="Đã khóa" value={totals.locked} icon="lock" tone={totals.locked ? 'warn' : 'muted'} />
      </div>
      <div className="mb-4 max-w-md"><SearchBox value={q} onChange={setQ} placeholder="Tìm phòng..." /></div>
      {error && <div className="mb-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
      {loading && !data ? <PageLoader /> : list.length === 0 ? (
        <Card><EmptyState icon="rooms" title={rooms.length === 0 ? 'Chưa có phòng nào' : 'Không tìm thấy phòng'} hint={rooms.length === 0 ? 'Tạo phòng rồi gán thiết bị để thao tác hàng loạt.' : undefined} action={rooms.length === 0 ? <Button variant="primary" icon="plus" onClick={() => setForm({ room: null })}>Thêm phòng</Button> : undefined} /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((r) => {
            const total = r.deviceCount ?? 0
            const online = r.onlineCount ?? 0
            return (
              <Card key={r.id} hover icon="rooms" title={r.name} subtitle={r.description || 'Chưa có mô tả'}
                actions={<><Button size="sm" variant="ghost" icon="edit" aria-label="Sửa phòng" title="Sửa" onClick={() => setForm({ room: r })} /><Button size="sm" variant="ghost" icon="trash" aria-label="Xóa phòng" title="Xóa" onClick={() => setDel(r)} /></>}
                footer={<Button variant="soft" block iconRight="arrowRight" onClick={() => setDetail(r.id)}>Chi tiết & thao tác nhóm</Button>}>
                <div className="mb-3 flex items-end justify-between">
                  <div><span className="num text-3xl font-bold leading-none">{online}</span><span className="num text-sm text-muted">/{total}</span><div className="mt-1 text-xs text-muted">máy đang online</div></div>
                  <div className="num text-right text-xs text-muted">{total ? Math.round((online / total) * 100) : 0}%</div>
                </div>
                <OccupancyBar room={r} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge tone="ok" dot pulse={online > 0} size="sm">{online} online</Badge>
                  <Badge tone="muted" size="sm">{Math.max(0, total - online)} offline</Badge>
                  {!!r.lockedCount && <Badge tone="warn" size="sm"><Icon name="lock" size={10} /> {r.lockedCount} đã khóa</Badge>}
                </div>
              </Card>
            )
          })}
        </div>
      )}
      {form && <RoomForm room={form.room} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {detail !== null && <RoomDetailModal id={detail} onClose={() => setDetail(null)} onChanged={() => void reload()} />}
      {del && <ConfirmDialog danger icon="trash" title={`Xóa phòng ${del.name}?`} message={<>Phòng có <b className="num text-ink">{del.deviceCount ?? 0}</b> thiết bị. Các thiết bị sẽ chuyển về trạng thái chưa gán phòng; quyền cấp theo phòng này sẽ bị gỡ.</>} confirmLabel="Xóa phòng" onConfirm={() => void doDelete()} onCancel={() => setDel(null)} />}
    </>
  )
}
