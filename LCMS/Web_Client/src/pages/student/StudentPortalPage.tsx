import { useCallback, useEffect, useState } from 'react'
import { Badge } from '../../components/common/Badge'
import { Button } from '../../components/common/Button'
import { Callout } from '../../components/common/Callout'
import { Card, SectionTitle } from '../../components/common/Card'
import { Field, TextArea } from '../../components/common/Field'
import { Icon, type IconName } from '../../components/common/Icon'
import { LiveDot } from '../../components/common/LiveDot'
import { Modal } from '../../components/common/Modal'
import { PageHeader } from '../../components/common/PageHeader'
import { ProgressBar } from '../../components/common/ProgressBar'
import { PageLoader } from '../../components/common/Spinner'
import { useAuth } from '../../hooks/useAuth'
import { useToast } from '../../hooks/useToast'
import { http } from '../../services/api/http'
import { cx } from '../../utils/cx'
import { errorMessage } from '../../utils/errors'
import { formatBytes } from '../../utils/format'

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

const RULES = [
  'Ngồi đúng số máy trạm đã được phân công theo sơ đồ phòng máy.',
  'Không ngắt ứng dụng Agent giám sát hoặc tự ý thay đổi cấu hình hệ thống.',
  'Lưu bài tập định kỳ vào thư mục làm việc và nộp trước khi kết thúc ca.',
  'Không cắm thiết bị USB lạ chưa kiểm tra virus.',
]

function InfoTile({ icon, label, children, className }: { icon: IconName; label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-xl border border-line bg-surface2/60 p-4', className)}>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted"><Icon name={icon} size={14} /> {label}</div>
      <div className="text-sm font-semibold">{children}</div>
    </div>
  )
}

