import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge } from '../../components/common/Badge'
import { Button } from '../../components/common/Button'
import { Callout } from '../../components/common/Callout'
import { Card } from '../../components/common/Card'
import { ConfirmDialog } from '../../components/common/ConfirmDialog'
import { TBody, TableWrap, THead } from '../../components/common/DataTable'
import { EmptyState } from '../../components/common/EmptyState'
import { Field, SearchBox, Select, TextArea } from '../../components/common/Field'
import { Icon, type IconName } from '../../components/common/Icon'
import { LiveDot } from '../../components/common/LiveDot'
import { Modal } from '../../components/common/Modal'
import { PageHeader } from '../../components/common/PageHeader'
import { ProgressBar } from '../../components/common/ProgressBar'
import { PageLoader, SkeletonRows } from '../../components/common/Spinner'
import { StatCard } from '../../components/common/StatCard'
import { Segmented } from '../../components/common/Tabs'
import { useAuth } from '../../hooks/useAuth'
import { useToast } from '../../hooks/useToast'
import { http } from '../../services/api/http'
import { lanApi, type ScannedHost } from '../../services/api/lanApi'
import { cx } from '../../utils/cx'
import { errorMessage } from '../../utils/errors'
import { formatBytes, formatPct } from '../../utils/format'

interface RoomItem {
  id: number
  name: string
  description?: string
}

interface DeviceItem {
  id: number
  deviceCode: string
  hostname: string
  ipAddress: string
  macAddress?: string
  roomName: string
  status: string
  locked: boolean
  isOnline: boolean
  metric?: {
    cpuUsage: number
    memoryUsage: number
  }
}

interface ProcessItem {
  pid: number
  processName: string
  cpuUsage?: number
  memoryUsage?: number
}

type SessionMode = 'STANDARD' | 'LECTURE' | 'EXAM'
type Filter = 'ALL' | 'ONLINE' | 'OFFLINE' | 'LOCKED'

const MODES: { key: SessionMode; label: string; icon: IconName; tone: 'accent' | 'info' | 'crit'; text: string }[] = [
  { key: 'STANDARD', label: 'Tiêu chuẩn', icon: 'monitor', tone: 'accent', text: 'Sinh viên thao tác tự do, hệ thống giám sát ở mức thông thường.' },
  { key: 'LECTURE', label: 'Thuyết trình', icon: 'graduation', tone: 'info', text: 'Chế độ hướng dẫn: ưu tiên phát màn hình giảng viên tới các máy trạm.' },
  { key: 'EXAM', label: 'Phòng thi', icon: 'clipboard', tone: 'crit', text: 'Chế độ khảo thí: tăng cường giám sát màn hình và tiến trình ngầm.' },
]

const QUICK_MESSAGES = [
  'Tập trung nhìn lên bảng hướng dẫn!',
  'Đã hết giờ làm việc, vui lòng lưu toàn bộ dữ liệu!',
  'Nghiêm cấm mở ứng dụng ngoài danh mục cho phép!',
  'Chú ý theo dõi hướng dẫn từ giảng viên.',
]

type Confirm = { title: string; message: string; label: string; danger?: boolean; warn?: boolean; icon?: IconName; run: () => Promise<void> }

