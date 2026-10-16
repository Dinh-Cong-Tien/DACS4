import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Modal } from '../../../components/common/Modal'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { DeviceStatusBadge } from '../../../components/device/DeviceStatusBadge'
import { LockPanel } from '../../../components/lockdown/LockPanel'
import { RoomForm } from '../../../components/room/RoomForm'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { useToast } from '../../../hooks/useToast'
import { roomApi } from '../../../services/api/roomApi'
import type { Device, Room } from '../../../types'
import { errorMessage } from '../../../utils/errors'

function RoomDetailModal({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const { data, reload } = useApi(() => roomApi.get(id), [id], 10_000)
  useRealtimeEvent(['DEVICE_ONLINE', 'DEVICE_OFFLINE', 'DEVICE_UPDATED'], () => void reload())
  if (!data) return <Modal title="Phòng" onClose={onClose}><PageLoader /></Modal>
  return (
    <Modal title={data.name} onClose={onClose} size="lg">
      <p className="mb-4 text-sm text-muted">{data.description || 'Chưa có mô tả'}</p>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Thiết bị trong phòng ({data.devices?.length ?? 0})</h3>
      {(data.devices ?? []).length === 0 ? <p className="mb-4 text-sm text-muted">Chưa có thiết bị. Gán phòng ở trang Thiết bị → Sửa.</p> : (
        <ul className="mb-5 divide-y divide-line rounded-lg border border-line">
          {data.devices!.map((d) => (
            <li key={d.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
              <Link to={`/admin/devices/${d.id}`} className="font-medium hover:text-accent">{d.deviceCode}</Link>
              <DeviceStatusBadge device={d as Device} />
            </li>
          ))}
        </ul>
      )}
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Thao tác theo nhóm</h3>
      {(data.devices ?? []).length > 0 ? <LockPanel spec={{ scope: 'ROOM', roomId: id }} label={data.name} onDone={onChanged} /> : <p className="text-sm text-muted">Phòng trống.</p>}
    </Modal>
  )
}

export function AdminRoomsPage() {
  const toast = useToast()
  const { data, loading, error, reload } = useApi(() => roomApi.list(), [], 15_000)
  useRealtimeEvent(['DEVICE_ONLINE', 'DEVICE_OFFLINE', 'DEVICE_UPDATED'], () => void reload())
  const [form, setForm] = useState<{ room: Room | null } | null>(null)
  const [detail, setDetail] = useState<number | null>(null)
  const [del, setDel] = useState<Room | null>(null)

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
      <PageHeader title="Phòng / Nhóm" subtitle="Gom thiết bị theo phòng để thao tác hàng loạt và phân quyền"
        actions={<Button variant="primary" icon="plus" onClick={() => setForm({ room: null })}>Thêm phòng</Button>} />
      {error && <div className="mb-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
      {loading && !data ? <PageLoader /> : (data ?? []).length === 0 ? (
        <Card><EmptyState icon="rooms" title="Chưa có phòng nào" action={<Button variant="primary" icon="plus" onClick={() => setForm({ room: null })}>Thêm phòng</Button>} /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {(data ?? []).map((r) => (
            <Card key={r.id} title={r.name} subtitle={r.description || undefined}
              actions={<><Button size="sm" variant="ghost" icon="edit" aria-label="Sửa phòng" onClick={() => setForm({ room: r })} /><Button size="sm" variant="ghost" icon="trash" aria-label="Xóa phòng" onClick={() => setDel(r)} /></>}>
              <div className="mb-4 flex flex-wrap gap-2">
                <Badge tone="accent">{r.deviceCount ?? 0} máy</Badge>
                <Badge tone="ok" dot>{r.onlineCount ?? 0} online</Badge>
                {!!r.lockedCount && <Badge tone="warn">{r.lockedCount} đã khóa</Badge>}
              </div>
              <Button className="w-full" icon="chevronRight" onClick={() => setDetail(r.id)}>Chi tiết & thao tác nhóm</Button>
            </Card>
          ))}
        </div>
      )}
      {form && <RoomForm room={form.room} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {detail !== null && <RoomDetailModal id={detail} onClose={() => setDetail(null)} onChanged={() => void reload()} />}
      {del && <ConfirmDialog danger title={`Xóa ${del.name}?`} message="Thiết bị trong phòng sẽ được chuyển về trạng thái chưa gán phòng." confirmLabel="Xóa" onConfirm={() => void doDelete()} onCancel={() => setDel(null)} />}
    </>
  )
}
