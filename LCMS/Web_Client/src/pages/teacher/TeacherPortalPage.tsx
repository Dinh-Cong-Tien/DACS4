import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge } from '../../components/common/Badge'
import { Button } from '../../components/common/Button'
import { Card } from '../../components/common/Card'
import { PageHeader } from '../../components/common/PageHeader'
import { PageLoader } from '../../components/common/Spinner'
import { useAuth } from '../../hooks/useAuth'
import { http } from '../../services/api/http'
import { formatPct } from '../../utils/format'

interface DeviceItem {
  id: number
  deviceCode: string
  hostname: string
  ipAddress: string
  roomName: string
  status: string
  locked: boolean
  isOnline: boolean
  metric?: {
    cpuUsage: number
    memoryUsage: number
  }
}

export function TeacherPortalPage() {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  const [devices, setDevices] = useState<DeviceItem[]>([])
  const [loading, setLoading] = useState(true)
  const [actionMsg, setActionMsg] = useState<string | null>(null)

  // Modals state
  const [screenDeviceId, setScreenDeviceId] = useState<number | null>(null)
  const [processDeviceId, setProcessDeviceId] = useState<number | null>(null)
  const [processes, setProcesses] = useState<any[]>([])
  const [messageTarget, setMessageTarget] = useState<{ id?: number; name: string } | null>(null)
  const [msgContent, setMsgContent] = useState('')

  const loadDevices = async () => {
    try {
      const res = await http.get<DeviceItem[]>('/devices')
      const list = Array.isArray(res) ? res : (res as any)?.data || []
      setDevices(list)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadDevices()
    const timer = setInterval(loadDevices, 2500)
    return () => clearInterval(timer)
  }, [])

  const handleLockDevice = async (id: number, code: string) => {
    try {
      await http.post(`/devices/${id}/lock`, { message: 'Giáo viên yêu cầu tập trung nghe giảng' })
      setActionMsg(`Đã khóa máy ${code} thành công!`)
      loadDevices()
    } catch (err: any) {
      alert('Lỗi khóa máy: ' + (err.message || 'Thất bại'))
    }
  }

  const handleUnlockDevice = async (id: number, code: string) => {
    try {
      await http.post(`/devices/${id}/unlock`, {})
      setActionMsg(`Đã mở khóa máy ${code} thành công!`)
      loadDevices()
    } catch (err: any) {
      alert('Lỗi mở khóa: ' + (err.message || 'Thất bại'))
    }
  }

  const handleLockRoom = async () => {
    if (!confirm('Bạn có chắc muốn KHÓA TOÀN BỘ máy trong phòng học?')) return
    try {
      await http.post('/rooms/1/lock', { message: 'Giáo viên yêu cầu cả lớp chú ý nghe giảng' })
      setActionMsg('Đã gửi lệnh khóa toàn bộ phòng học!')
      loadDevices()
    } catch (err: any) {
      alert('Lỗi: ' + (err.message || 'Thất bại'))
    }
  }

  const handleUnlockRoom = async () => {
    if (!confirm('Bạn có muốn MỞ KHÓA TOÀN BỘ máy trong phòng học?')) return
    try {
      await http.post('/rooms/1/unlock', {})
      setActionMsg('Đã mở khóa toàn bộ phòng học!')
      loadDevices()
    } catch (err: any) {
      alert('Lỗi: ' + (err.message || 'Thất bại'))
    }
  }

  const handleSendMessage = async () => {
    if (!msgContent.trim()) {
      alert('Vui lòng nhập nội dung thông báo!')
      return
    }
    try {
      if (messageTarget?.id) {
        await http.post(`/devices/${messageTarget.id}/message`, { message: msgContent })
        setActionMsg(`Đã gửi thông báo tới máy ${messageTarget.name}!`)
      } else {
        await http.post('/rooms/1/message', { message: msgContent })
        setActionMsg('Đã gửi thông báo tới toàn bộ sinh viên trong phòng!')
      }
      setMessageTarget(null)
      setMsgContent('')
    } catch (err: any) {
      alert('Lỗi: ' + (err.message || 'Thất bại'))
    }
  }

  const handleViewProcesses = async (id: number) => {
    setProcessDeviceId(id)
    try {
      const res = await http.get<any>(`/devices/${id}/processes`)
      const list = res?.items || res?.data?.items || (Array.isArray(res) ? res : [])
      setProcesses(list)
    } catch (e) {
      console.error(e)
    }
  }

  const handleReboot = async (id: number, code: string) => {
    if (!confirm(`Khởi động lại máy ${code}?`)) return
    try {
      await http.post(`/devices/${id}/reboot`, {})
      setActionMsg(`Đã gửi lệnh khởi động lại ${code}!`)
    } catch (err: any) {
      alert('Lỗi: ' + (err.message || 'Thất bại'))
    }
  }

  const handleShutdown = async (id: number, code: string) => {
    if (!confirm(`TẮT MÁY ${code}?`)) return
    try {
      await http.post(`/devices/${id}/shutdown`, {})
      setActionMsg(`Đã gửi lệnh tắt máy ${code}!`)
    } catch (err: any) {
      alert('Lỗi: ' + (err.message || 'Thất bại'))
    }
  }

  if (loading) return <PageLoader label="Đang tải dữ liệu phòng máy..." />

  const devList = devices || []
  const onlineCount = devList.filter((d) => d.status === 'ONLINE' || d.isOnline).length
  const lockedCount = devList.filter((d) => d.locked).length

  return (
    <div className="space-y-6">
        {actionMsg && (
          <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
            <span>{actionMsg}</span>
            <button onClick={() => setActionMsg(null)} className="text-xs hover:underline">
              Đóng
            </button>
          </div>
        )}

        {/* Room Header Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface2 p-5 shadow-sm">
          <div>
            <h1 className="text-lg font-bold text-ink">Bảng Điều Khiển Ca Học: Phòng Lab 01</h1>
            <p className="text-xs text-muted mt-1">
              Bạn có toàn quyền khóa màn hình, giám sát tiến trình và gửi thông báo tới các máy sinh viên trong phòng.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={handleLockRoom}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-red-700 transition"
            >
              Khóa cả phòng
            </button>
            <button
              onClick={handleUnlockRoom}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-emerald-700 transition"
            >
              Mở khóa cả phòng
            </button>
            <button
              onClick={() => {
                setMessageTarget({ name: 'Toàn bộ phòng Lab 01' })
                setMsgContent('Tập trung nhìn lên bảng nghe giảng!')
              }}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-indigo-700 transition"
            >
              Gửi tin cả phòng
            </button>
          </div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <Card>
            <div className="text-xs text-muted">Tổng số máy trong phòng</div>
            <div className="mt-2 text-2xl font-bold text-ink">{devList.length} máy</div>
          </Card>
          <Card>
            <div className="text-xs text-muted">Máy đang Online</div>
            <div className="mt-2 text-2xl font-bold text-emerald-500">{onlineCount} máy</div>
          </Card>
          <Card>
            <div className="text-xs text-muted">Máy đang bị khóa</div>
            <div className="mt-2 text-2xl font-bold text-red-500">{lockedCount} máy</div>
          </Card>
          <Card>
            <div className="text-xs text-muted">Sinh viên đang có mặt</div>
            <div className="mt-2 text-sm font-bold text-accent">Nguyễn Văn An (SV01)</div>
            <div className="text-xs text-muted">Vị trí: Máy PC-01</div>
          </Card>
        </div>

        {/* Devices Table */}
        <Card title="Danh Sách Máy Trạm Sinh Viên Trong Phòng" bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface3/40 text-muted">
                <tr>
                  <th className="px-4 py-3">Mã máy</th>
                  <th className="px-4 py-3">Tên thiết bị</th>
                  <th className="px-4 py-3">Sinh viên sử dụng</th>
                  <th className="px-4 py-3">IP</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Chế độ khóa</th>
                  <th className="px-4 py-3">CPU / RAM</th>
                  <th className="px-4 py-3 text-right">Thao tác điều khiển</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {devList.map((d) => {
                  const isOnline = d.status === 'ONLINE' || d.isOnline
                  return (
                    <tr key={d.id} className="hover:bg-surface2/60 transition">
                      <td className="px-4 py-3.5 font-bold text-accent">{d.deviceCode}</td>
                      <td className="px-4 py-3.5 font-medium">{d.hostname || d.deviceCode}</td>
                      <td className="px-4 py-3.5">
                        <span className="font-semibold text-ink">Nguyễn Văn An</span>{' '}
                        <span className="text-muted">(SV01)</span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-muted">{d.ipAddress || '127.0.0.1'}</td>
                      <td className="px-4 py-3.5">
                        {isOnline ? (
                          <span className="inline-flex items-center gap-1.5 font-bold text-emerald-500">
                            ● ONLINE
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-muted">
                            ○ OFFLINE
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {d.locked ? (
                          <span className="rounded bg-red-500/10 px-2 py-0.5 font-bold text-red-500 border border-red-500/20">
                            ĐÃ KHÓA
                          </span>
                        ) : (
                          <span className="text-muted">Bình thường</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono">
                        {d.metric ? `${formatPct(d.metric.cpuUsage)} / ${formatPct(d.metric.memoryUsage)}` : '-'}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {d.locked ? (
                            <button
                              onClick={() => handleUnlockDevice(d.id, d.deviceCode)}
                              className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              Mở khóa
                            </button>
                          ) : (
                            <button
                              onClick={() => handleLockDevice(d.id, d.deviceCode)}
                              className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                            >
                              Khóa máy
                            </button>
                          )}
                          <button
                            onClick={() => nav(`/devices/${d.id}/view`)}
                            className="rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                          >
                            Xem màn hình
                          </button>
                          <button
                            onClick={() => handleViewProcesses(d.id)}
                            className="rounded bg-slate-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-600"
                          >
                            Tiến trình
                          </button>
                          <button
                            onClick={() => {
                              setMessageTarget({ id: d.id, name: d.deviceCode })
                              setMsgContent('Tập trung làm bài thực hành!')
                            }}
                            className="rounded bg-purple-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-purple-700"
                          >
                            Gửi tin
                          </button>
                          <button
                            onClick={() => handleReboot(d.id, d.deviceCode)}
                            className="rounded bg-amber-600 px-2 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                            title="Khởi động lại"
                          >
                            Reset
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Message Modal */}
      {messageTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-line bg-surface2 p-5 shadow-2xl">
            <h3 className="text-base font-bold text-ink">Gửi thông báo tới: {messageTarget.name}</h3>
            <p className="mt-1 text-xs text-muted">
              Thông báo sẽ lập tức hiển thị trên màn hình máy trạm sinh viên qua kết nối TCP Socket.
            </p>
            <div className="mt-4 space-y-2">
              <label className="text-xs font-semibold text-ink">Nội dung thông báo:</label>
              <textarea
                rows={3}
                value={msgContent}
                onChange={(e) => setMsgContent(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface1 p-2.5 text-xs text-ink focus:border-accent focus:outline-none"
                placeholder="Nhập nội dung nhắc nhở..."
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setMsgContent('Tập trung nhìn lên bảng!')}
                className="rounded bg-surface3 px-2 py-1 text-[11px] text-muted hover:text-ink"
              >
                Nhìn lên bảng
              </button>
              <button
                type="button"
                onClick={() => setMsgContent('Đã hết giờ làm bài, hãy lưu bài lại!')}
                className="rounded bg-surface3 px-2 py-1 text-[11px] text-muted hover:text-ink"
              >
                Hết giờ làm bài
              </button>
              <button
                type="button"
                onClick={() => setMsgContent('Nghiêm cấm lướt web, chơi game trong giờ!')}
                className="rounded bg-surface3 px-2 py-1 text-[11px] text-muted hover:text-ink"
              >
                Cấm chơi game
              </button>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setMessageTarget(null)}>
                Hủy bỏ
              </Button>
              <Button variant="primary" size="sm" onClick={handleSendMessage}>
                Gửi thông báo ngay
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Process Viewer Modal */}
      {processDeviceId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-line bg-surface2 p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-base font-bold text-ink">
                Danh sách tiến trình ứng dụng máy #{processDeviceId}
              </h3>
              <button onClick={() => setProcessDeviceId(null)} className="text-xs text-muted hover:text-ink">
                ✕ Đóng
              </button>
            </div>
            <div className="mt-4 max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface3/40 text-muted sticky top-0">
                  <tr>
                    <th className="p-2">PID</th>
                    <th className="p-2">Tên tiến trình</th>
                    <th className="p-2">CPU</th>
                    <th className="p-2">RAM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {processes.map((p, idx) => (
                    <tr key={idx} className="hover:bg-surface3/20">
                      <td className="p-2 font-mono text-muted">{p.pid}</td>
                      <td className="p-2 font-medium">{p.processName}</td>
                      <td className="p-2 text-accent font-semibold">{p.cpuUsage}%</td>
                      <td className="p-2">{Math.round((p.memoryUsage || 0) / 1024 / 1024)} MB</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
