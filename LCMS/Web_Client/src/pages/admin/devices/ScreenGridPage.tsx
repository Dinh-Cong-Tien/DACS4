import { useState } from 'react'
import { Card } from '../../../components/common/Card'
import { EmptyState } from '../../../components/common/EmptyState'
import { Select } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { ScreenTile } from '../../../components/screen/ScreenTile'
import { useApi } from '../../../hooks/useApi'
import { useDevices } from '../../../hooks/useDevices'
import { roomApi } from '../../../services/api/roomApi'

/** Grid View: nhiều máy cùng lúc, ảnh nhỏ & FPS thấp để tiết kiệm băng thông. Bấm vào ô để mở Focus View. */
export function ScreenGridPage() {
  const rooms = useApi(() => roomApi.list(), [])
  const [roomId, setRoomId] = useState('')
  const [onlyOnline, setOnlyOnline] = useState(true)
  const { devices, loading } = useDevices({ roomId: roomId ? Number(roomId) : undefined }, 15_000)
  const list = devices.filter((d) => d.enabled && (!onlyOnline || d.status === 'ONLINE'))
  return (
    <>
      <PageHeader title="Xem lưới màn hình" subtitle="Giám sát nhiều máy cùng lúc (độ phân giải thấp)"
        actions={<>
          <Select className="w-44" value={roomId} onChange={(e) => setRoomId(e.target.value)} aria-label="Lọc phòng">
            <option value="">Mọi phòng</option>
            {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
          <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={onlyOnline} onChange={(e) => setOnlyOnline(e.target.checked)} /> Chỉ máy online</label>
        </>} />
      {loading && devices.length === 0 ? <PageLoader /> : list.length === 0 ? (
        <Card><EmptyState icon="grid" title="Không có máy để hiển thị" hint="Hãy khởi động Agent hoặc bỏ lọc 'Chỉ máy online'." /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {list.map((d) => <ScreenTile key={d.id} device={d} to={`/admin/devices/${d.id}/view`} />)}
        </div>
      )}
    </>
  )
}