export function TeacherPortalPage() {
  const { user } = useAuth()
  const nav = useNavigate()
  const toast = useToast()
  const [rooms, setRooms] = useState<RoomItem[]>([])
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null)
  const [devices, setDevices] = useState<DeviceItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [sessionMode, setSessionMode] = useState<SessionMode>('STANDARD')
  const [searchQuery, setSearchQuery] = useState('')
  const [filterStatus, setFilterStatus] = useState<Filter>('ALL')

  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [processDevice, setProcessDevice] = useState<DeviceItem | null>(null)
  const [processes, setProcesses] = useState<ProcessItem[] | null>(null)
  const [messageTarget, setMessageTarget] = useState<{ id?: number; name: string } | null>(null)
  const [msgContent, setMsgContent] = useState('')
  const [sending, setSending] = useState(false)

  // LAN Scanner & Wake-on-LAN
  const [lanModalOpen, setLanModalOpen] = useState(false)
  const [lanScanning, setLanScanning] = useState(false)
  const [lanHosts, setLanHosts] = useState<ScannedHost[]>([])
  const [rogueCount, setRogueCount] = useState<number>(0)
  const [wakingDeviceId, setWakingDeviceId] = useState<number | null>(null)
  const [wakingRoom, setWakingRoom] = useState(false)

  // 1. Danh sách phòng máy được phân quyền quản lý
  const loadRooms = useCallback(async () => {
    try {
      const res = await http.get<RoomItem[]>('/rooms')
      const list = Array.isArray(res) ? res : (res as { data?: RoomItem[] })?.data || []
      setRooms(list)
      if (list.length > 0) setSelectedRoomId((cur) => cur ?? list[0].id)
      else setLoading(false)
    } catch (e) {
      toast.error(errorMessage(e), 'Không tải được danh sách phòng')
      setLoading(false)
    }
  }, [toast])

  // 2. Danh sách máy trạm theo phòng đang chọn
  const loadDevices = useCallback(async (silent = true) => {
    if (!selectedRoomId) {
      setDevices([])
      setLoading(false)
      return
    }
    if (!silent) setRefreshing(true)
    try {
      const res = await http.get<DeviceItem[]>(`/devices?roomId=${selectedRoomId}`)
      const list = Array.isArray(res) ? res : (res as { data?: DeviceItem[] })?.data || []
      setDevices(list)
    } catch (e) {
      if (!silent) toast.error(errorMessage(e))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [selectedRoomId, toast])

  useEffect(() => {
    void loadRooms()
  }, [loadRooms])

  useEffect(() => {
    if (!selectedRoomId) return
    void loadDevices()
    const timer = setInterval(() => void loadDevices(), 2500)
    return () => clearInterval(timer)
  }, [selectedRoomId, loadDevices])

  const currentRoom = rooms.find((r) => r.id === selectedRoomId)

  /** Thực hiện một lệnh với thông báo thành công / thất bại thống nhất. */
  const exec = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn()
      toast.success(ok)
      void loadDevices()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const ask = (c: Confirm) => setConfirm(c)
  const runConfirm = async () => {
    if (!confirm) return
    setConfirmBusy(true)
    try {
      await confirm.run()
    } finally {
      setConfirmBusy(false)
      setConfirm(null)
    }
  }

  // ---- Lệnh từng máy ----
  const lockDevice = (d: DeviceItem) => exec(() => http.post(`/devices/${d.id}/lock`, { message: 'Máy trạm đang được giảng viên khóa' }), `Đã khóa máy ${d.deviceCode}`)
  const unlockDevice = (d: DeviceItem) => exec(() => http.post(`/devices/${d.id}/unlock`, {}), `Đã mở khóa máy ${d.deviceCode}`)
  const rebootDevice = (d: DeviceItem) => ask({ title: `Khởi động lại ${d.deviceCode}?`, message: 'Mọi công việc chưa lưu trên máy trạm này sẽ bị mất.', label: 'Khởi động lại', warn: true, icon: 'rotate', run: () => exec(() => http.post(`/devices/${d.id}/reboot`, {}), `Đã gửi lệnh khởi động lại ${d.deviceCode}`) })
  const shutdownDevice = (d: DeviceItem) => ask({ title: `Tắt máy ${d.deviceCode}?`, message: 'Máy trạm sẽ tắt nguồn ngay lập tức. Hãy chắc chắn sinh viên đã lưu bài.', label: 'Tắt máy', danger: true, icon: 'power', run: () => exec(() => http.post(`/devices/${d.id}/shutdown`, {}), `Đã gửi lệnh tắt máy ${d.deviceCode}`) })

  // ---- Lệnh toàn phòng ----
  const roomName = currentRoom?.name ?? 'phòng máy'
  const lockRoom = () => ask({ title: `Khóa toàn bộ ${roomName}?`, message: 'Tất cả máy trạm trong phòng sẽ bị khóa màn hình cho tới khi bạn mở khóa.', label: 'Khóa cả phòng', warn: true, icon: 'lock', run: () => exec(() => http.post(`/rooms/${selectedRoomId}/lock`, { message: 'Giảng viên yêu cầu tạm dừng thao tác trên máy' }), `Đã gửi lệnh khóa toàn bộ ${roomName}`) })
  const unlockRoom = () => ask({ title: `Mở khóa toàn bộ ${roomName}?`, message: 'Các máy trạm sẽ trở lại trạng thái sử dụng bình thường.', label: 'Mở khóa cả phòng', icon: 'unlock', run: () => exec(() => http.post(`/rooms/${selectedRoomId}/unlock`, {}), `Đã mở khóa toàn bộ ${roomName}`) })
  const rebootRoom = () => ask({ title: `Khởi động lại toàn bộ ${roomName}?`, message: 'Tất cả máy trạm sẽ khởi động lại. Công việc chưa lưu sẽ bị mất.', label: 'Khởi động lại tất cả', warn: true, icon: 'rotate', run: () => exec(() => http.post(`/rooms/${selectedRoomId}/reboot`, {}), 'Đã phát lệnh khởi động lại toàn bộ phòng') })
  const shutdownRoom = () => ask({ title: `Tắt nguồn toàn bộ ${roomName}?`, message: 'Tất cả máy trạm trong phòng sẽ tắt nguồn ngay lập tức.', label: 'Tắt tất cả', danger: true, icon: 'power', run: () => exec(() => http.post(`/rooms/${selectedRoomId}/shutdown`, {}), 'Đã phát lệnh tắt nguồn toàn bộ phòng') })

  // ---- Lệnh Wake-on-LAN & Mạng LAN ----
  const wakeSingleDevice = async (d: DeviceItem) => {
    setWakingDeviceId(d.id)
    try {
      const res = await lanApi.wakeDevice(d.id)
      toast.success(res.message || `Đã phát gói tin Wake-on-LAN bật nguồn ${d.deviceCode}`)
      void loadDevices()
    } catch (e) {
      toast.error(errorMessage(e), `Không thể bật nguồn máy ${d.deviceCode}`)
    } finally {
      setWakingDeviceId(null)
    }
  }

  const wakeWholeRoom = async () => {
    if (!selectedRoomId) return
    setWakingRoom(true)
    try {
      const res = await lanApi.wakeRoom(selectedRoomId)
      toast.success(res.message || `Đã gửi tín hiệu bật nguồn cho ${res.count ?? 0} máy`)
      void loadDevices()
    } catch (e) {
      toast.error(errorMessage(e), 'Không thể bật nguồn phòng máy')
    } finally {
      setWakingRoom(false)
    }
  }

  const runLanScan = async () => {
    setLanScanning(true)
    try {
      const res = await lanApi.scanLan()
      setLanHosts(res.hosts || [])
      setRogueCount(res.rogueCount || 0)
      if (res.rogueCount > 0) {
        toast.warn(`Phát hiện ${res.rogueCount} thiết bị lạ trong dải mạng LAN phòng máy!`)
      } else {
        toast.success(`Đã quét xong: toàn bộ ${res.total} thiết bị đều an toàn.`)
      }
    } catch (e) {
      toast.error(errorMessage(e), 'Lỗi quét mạng LAN')
    } finally {
      setLanScanning(false)
    }
  }

  const openLanModal = () => {
    setLanModalOpen(true)
    void runLanScan()
  }

  const [claimingIp, setClaimingIp] = useState<string | null>(null)
  const claimHost = async (h: ScannedHost) => {
    if (!selectedRoomId) return toast.warn('Vui lòng chọn phòng trước khi gán')
    setClaimingIp(h.ip)
    try {
      const res = await lanApi.claimDevice({ ip: h.ip, mac: h.mac, roomId: selectedRoomId })
      toast.success(res.message || `Đã gán thiết bị ${res.deviceCode} vào phòng`)
      void runLanScan()
      void loadDevices()
    } catch (e) {
      toast.error(errorMessage(e), 'Không thể gán thiết bị')
    } finally {
      setClaimingIp(null)
    }
  }

  const openMessage = (target: { id?: number; name: string }, preset: string) => {
    setMessageTarget(target)
    setMsgContent(preset)
  }

  const sendMessage = async () => {
    if (!msgContent.trim()) return toast.warn('Vui lòng nhập nội dung thông báo')
    setSending(true)
    try {
      if (messageTarget?.id) {
        await http.post(`/devices/${messageTarget.id}/message`, { message: msgContent })
        toast.success(`Đã gửi thông báo tới máy ${messageTarget.name}`)
      } else if (selectedRoomId) {
        await http.post(`/rooms/${selectedRoomId}/message`, { message: msgContent })
        toast.success('Đã gửi thông báo tới toàn bộ máy trạm trong phòng')
      }
      setMessageTarget(null)
      setMsgContent('')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSending(false)
    }
  }

  const viewProcesses = async (d: DeviceItem) => {
    setProcessDevice(d)
    setProcesses(null)
    try {
      const res = await http.get<{ items?: ProcessItem[]; data?: { items?: ProcessItem[] } } | ProcessItem[]>(`/devices/${d.id}/processes`)
      const list = Array.isArray(res) ? res : res?.items || res?.data?.items || []
      setProcesses(list)
    } catch (e) {
      toast.error(errorMessage(e))
      setProcesses([])
    }
  }

  const changeMode = (mode: SessionMode) => {
    setSessionMode(mode)
    const m = MODES.find((x) => x.key === mode)!
    toast.info(m.text, `Đã chuyển sang chế độ ${m.label.toLowerCase()}`)
  }

  // ---- Lọc & thống kê ----
  const isOnline = (d: DeviceItem) => d.status === 'ONLINE' || d.isOnline
  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return devices.filter((d) => {
      const matches = !q || d.deviceCode.toLowerCase().includes(q) || (d.hostname && d.hostname.toLowerCase().includes(q)) || (d.ipAddress && d.ipAddress.includes(q))
      if (!matches) return false
      if (filterStatus === 'ONLINE') return isOnline(d)
      if (filterStatus === 'OFFLINE') return !isOnline(d)
      if (filterStatus === 'LOCKED') return d.locked
      return true
    })
  }, [devices, searchQuery, filterStatus])

  const onlineCount = devices.filter(isOnline).length
  const lockedCount = devices.filter((d) => d.locked).length
  const onlinePct = devices.length > 0 ? Math.round((onlineCount / devices.length) * 100) : 0
  const avgCpu = (() => {
    const xs = devices.filter((d) => isOnline(d) && d.metric).map((d) => d.metric!.cpuUsage)
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
  })()
  const mode = MODES.find((m) => m.key === sessionMode)!

  if (loading && rooms.length === 0) return <PageLoader label="Đang kết nối hệ thống phòng máy..." />

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Giảng viên phụ trách"
        title="Bảng điều khiển phòng máy"
        subtitle={<>Phụ trách: <span className="font-semibold text-ink">{user?.fullName || user?.username}</span>{currentRoom?.description ? <> · {currentRoom.description}</> : null}</>}
        actions={
          <>
            {rooms.length > 0 ? (
              <Select className="w-56" value={selectedRoomId ?? ''} onChange={(e) => setSelectedRoomId(Number(e.target.value))} aria-label="Chọn phòng máy">
                {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            ) : (
              <Badge tone="crit">Chưa được phân quyền phòng nào</Badge>
            )}
            <Button icon="refresh" loading={refreshing} onClick={() => void loadDevices(false)} aria-label="Làm mới" title="Làm mới" />
            <Button variant="primary" icon="grid" onClick={() => nav('/teacher/grid')}>Lưới màn hình</Button>
          </>
        }
      />

      {/* Thanh điều hành phòng */}
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon name="rooms" size={22} /></span>
            <div className="min-w-0">
              <div className="truncate text-base font-bold">{currentRoom?.name ?? 'Chưa chọn phòng'}</div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                <span className="num">{devices.length} máy trạm</span>
                <span className="flex items-center gap-1.5"><LiveDot tone="ok" size={6} pulse={onlineCount > 0} /> {onlineCount} online</span>
                {lockedCount > 0 && <span className="flex items-center gap-1 text-warn"><Icon name="lock" size={12} /> {lockedCount} đã khóa</span>}
              </div>
            </div>
          </div>
          <div className="flex min-w-0 max-w-full flex-col items-start gap-1.5 sm:items-end">
            <span className="eyebrow">Chế độ buổi học</span>
            <Segmented
              value={sessionMode}
              onChange={changeMode}
              items={MODES.map((m) => ({ key: m.key, label: m.label, icon: m.icon, tone: m.tone }))}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface2/40 px-5 py-3">
          <div className="flex items-center gap-2 text-xs text-muted">
            <Icon name={mode.icon} size={14} className={mode.tone === 'crit' ? 'text-crit' : mode.tone === 'info' ? 'text-info' : 'text-accent'} />
            {mode.text}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="accent" icon="power" loading={wakingRoom} disabled={!selectedRoomId} onClick={() => ask({ title: `Bật nguồn toàn bộ ${roomName}?`, message: 'Hệ thống sẽ phát gói tin Wake-on-LAN (Magic Packet) qua mạng LAN để tự động bật nguồn các máy tính đang tắt trong phòng.', label: 'Bật nguồn tất cả', icon: 'power', run: wakeWholeRoom })} title="Bật nguồn tất cả máy tắt trong phòng (Wake-on-LAN)">Bật nguồn cả phòng</Button>
            <Button size="sm" variant="warn" icon="lock" disabled={!selectedRoomId} onClick={lockRoom}>Khóa cả phòng</Button>
            <Button size="sm" variant="success" icon="unlock" disabled={!selectedRoomId} onClick={unlockRoom}>Mở khóa cả phòng</Button>
            <Button size="sm" variant="soft" icon="send" disabled={!selectedRoomId} onClick={() => openMessage({ name: currentRoom?.name || 'Toàn bộ phòng máy' }, QUICK_MESSAGES[3])}>Gửi thông báo</Button>
            <Button size="sm" variant="soft" icon="shield" onClick={openLanModal} title="Quét thiết bị trong dải mạng LAN và phát hiện thiết bị lạ">Quét mạng LAN</Button>
            <Button size="sm" icon="rotate" disabled={!selectedRoomId} onClick={rebootRoom} title="Khởi động lại toàn bộ máy trong phòng">Khởi động lại</Button>
            <Button size="sm" variant="ghost" icon="power" disabled={!selectedRoomId} onClick={shutdownRoom} className="text-crit hover:bg-crit/10 hover:text-crit" title="Tắt máy hàng loạt">Tắt cả phòng</Button>
          </div>
        </div>
      </Card>

      {rogueCount > 0 && (
        <Callout tone="crit" icon="alert" title={`Cảnh báo an ninh mạng: Phát hiện ${rogueCount} thiết bị lạ kết nối vào LAN!`}>
          Có thiết bị không thuộc danh mục phòng máy đang kết nối cùng dải mạng nội bộ.
          <button type="button" className="ml-2 font-semibold text-crit underline cursor-pointer" onClick={() => setLanModalOpen(true)}>Xem chi tiết thiết bị</button>
        </Callout>
      )}

      {sessionMode === 'EXAM' && (
        <Callout tone="crit" icon="clipboard" title="Chế độ phòng thi đang bật">
          Hãy khóa các máy chưa sử dụng và theo dõi lưới màn hình để phát hiện ứng dụng ngoài danh mục. Mọi thao tác đều được ghi vào nhật ký.
        </Callout>
      )}

      {/* Thống kê */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Quy mô phòng" value={devices.length} icon="monitor" tone="accent" hint="máy trạm được cấu hình" />
        <StatCard label="Đang trực tuyến" value={onlineCount} icon="wifi" tone="ok" hint={`${onlinePct}% kết nối`} onClick={() => setFilterStatus('ONLINE')} />
        <StatCard label="Đang bị khóa" value={lockedCount} icon="lock" tone={lockedCount ? 'warn' : 'muted'} hint="vô hiệu hóa thao tác" onClick={() => setFilterStatus('LOCKED')} />
        <StatCard label="CPU trung bình" value={avgCpu == null ? '—' : formatPct(avgCpu)} icon="cpu" tone={avgCpu != null && avgCpu >= 80 ? 'crit' : avgCpu != null && avgCpu >= 60 ? 'warn' : 'info'} hint="các máy đang online" />
      </div>

      {/* Danh sách máy trạm */}
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5">
          <Segmented<Filter>
            size="sm"
            value={filterStatus}
            onChange={setFilterStatus}
            items={[
              { key: 'ALL', label: 'Tất cả', count: devices.length },
              { key: 'ONLINE', label: 'Trực tuyến', count: onlineCount, tone: 'ok' },
              { key: 'OFFLINE', label: 'Ngoại tuyến', count: devices.length - onlineCount, tone: 'muted' },
              { key: 'LOCKED', label: 'Đã khóa', count: lockedCount, tone: 'warn' },
            ]}
          />
          <SearchBox className="w-full sm:w-72" value={searchQuery} onChange={setSearchQuery} placeholder="Tìm mã máy, tên máy, IP..." />
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : filteredDevices.length === 0 ? (
          <EmptyState icon="monitor" title={devices.length === 0 ? 'Phòng chưa có máy trạm nào' : 'Không có máy trạm khớp bộ lọc'} hint={devices.length === 0 ? 'Liên hệ quản trị viên để gán thiết bị vào phòng này.' : 'Thử đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm.'} />
        ) : (
          <TableWrap minWidth={960}>
            <THead cols={['Máy trạm', 'Địa chỉ IP', 'Kết nối', 'Trạng thái', { label: 'CPU', className: 'w-36' }, { label: 'RAM', className: 'w-36' }, { label: 'Thao tác', align: 'right' }]} />
            <TBody>
              {filteredDevices.map((d) => {
                const on = isOnline(d)
                return (
                  <tr key={d.id} className={cx(d.locked && 'bg-warn/[0.04]')}>
                    <td className="td">
                      <div className="flex items-center gap-3">
                        <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', on ? 'bg-accent/10 text-accent' : 'bg-surface3 text-muted')}><Icon name="monitor" size={17} /></span>
                        <div className="min-w-0">
                          <div className="num font-semibold">{d.deviceCode}</div>
                          <div className="truncate text-xs text-muted">{d.hostname || '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="td num text-xs text-muted">{d.ipAddress || '—'}</td>
                    <td className="td">
                      <Badge tone={on ? 'ok' : 'muted'} dot pulse={on}>{on ? 'Online' : 'Offline'}</Badge>
                    </td>
                    <td className="td">
                      {d.locked ? <Badge tone="warn"><Icon name="lock" size={11} /> Đã khóa</Badge> : <Badge tone="info">Sẵn sàng</Badge>}
                    </td>
                    <td className="td">{on && d.metric ? <ProgressBar value={d.metric.cpuUsage} label="" thin /> : <span className="text-muted">—</span>}</td>
                    <td className="td">{on && d.metric ? <ProgressBar value={d.metric.memoryUsage} label="" thin tone="info" /> : <span className="text-muted">—</span>}</td>
                    <td className="td">
                      <div className="flex items-center justify-end gap-1">
                        {!on ? (
                          <Button size="sm" variant="soft" icon="power" loading={wakingDeviceId === d.id} title="Bật máy từ xa qua mạng LAN (Wake-on-LAN)" aria-label={`Bật máy ${d.deviceCode}`} onClick={() => void wakeSingleDevice(d)}>Bật máy</Button>
                        ) : d.locked ? (
                          <Button size="sm" variant="success" icon="unlock" onClick={() => void unlockDevice(d)}>Mở khóa</Button>
                        ) : (
                          <Button size="sm" variant="warn" icon="lock" onClick={() => void lockDevice(d)}>Khóa</Button>
                        )}
                        <Button size="sm" variant="ghost" icon="eye" disabled={!on} title={on ? 'Xem màn hình' : 'Máy đang ngoại tuyến'} aria-label={`Xem màn hình ${d.deviceCode}`} onClick={() => nav(`/teacher/devices/${d.id}/view`)} />
                        <Button size="sm" variant="ghost" icon="list" disabled={!on} title={on ? 'Tiến trình' : 'Máy đang ngoại tuyến'} aria-label={`Tiến trình ${d.deviceCode}`} onClick={() => void viewProcesses(d)} />
                        <Button size="sm" variant="ghost" icon="message" disabled={!on} title={on ? 'Gửi thông báo' : 'Máy đang ngoại tuyến'} aria-label={`Gửi thông báo tới ${d.deviceCode}`} onClick={() => openMessage({ id: d.id, name: d.deviceCode }, QUICK_MESSAGES[0])} />
                        <Button size="sm" variant="ghost" icon="rotate" disabled={!on} title={on ? 'Khởi động lại' : 'Máy đang ngoại tuyến'} aria-label={`Khởi động lại ${d.deviceCode}`} onClick={() => rebootDevice(d)} />
                        <Button size="sm" variant="ghost" icon="power" disabled={!on} title={on ? 'Tắt máy' : 'Máy đang ngoại tuyến'} aria-label={`Tắt máy ${d.deviceCode}`} className="hover:text-crit" onClick={() => shutdownDevice(d)} />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </TBody>
          </TableWrap>
        )}
      </Card>

      {/* Hộp thoại gửi thông báo */}
      {messageTarget && (
        <Modal
          icon="message"
          title={`Gửi thông báo: ${messageTarget.name}`}
          description="Nội dung sẽ hiển thị ngay trên màn hình máy trạm."
          onClose={() => setMessageTarget(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setMessageTarget(null)}>Hủy</Button>
              <Button variant="primary" icon="send" loading={sending} disabled={!msgContent.trim()} onClick={() => void sendMessage()}>Gửi ngay</Button>
            </>
          }
        >
          <div className="space-y-4">
            <Field label="Nội dung">
              <TextArea rows={3} value={msgContent} onChange={(e) => setMsgContent(e.target.value)} placeholder="Nhập nội dung nhắc nhở..." maxLength={300} autoFocus />
            </Field>
            <div>
              <div className="eyebrow mb-2">Mẫu nhanh</div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_MESSAGES.map((m) => (
                  <button key={m} type="button" onClick={() => setMsgContent(m)} className={cx('rounded-lg border px-2.5 py-1.5 text-left text-xs transition', msgContent === m ? 'border-accent/50 bg-accent/10 text-accent' : 'border-line bg-surface2 text-muted hover:border-line-strong hover:text-ink')}>
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Hộp thoại tiến trình */}
      {processDevice && (
        <Modal icon="list" size="lg" title={`Tiến trình đang chạy — ${processDevice.deviceCode}`} description={processDevice.hostname || processDevice.ipAddress} onClose={() => setProcessDevice(null)} bodyClassName="p-0"
          footer={<Button variant="ghost" onClick={() => setProcessDevice(null)}>Đóng</Button>}>
          {processes === null ? (
            <SkeletonRows rows={6} />
          ) : processes.length === 0 ? (
            <EmptyState icon="list" title="Không có dữ liệu tiến trình" hint="Máy trạm đang ngoại tuyến hoặc Agent chưa gửi danh sách tiến trình." compact />
          ) : (
            <TableWrap minWidth={520} sticky>
              <THead cols={[{ label: 'PID', className: 'w-20' }, 'Tên tiến trình', { label: 'CPU', align: 'right' }, { label: 'Bộ nhớ', align: 'right' }]} />
              <TBody>
                {processes.map((p, idx) => (
                  <tr key={`${p.pid}-${idx}`}>
                    <td className="td num text-xs text-muted">{p.pid}</td>
                    <td className="td font-medium">{p.processName}</td>
                    <td className={cx('td num text-right', (p.cpuUsage ?? 0) >= 50 && 'text-warn')}>{p.cpuUsage ?? 0}%</td>
                    <td className="td num text-right text-muted">{formatBytes(p.memoryUsage ?? 0)}</td>
                  </tr>
                ))}
              </TBody>
            </TableWrap>
          )}
        </Modal>
      )}

      {/* Hộp thoại Quét mạng LAN & An ninh */}
      {lanModalOpen && (
        <Modal
          icon="shield"
          size="lg"
          title="Quét mạng LAN & Giám sát an ninh phòng máy"
          description="Rà soát toàn bộ các địa chỉ IP/MAC đang kết nối vật lý vào dải mạng nội bộ phòng máy."
          onClose={() => setLanModalOpen(false)}
          bodyClassName="p-0"
          footer={
            <div className="flex w-full items-center justify-between">
              <Button variant="soft" icon="refresh" loading={lanScanning} onClick={() => void runLanScan()}>Quét lại mạng</Button>
              <Button variant="ghost" onClick={() => setLanModalOpen(false)}>Đóng</Button>
            </div>
          }
        >
          {lanScanning && lanHosts.length === 0 ? (
            <SkeletonRows rows={6} />
          ) : lanHosts.length === 0 ? (
            <EmptyState icon="network" title="Chưa có thiết bị nào" hint="Nhấn 'Quét lại mạng' để quét dải IP nội bộ và bảng ARP hệ thống." compact />
          ) : (
            <div className="space-y-3 p-4">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Tổng số IP phát hiện: <strong className="text-ink">{lanHosts.length}</strong></span>
                {rogueCount > 0 ? (
                  <Badge tone="crit"><Icon name="alert" size={12} /> {rogueCount} thiết bị lạ (chưa cấp phép)</Badge>
                ) : (
                  <Badge tone="ok"><Icon name="checkCircle" size={12} /> Toàn bộ thiết bị đều an toàn</Badge>
                )}
              </div>
              <TableWrap minWidth={640} sticky>
                <THead cols={['Địa chỉ IP', 'Địa chỉ MAC', 'Phân loại an ninh', 'Mã máy / Thiết bị', 'Hostname', { label: 'Thao tác', align: 'right' }]} />
                <TBody>
                  {lanHosts.map((h, idx) => {
                    const isRogue = h.type === 'ROGUE'
                    return (
                      <tr key={`${h.ip}-${idx}`} className={cx(isRogue && 'bg-crit/[0.06]')}>
                        <td className="td num font-semibold">{h.ip}</td>
                        <td className="td num text-xs text-muted">{h.mac || '—'}</td>
                        <td className="td">
                          {isRogue ? (
                            <Badge tone="crit" dot pulse><Icon name="alert" size={11} /> Thiết bị lạ</Badge>
                          ) : h.type === 'MANAGED_ONLINE' ? (
                            <Badge tone="ok" dot>Máy trạm (Online)</Badge>
                          ) : (
                            <Badge tone="muted">Máy trạm (Offline)</Badge>
                          )}
                        </td>
                        <td className="td font-medium">{h.deviceCode}</td>
                        <td className="td text-xs text-muted">{h.hostname || '—'}</td>
                        <td className="td text-right">
                          {isRogue ? (
                            <Button size="sm" variant="accent" icon="plus" loading={claimingIp === h.ip} onClick={() => void claimHost(h)} title="Gán thiết bị lạ này vào phòng máy hiện tại">Gán vào phòng</Button>
                          ) : (
                            <span className="text-xs text-muted">Đã quản lý</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </TBody>
              </TableWrap>
            </div>
          )}
        </Modal>
      )}

      {confirm && (
        <ConfirmDialog title={confirm.title} message={confirm.message} confirmLabel={confirm.label} danger={confirm.danger} warn={confirm.warn} icon={confirm.icon} loading={confirmBusy} onConfirm={() => void runConfirm()} onCancel={() => setConfirm(null)} />
      )}
    </div>
  )
}
