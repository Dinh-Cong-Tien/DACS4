import { Card } from '../../components/common/Card'
import { Badge } from '../../components/common/Badge'

export function StudentLessonsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Bài Thực Hành & Tài Liệu Môn Học</h1>
        <p className="mt-1 text-sm text-muted">
          Học phần: Lập trình mạng (TCP Socket / Quản trị phòng máy tập trung LCMS)
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card title="Bài thực hành số 1" className="md:col-span-2">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <div>
              <div className="text-base font-bold text-accent">Giao tiếp TCP Socket thời gian thực</div>
              <div className="text-xs text-muted">Thời lượng: 4 tiết · Phòng Lab 01</div>
            </div>
            <Badge tone="ok">ĐANG DIỄN RA</Badge>
          </div>

          <div className="mt-4 space-y-3 text-xs leading-relaxed text-ink">
            <h4 className="font-semibold text-accent">1. Mục tiêu bài thực hành:</h4>
            <ul className="list-disc list-inside space-y-1 text-muted">
              <li>Hiểu và vận dụng cơ chế kết nối Socket TCP (IP, Port, Handshake).</li>
              <li>Phân tích cấu trúc gói tin NDJSON (New-line Delimited JSON) trao đổi giữa Server và Client Agent.</li>
              <li>Quan sát cơ chế thu thập hiệu năng (CPU, RAM) và chụp màn hình trực tiếp từ máy trạm.</li>
            </ul>

            <h4 className="font-semibold text-accent mt-3">2. Các bước tiến hành:</h4>
            <ol className="list-decimal list-inside space-y-1 text-muted">
              <li>Mở máy trạm sinh viên (máy <code className="bg-surface3 px-1.5 py-0.5 rounded text-accent">PC-01</code>).</li>
              <li>Chạy tiến trình Client Agent để đăng ký thiết bị với máy chủ của Giảng viên.</li>
              <li>Quan sát trạng thái nhận lệnh (Khóa màn hình, Mở khóa, Nhận tin nhắn) từ Thầy/Cô.</li>
              <li>Lưu lại các đoạn log phản hồi gói tin ACK để nộp báo cáo cuối giờ.</li>
            </ol>
          </div>

          <div className="mt-5 border-t border-line pt-4 flex items-center justify-between">
            <span className="text-xs text-muted">Thời hạn nộp bài: 11h30 hôm nay</span>
            <button className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white shadow hover:brightness-110">
              Nộp bài thực hành (.zip)
            </button>
          </div>
        </Card>

        <div className="space-y-6">
          <Card title="Tài liệu tham khảo">
            <div className="space-y-3 text-xs">
              <a
                href="#docs"
                onClick={(e) => { e.preventDefault(); alert('Tài liệu đã sẵn sàng trong thư mục docs/ của dự án.'); }}
                className="flex items-center justify-between rounded-lg border border-line bg-surface2 p-3 hover:border-accent transition"
              >
                <div>
                  <div className="font-semibold text-ink">Đặc tả giao thức NDJSON</div>
                  <div className="text-muted text-[11px]">protocol/messages.md</div>
                </div>
                <span className="text-accent font-bold">→</span>
              </a>

              <a
                href="#arch"
                onClick={(e) => { e.preventDefault(); alert('Kiến trúc hệ thống chi tiết trong README.md.'); }}
                className="flex items-center justify-between rounded-lg border border-line bg-surface2 p-3 hover:border-accent transition"
              >
                <div>
                  <div className="font-semibold text-ink">Kiến trúc hệ thống LCMS</div>
                  <div className="text-muted text-[11px]">docs/architecture.md</div>
                </div>
                <span className="text-accent font-bold">→</span>
              </a>
            </div>
          </Card>

          <Card title="Nội quy phòng máy">
            <ul className="list-disc list-inside space-y-2 text-xs text-muted">
              <li>Ngồi đúng số máy <strong className="text-ink">PC-01</strong> đã được phân công.</li>
              <li>Không tự ý ngắt kết nối dây mạng hoặc tắt Agent ngầm.</li>
              <li>Khi máy có sự cố, dùng nút <strong className="text-ink">Giơ tay</strong> hoặc <strong className="text-ink">Báo sự cố</strong> trên giao diện để được trợ giúp.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
