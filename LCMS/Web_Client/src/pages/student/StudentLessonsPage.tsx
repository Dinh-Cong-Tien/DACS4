import { Badge } from '../../components/common/Badge'
import { Button } from '../../components/common/Button'
import { Card, SectionTitle } from '../../components/common/Card'
import { Icon, type IconName } from '../../components/common/Icon'
import { PageHeader } from '../../components/common/PageHeader'
import { useToast } from '../../hooks/useToast'

const GOALS = [
  'Kết nối máy trạm tới hệ thống quản lý tập trung thông qua TCP Socket (cổng 9090).',
  'Tự động báo cáo chỉ số tài nguyên phần cứng (CPU, RAM, ổ cứng) về máy chủ.',
  'Tiếp nhận lệnh điều khiển (khóa màn hình, mở khóa, nhận thông báo) từ giảng viên.',
]
const STEPS = [
  'Mở máy trạm được chỉ định và kiểm tra kết nối mạng LAN.',
  'Chạy tiến trình Client Agent để đăng ký thiết bị với máy chủ.',
  'Quan sát trạng thái nhận lệnh từ máy quản lý (khóa, mở khóa, thông báo).',
  'Gửi báo cáo hoặc lưu kết quả trước khi kết thúc phiên làm việc.',
]
const DOCS: { icon: IconName; title: string; path: string; note: string }[] = [
  { icon: 'terminal', title: 'Đặc tả giao thức NDJSON', path: 'protocol/messages.md', note: 'Tài liệu đã sẵn sàng trong thư mục protocol/ của dự án.' },
  { icon: 'layers', title: 'Kiến trúc hệ thống LCMS', path: 'docs/architecture', note: 'Kiến trúc hệ thống chi tiết nằm trong thư mục docs/architecture.' },
  { icon: 'shield', title: 'Hướng dẫn bảo mật & tài khoản', path: 'docs/security/security.md', note: 'Xem docs/security/security.md để biết chính sách mật khẩu.' },
]

export function StudentLessonsPage() {
  const toast = useToast()
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Thực hành"
        title="Tài liệu hướng dẫn & nhiệm vụ"
        subtitle="Tài liệu kỹ thuật, nhiệm vụ của ca thực hành và quy định phòng máy."
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title="Nhiệm vụ ca thực hành hiện tại"
          icon="clipboard"
          actions={<Badge tone="ok" dot pulse>Đang diễn ra</Badge>}
          footer={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-xs text-muted"><Icon name="clock" size={14} /> Thời hạn nộp bài: <strong className="text-ink">11:30 hôm nay</strong></span>
              <Button variant="primary" icon="upload" onClick={() => toast.info('Chức năng nộp bài sẽ được giảng viên mở khi kết thúc ca.', 'Chưa đến giờ nộp bài')}>Nộp bài thực hành (.zip)</Button>
            </div>
          }
        >
          <div className="rounded-xl border border-accent/20 bg-accent/[0.08] p-4">
            <div className="text-base font-bold text-accent">Giao thức TCP Socket & giám sát máy trạm thời gian thực</div>
            <div className="mt-1 text-xs text-muted">Hệ thống phòng máy tập trung · Mô-đun Client Agent</div>
          </div>

          <SectionTitle className="mt-6">1. Mục tiêu bài học</SectionTitle>
          <ul className="space-y-2">
            {GOALS.map((g) => (
              <li key={g} className="flex items-start gap-2.5 text-sm text-ink/90">
                <Icon name="checkCircle" size={16} className="mt-0.5 shrink-0 text-ok" />{g}
              </li>
            ))}
          </ul>

          <SectionTitle className="mt-6">2. Các bước tiến hành</SectionTitle>
          <ol className="space-y-2.5">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-start gap-3 text-sm text-ink/90">
                <span className="num mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-accent/[0.12] text-xs font-bold text-accent">{i + 1}</span>{s}
              </li>
            ))}
          </ol>
        </Card>

        <div className="space-y-5">
          <Card title="Tài liệu tham khảo" icon="bookOpen" bodyClassName="p-2">
            <ul className="divide-y divide-line">
              {DOCS.map((d) => (
                <li key={d.title}>
                  <button type="button" onClick={() => toast.info(d.note, d.title)} className="group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-surface2">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface3 text-muted transition group-hover:bg-accent/10 group-hover:text-accent"><Icon name={d.icon} size={17} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{d.title}</span>
                      <span className="num block truncate text-2xs text-muted">{d.path}</span>
                    </span>
                    <Icon name="chevronRight" size={16} className="text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Nội quy phòng máy" icon="shield">
            <ul className="space-y-2.5 text-sm text-muted">
              <li className="flex items-start gap-2.5"><Icon name="check" size={15} className="mt-0.5 shrink-0 text-accent" /><span>Ngồi đúng số máy trạm đã được phân công theo sơ đồ phòng máy.</span></li>
              <li className="flex items-start gap-2.5"><Icon name="check" size={15} className="mt-0.5 shrink-0 text-accent" /><span>Không tự ý ngắt kết nối mạng hoặc tắt phần mềm Agent của hệ thống.</span></li>
              <li className="flex items-start gap-2.5"><Icon name="check" size={15} className="mt-0.5 shrink-0 text-accent" /><span>Khi máy có sự cố, dùng <strong className="text-ink">Giơ tay phát biểu</strong> hoặc <strong className="text-ink">Báo sự cố</strong> để được hỗ trợ.</span></li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
