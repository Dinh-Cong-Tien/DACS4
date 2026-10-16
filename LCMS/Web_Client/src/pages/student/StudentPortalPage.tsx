import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge } from '../../components/common/Badge'
import { Button } from '../../components/common/Button'
import { Card } from '../../components/common/Card'
import { PageLoader } from '../../components/common/Spinner'
import { useAuth } from '../../hooks/useAuth'
import { http } from '../../services/api/http'
import { formatBytes, formatPct } from '../../utils/format'

interface MyDevice {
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
    memoryTotal?: number
    memoryUsed?: number
    diskUsage: number
  }
}

export function StudentPortalPage() {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  const [device, setDevice] = useState<MyDevice | null>(null)
  const [loading, setLoading] = useState(true)
  const [handRaised, setHandRaised] = useState(false)
  const [alertMsg, setAlertMsg] = useState<string | null>(null)
  const [reportIssueModal, setReportIssueModal] = useState(false)
  const [issueText, setIssueText] = useState('')

  const loadMyDevice = async () => {
    try {
      const res = await http.get<MyDevice[]>('/devices')
      const list = Array.isArray(res) ? res : (res as any)?.data || []
      if (list.length > 0) {
        setDevice(list[0])
      }
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadMyDevice()
    const timer = setInterval(loadMyDevice, 2000)
    return () => clearInterval(timer)
  }, [])

  const handleRaiseHand = async () => {
    try {
      await http.post('/student/raise-hand', { note: 'Sinh viên Nguyễn Văn An (SV01) giơ tay xin phát biểu' })
      setHandRaised(true)
      setAlertMsg('Bạn đã giơ tay thành công! Tín hiệu đã được gửi tới Giảng viên.')
      setTimeout(() => setHandRaised(false), 15000)
    } catch (err: any) {
      alert('Lỗi: ' + (err.message || 'Thất bại'))
    }
  }

  const handleReportIssue = async () => {
    if (!issueText.trim()) return
    try {
      await http.post('/student/raise-hand', { note: 'Báo lỗi máy PC-01: ' + issueText })
      setAlertMsg('Đã gửi báo lỗi tới Giảng viên: ' + issueText)
      setReportIssueModal(false)
      setIssueText('')
    } catch (err: any) {
      alert('Lỗi: ' + (err.message || 'Thất bại'))
    }
  }

  if (loading) return <PageLoader label="Đang kết nối cổng thông tin sinh viên..." />

  const isOnline = device?.status === 'ONLINE' || device?.isOnline
  const isLocked = device?.locked

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Máy Trạm Của Tôi ({device?.deviceCode || 'PC-01'})</h1>
          <p className="mt-1 text-sm text-muted">
            Phòng thực hành: <span className="font-semibold text-accent">Phòng Lab 01 - Mạng máy tính</span> · Sinh viên: <strong className="text-ink">{user?.fullName}</strong> (Mã SV: <span className="text-accent font-semibold">{user?.username.toUpperCase()}</span>)
          </p>
        </div>
      </div>
        {/* Status notification if locked */}
        {isLocked ? (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-5 text-red-500 shadow-sm animate-pulse">
            <div className="flex items-center gap-3">
              <span className="text-2xl font-bold">●</span>
              <div>
                <h2 className="text-base font-bold">MÁY TRẠM ĐANG BỊ KHÓA BỞI GIẢNG VIÊN</h2>
                <p className="mt-1 text-xs text-red-400">
                  Giảng viên đang giảng bài hoặc yêu cầu lớp tập trung. Vui lòng hướng mắt lên bảng theo dõi bài học!
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-400 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="text-emerald-500 font-bold text-lg">●</span>
                <span className="text-xs font-semibold">
                  Máy trạm hoạt động bình thường — Bạn có thể mở bài tập và thực hành.
                </span>
              </div>
              <Badge tone="ok">ĐÃ SẴN SÀNG</Badge>
            </div>
          </div>
        )}

        {alertMsg && (
          <div className="flex items-center justify-between rounded-lg border border-accent/40 bg-accent/10 px-4 py-3 text-xs text-accent">
            <span>{alertMsg}</span>
            <button onClick={() => setAlertMsg(null)} className="font-bold hover:underline">
              ✕
            </button>
          </div>
        )}

        {/* Workstation & Student Info Grid */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {/* Assigned PC Card */}
          <Card title="Máy trạm của tôi" className="md:col-span-2">
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="rounded-lg bg-surface2 p-3.5 border border-line">
                <span className="text-muted block mb-1">Mã máy chỉ định:</span>
                <span className="text-xl font-bold text-accent">{device?.deviceCode || 'PC-01'}</span>
              </div>
              <div className="rounded-lg bg-surface2 p-3.5 border border-line">
                <span className="text-muted block mb-1">Tên thiết bị:</span>
                <span className="text-sm font-semibold text-ink">{device?.hostname || 'DESKTOP-93QRENQ'}</span>
              </div>
              <div className="rounded-lg bg-surface2 p-3.5 border border-line">
                <span className="text-muted block mb-1">Địa chỉ IP:</span>
                <span className="text-sm font-mono text-ink">{device?.ipAddress || '127.0.0.1'}</span>
              </div>
              <div className="rounded-lg bg-surface2 p-3.5 border border-line">
                <span className="text-muted block mb-1">Trạng thái kết nối TCP:</span>
                <span className="text-sm font-bold text-emerald-500">
                  {isOnline ? '● ONLINE' : '○ OFFLINE'}
                </span>
              </div>
            </div>

            <div className="mt-5 border-t border-line pt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-muted">
                Giảng viên phụ trách phòng: <span className="font-semibold text-ink">Thầy/Cô Phụ trách Lab 01</span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleRaiseHand}
                  disabled={handRaised}
                  className={`rounded-lg px-4 py-2 text-xs font-bold transition shadow ${
                    handRaised
                      ? 'bg-amber-600/40 text-amber-300 cursor-not-allowed'
                      : 'bg-amber-600 text-white hover:bg-amber-500'
                  }`}
                >
                  {handRaised ? '✋ Đã gửi tín hiệu giơ tay' : '✋ Giơ tay phát biểu'}
                </button>
                <button
                  onClick={() => setReportIssueModal(true)}
                  className="rounded-lg bg-surface3 px-3 py-2 text-xs font-semibold text-muted hover:text-ink transition"
                >
                  Báo sự cố máy
                </button>
              </div>
            </div>
          </Card>

          {/* Quick Tasks / Lesson Plan */}
          <Card title="Nội dung buổi thực hành">
            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-accent/20 bg-accent/5 p-3">
                <div className="font-bold text-accent">Bài thực hành số 1</div>
                <div className="text-muted mt-1 text-[11px]">
                  Cài đặt mô hình Client - Server giám sát máy trạm qua socket TCP (Cổng 9090).
                </div>
              </div>
              <div className="rounded-lg border border-line bg-surface2 p-3">
                <div className="font-semibold text-ink">Yêu cầu buổi học:</div>
                <ul className="list-disc list-inside text-muted mt-1 space-y-1 text-[11px]">
                  <li>Không ngắt tiến trình Agent ngầm.</li>
                  <li>Lưu bài tập định kỳ vào thư mục D:\.</li>
                  <li>Nộp bài thực hành trước khi rời phòng máy.</li>
                </ul>
              </div>
            </div>
          </Card>
        </div>

        {/* System Metrics & Notice Board */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Teacher Notices */}
          <Card title="Bảng thông báo của Giảng viên">
            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-line bg-surface2 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-400">Thông báo từ Thầy/Cô</span>
                  <span className="text-[11px] text-muted">Vừa xong</span>
                </div>
                <p className="mt-2 text-ink">
                  "Các em sinh viên mở tài liệu bài thực hành và bắt đầu chạy thử kết nối Client Agent với Server. Có thắc mắc hãy nhấn nút Giơ tay phát biểu."
                </p>
              </div>
              <div className="rounded-lg border border-line bg-surface2 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-muted">Quy định phòng máy</span>
                  <span className="text-[11px] text-muted">Hôm nay</span>
                </div>
                <p className="mt-2 text-muted">
                  Nghiêm cấm cắm USB chưa quét virus hoặc sử dụng mạng xã hội trong giờ học thực hành.
                </p>
              </div>
            </div>
          </Card>

          {/* Hardware Stats */}
          <Card title="Thông số tài nguyên máy PC-01">
            <div className="space-y-3 text-xs">
              <div>
                <div className="flex justify-between text-muted mb-1">
                  <span>Mức sử dụng CPU:</span>
                  <span className="font-bold text-accent">{formatPct(device?.metric?.cpuUsage)}</span>
                </div>
                <div className="h-2 w-full rounded-full bg-surface3 overflow-hidden">
                  <div
                    className="h-full bg-accent transition-all duration-300"
                    style={{ width: `${Math.min(100, device?.metric?.cpuUsage || 0)}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-muted mb-1">
                  <span>Mức sử dụng RAM:</span>
                  <span className="font-bold text-blue-400">{formatPct(device?.metric?.memoryUsage)}</span>
                </div>
                <div className="h-2 w-full rounded-full bg-surface3 overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, device?.metric?.memoryUsage || 0)}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-muted mb-1">
                  <span>Dung lượng ổ cứng:</span>
                  <span className="font-bold text-emerald-400">{formatPct(device?.metric?.diskUsage)}</span>
                </div>
                <div className="h-2 w-full rounded-full bg-surface3 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, device?.metric?.diskUsage || 0)}%` }}
                  />
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Report Issue Modal */}
      {reportIssueModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-line bg-surface2 p-5 shadow-2xl">
            <h3 className="text-base font-bold text-ink">Báo cáo sự cố máy PC-01</h3>
            <p className="mt-1 text-xs text-muted">
              Mô tả ngắn gọn sự cố thiết bị để Thầy/Cô hoặc kỹ thuật viên hỗ trợ bạn.
            </p>
            <div className="mt-4 space-y-2">
              <textarea
                rows={3}
                value={issueText}
                onChange={(e) => setIssueText(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface1 p-2.5 text-xs text-ink focus:border-accent focus:outline-none"
                placeholder="Ví dụ: Bàn phím liệt phím Space, chuột không ăn, màn hình chớp nháy..."
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setReportIssueModal(false)}>
                Hủy bỏ
              </Button>
              <Button variant="primary" size="sm" onClick={handleReportIssue}>
                Gửi báo cáo sự cố
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