export function StudentPortalPage() {
  const { user } = useAuth()
  const toast = useToast()
  const [device, setDevice] = useState<MyDevice | null>(null)
  const [loading, setLoading] = useState(true)
  const [handRaised, setHandRaised] = useState(false)
  const [raising, setRaising] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [issueText, setIssueText] = useState('')
  const [reporting, setReporting] = useState(false)

  const loadMyDevice = useCallback(async () => {
    try {
      const res = await http.get<MyDevice[]>('/devices')
      const list = Array.isArray(res) ? res : (res as { data?: MyDevice[] })?.data || []
      if (list.length > 0) setDevice(list[0])
    } catch {
      /* giữ dữ liệu cũ, thử lại ở chu kỳ sau */
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadMyDevice()
    const timer = setInterval(() => void loadMyDevice(), 2000)
    return () => clearInterval(timer)
  }, [loadMyDevice])

  const studentName = user?.fullName || user?.username || 'Sinh viên'
  const devCode = device?.deviceCode || 'Chưa gán máy'

  const raiseHand = async () => {
    setRaising(true)
    try {
      await http.post('/student/raise-hand', { note: `Sinh viên ${studentName} (${user?.username.toUpperCase()}) giơ tay xin phát biểu tại máy ${devCode}` })
      setHandRaised(true)
      toast.success('Tín hiệu đã được gửi tới giảng viên phụ trách.', 'Đã giơ tay')
      setTimeout(() => setHandRaised(false), 15000)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setRaising(false)
    }
  }

  const reportIssue = async () => {
    if (!issueText.trim()) return
    setReporting(true)
    try {
      await http.post('/student/raise-hand', { note: `Báo lỗi máy ${devCode} (SV: ${studentName}): ${issueText}` })
      toast.success('Giảng viên hoặc kỹ thuật viên sẽ hỗ trợ bạn sớm nhất.', 'Đã gửi báo cáo sự cố')
      setReportOpen(false)
      setIssueText('')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setReporting(false)
    }
  }

  if (loading) return <PageLoader label="Đang kết nối cổng thông tin sinh viên..." />

  const isOnline = device?.status === 'ONLINE' || device?.isOnline
  const isLocked = !!device?.locked
  const m = device?.metric

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Cổng thông tin sinh viên"
        title="Máy trạm của tôi"
        subtitle={<>Xin chào <span className="font-semibold text-ink">{studentName}</span>. Đây là trạng thái máy trạm bạn đang sử dụng trong ca thực hành.</>}
        meta={
          <>
            <Badge tone="accent"><Icon name="user" size={11} /> {user?.username.toUpperCase()}</Badge>
            <Badge tone="info"><Icon name="rooms" size={11} /> {device?.roomName || 'Phòng thực hành'}</Badge>
          </>
        }
        actions={
          <>
            <Button variant="outline" icon="alertCircle" onClick={() => setReportOpen(true)}>Báo sự cố</Button>
            <Button variant={handRaised ? 'secondary' : 'primary'} icon="hand" loading={raising} disabled={handRaised} onClick={() => void raiseHand()}>
              {handRaised ? 'Đã gửi tín hiệu giơ tay' : 'Giơ tay phát biểu'}
            </Button>
          </>
        }
      />

      {/* Trạng thái tổng quan */}
      <section className={cx('card relative overflow-hidden p-6', isLocked ? 'border-crit/40' : isOnline ? 'border-ok/30' : '')}>
        <div className={cx('pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full blur-3xl', isLocked ? 'bg-crit/20' : isOnline ? 'bg-ok/15' : 'bg-muted/10')} />
        <div className="relative flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-5">
            <span className={cx('grid h-16 w-16 shrink-0 place-items-center rounded-2xl', isLocked ? 'bg-crit/[0.12] text-crit' : isOnline ? 'bg-ok/[0.12] text-ok' : 'bg-surface3 text-muted')}>
              <Icon name={isLocked ? 'lock' : isOnline ? 'monitor' : 'wifiOff'} size={30} />
            </span>
            <div>
              <div className="eyebrow mb-1">Mã máy chỉ định</div>
              <div className="num text-3xl font-bold tracking-tight">{devCode}</div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted">
                {isLocked ? (
                  <span className="font-semibold text-crit">Máy trạm đang bị khóa bởi giảng viên</span>
                ) : isOnline ? (
                  <span className="flex items-center gap-2"><LiveDot tone="ok" pulse size={7} /> Hoạt động bình thường, bạn có thể bắt đầu thực hành</span>
                ) : (
                  <span className="flex items-center gap-2"><LiveDot tone="muted" size={7} /> Agent chưa kết nối tới máy chủ</span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={isOnline ? 'ok' : 'muted'} dot pulse={isOnline}>{isOnline ? 'Online' : 'Offline'}</Badge>
            {isLocked ? <Badge tone="crit" solid>Đã khóa</Badge> : <Badge tone="info">Sẵn sàng</Badge>}
          </div>
        </div>
        {isLocked && (
          <Callout tone="crit" className="relative mt-5" compact>
            Giảng viên đang yêu cầu lớp tập trung nghe giảng hoặc tạm dừng ca thực hành. Máy sẽ tự mở khóa khi giảng viên cho phép.
          </Callout>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Thông tin & tài nguyên */}
        <Card title="Thông tin máy trạm" icon="info" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <InfoTile icon="monitor" label="Tên thiết bị (Hostname)">{device?.hostname || 'Đang cập nhật'}</InfoTile>
            <InfoTile icon="globe" label="Địa chỉ IP mạng LAN"><span className="num">{device?.ipAddress || '—'}</span></InfoTile>
            <InfoTile icon="rooms" label="Phòng thực hành">{device?.roomName || 'Phòng thực hành chung'}</InfoTile>
            <InfoTile icon="server" label="Kết nối máy chủ">
              <span className={cx('flex items-center gap-2', isOnline ? 'text-ok' : 'text-muted')}><LiveDot tone={isOnline ? 'ok' : 'muted'} size={7} /> {isOnline ? 'Đã kết nối (Agent hoạt động)' : 'Chưa kết nối (Agent chưa chạy)'}</span>
            </InfoTile>
          </div>

          <SectionTitle className="mt-6">Tài nguyên hệ thống</SectionTitle>
          {m ? (
            <div className="grid gap-5 sm:grid-cols-3">
              <ProgressBar value={m.cpuUsage} label="CPU" />
              <ProgressBar value={m.memoryUsage} label="RAM" tone="info" sub={m.memoryTotal ? `${formatBytes(m.memoryUsed)} / ${formatBytes(m.memoryTotal)}` : undefined} />
              <ProgressBar value={m.diskUsage} label="Ổ đĩa" tone="accent" />
            </div>
          ) : (
            <p className="text-sm text-muted">Chưa có dữ liệu tài nguyên. Agent sẽ gửi số liệu khi máy trạm trực tuyến.</p>
          )}
        </Card>

        {/* Hướng dẫn */}
        <Card title="Hướng dẫn & nội quy" icon="bookOpen">
          <div className="space-y-4">
            <div className="rounded-xl border border-accent/20 bg-accent/[0.08] p-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-accent"><Icon name="graduation" size={15} /> Ca học thực hành</div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink/80">Theo dõi tiến trình bài tập trên máy và chú ý thông báo từ giảng viên hiển thị trên màn hình. Khi cần hỗ trợ, dùng nút <strong>Giơ tay phát biểu</strong>.</p>
            </div>
            <ul className="space-y-2.5">
              {RULES.map((r, i) => (
                <li key={i} className="flex items-start gap-2.5 text-xs leading-relaxed text-muted">
                  <span className="num mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md bg-surface3 text-2xs font-bold text-ink">{i + 1}</span>
                  {r}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>

      {/* Bảng tin */}
      <Card title="Bảng tin phòng học" icon="bell" subtitle="Thông báo và chỉ thị mới nhất từ giảng viên">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-line bg-surface2/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold text-info"><Icon name="message" size={15} /> Thông báo từ giảng viên</span>
              <Badge tone="ok" dot pulse size="sm">Trực tiếp</Badge>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-ink/90">Chào các em! Hãy kiểm tra kết nối máy trạm và bắt đầu bài thực hành. Khi cần hỗ trợ, hãy nhấn nút Giơ tay phát biểu.</p>
          </div>
          <div className="rounded-xl border border-line bg-surface2/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold"><Icon name="shield" size={15} className="text-muted" /> Nội quy thiết bị</span>
              <Badge tone="muted" size="sm">Phòng máy</Badge>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-muted">Nghiêm cấm cắm USB lạ chưa kiểm tra virus hoặc can thiệp cấu hình hệ thống máy trạm.</p>
          </div>
        </div>
      </Card>

      {reportOpen && (
        <Modal
          icon="alertCircle"
          title={`Báo cáo sự cố máy ${devCode}`}
          description="Mô tả ngắn gọn để giảng viên hoặc kỹ thuật viên hỗ trợ kịp thời."
          onClose={() => setReportOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setReportOpen(false)}>Hủy</Button>
              <Button variant="primary" icon="send" loading={reporting} disabled={!issueText.trim()} onClick={() => void reportIssue()}>Gửi báo cáo</Button>
            </>
          }
        >
          <Field label="Mô tả sự cố">
            <TextArea rows={4} value={issueText} onChange={(e) => setIssueText(e.target.value)} placeholder="Ví dụ: Bàn phím liệt phím, chuột không phản hồi, màn hình chớp nháy..." maxLength={500} autoFocus />
          </Field>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {['Bàn phím / chuột không hoạt động', 'Không có mạng', 'Máy chạy rất chậm', 'Màn hình bị khóa chưa mở'].map((q) => (
              <button key={q} type="button" onClick={() => setIssueText(q)} className="rounded-lg border border-line bg-surface2 px-2.5 py-1.5 text-xs text-muted transition hover:border-line-strong hover:text-ink">{q}</button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
