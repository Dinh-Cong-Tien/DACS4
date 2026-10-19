import { useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { EmptyState } from '../../../components/common/EmptyState'
import { SearchBox, Select } from '../../../components/common/Field'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { Segmented } from '../../../components/common/Tabs'
import { ScreenTile } from '../../../components/screen/ScreenTile'
import { useApi } from '../../../hooks/useApi'
import { useAuth } from '../../../hooks/useAuth'
import { useDevices } from '../../../hooks/useDevices'
import { roomApi } from '../../../services/api/roomApi'
import { cx } from '../../../utils/cx'

type Cols = '2' | '3' | '4' | '6'
const COLS: Record<Cols, string> = { '2': 'sm:grid-cols-2', '3': 'sm:grid-cols-2 xl:grid-cols-3', '4': 'sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4', '6': 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6' }

/** Grid View: nhiều máy cùng lúc, ảnh nhỏ & FPS thấp để tiết kiệm băng thông. Bấm vào ô để mở Focus View. */
export function ScreenGridPage() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'ADMIN'
  const rooms = useApi(() => (isAdmin ? roomApi.list() : roomApi.listForMe()), [isAdmin])
  const [roomId, setRoomId] = useState('')
  const [q, setQ] = useState('')
  const [onlyOnline, setOnlyOnline] = useState<'online' | 'all'>('online')
  const [cols, setCols] = useState<Cols>('4')
  const { devices, loading, reload } = useDevices({ roomId: roomId ? Number(roomId) : undefined }, 15_000)
  const s = q.trim().toLowerCase()
  const list = devices.filter((d) => d.enabled && (onlyOnline === 'all' || d.status === 'ONLINE') && (!s || [d.deviceCode, d.hostname, d.ipAddress].some((v) => v?.toLowerCase().includes(s))))
  const online = devices.filter((d) => d.enabled && d.status === 'ONLINE').length
  const live = list.filter((d) => d.status === 'ONLINE' && d.canViewScreen !== false).length

  return (
    <>
      <PageHeader
        eyebrow="Giám sát"
        title="Lưới giám sát màn hình"
        subtitle="Quan sát nhiều máy trạm cùng lúc theo thời gian thực. Ảnh thu nhỏ và FPS thấp để tiết kiệm băng thông LAN; bấm vào một ô để xem chi tiết."
        meta={<><Badge tone="ok" dot pulse={online > 0}><span className="num">{online}</span>&nbsp;máy online</Badge><Badge tone="muted"><span className="num">{live}</span>&nbsp;đang hiển thị</Badge></>}
        actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>}
      />
      <div className="card mb-4 flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-[200px] flex-1"><SearchBox value={q} onChange={setQ} placeholder="Tìm mã máy, hostname, IP..." /></div>
        <Select className="w-48" value={roomId} onChange={(e) => setRoomId(e.target.value)} aria-label="Lọc phòng">
          <option value="">Tất cả phòng máy</option>
          {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>
        <Segmented<'online' | 'all'> value={onlyOnline} onChange={setOnlyOnline} items={[{ key: 'online', label: 'Chỉ máy online', icon: 'wifi', tone: 'ok' }, { key: 'all', label: 'Tất cả', icon: 'layers' }]} />
        <span className="hidden items-center gap-1 text-xs text-muted lg:flex"><Icon name="grid" size={13} /> Cột</span>
        <Segmented<Cols> value={cols} onChange={setCols} size="sm" className="hidden lg:inline-flex" items={(['2', '3', '4', '6'] as Cols[]).map((c) => ({ key: c, label: c }))} />
      </div>
      {loading && devices.length === 0 ? <PageLoader label="Đang tải danh sách máy trạm..." /> : list.length === 0 ? (
        <Card>
          <EmptyState icon="grid" title="Không có máy để hiển thị" hint={onlyOnline === 'online' ? 'Hãy khởi động Agent trên máy trạm hoặc chuyển sang “Tất cả”.' : 'Thử đổi phòng hoặc từ khóa tìm kiếm.'} action={onlyOnline === 'online' ? <Button size="sm" onClick={() => setOnlyOnline('all')}>Hiện tất cả máy</Button> : undefined} />
        </Card>
      ) : (
        <div className={cx('grid gap-4', COLS[cols])}>
          {list.map((d) => (
            <ScreenTile
              key={d.id}
              device={d}
              to={isAdmin ? `/admin/devices/${d.id}/view` : user?.role === 'TEACHER' ? `/teacher/devices/${d.id}/view` : `/devices/${d.id}/view`}
            />
          ))}
        </div>
      )}
    </>
  )
}
