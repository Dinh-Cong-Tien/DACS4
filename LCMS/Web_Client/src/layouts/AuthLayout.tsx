import { Outlet } from 'react-router-dom'
import logo from '../assets/logo/lcms-logo.svg'
import { Badge } from '../components/common/Badge'
import { Icon, type IconName } from '../components/common/Icon'
import { LiveDot } from '../components/common/LiveDot'
import { ProgressBar } from '../components/common/ProgressBar'
import { Sparkline } from '../components/common/Sparkline'
import { useTheme } from '../hooks/useTheme'

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'activity', title: 'Giám sát thời gian thực', text: 'Agent gửi CPU, RAM, ổ đĩa, mạng và heartbeat về máy chủ qua TCP.' },
  { icon: 'eye', title: 'Xem & điều khiển từ xa', text: 'Lưới màn hình toàn phòng, điều khiển chuột/bàn phím qua mạng LAN.' },
  { icon: 'shieldCheck', title: 'Khóa máy & phân quyền', text: 'Khóa theo phòng hoặc từng máy, phân quyền và audit log đầy đủ.' },
]

const SPARK = [32, 40, 36, 52, 48, 61, 58, 70, 64, 72, 68, 75]
const DEVICES = [
  { code: 'PC-01', cpu: 34, ram: 58, tone: 'ok' as const },
  { code: 'PC-02', cpu: 72, ram: 81, tone: 'warn' as const },
]

/** Bản xem trước dashboard dựng bằng CSS để trang đăng nhập có điểm nhấn trực quan. */
function Preview() {
  return (
    <div className="relative w-full max-w-lg select-none" aria-hidden="true">
      <div className="card overflow-hidden shadow-pop">
        <div className="flex items-center justify-between border-b border-line bg-surface2/70 px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-crit/70" /><span className="h-2.5 w-2.5 rounded-full bg-warn/70" /><span className="h-2.5 w-2.5 rounded-full bg-ok/70" />
          </div>
          <span className="text-2xs font-semibold uppercase tracking-widest text-muted">Tổng quan phòng máy</span>
          <Badge tone="ok" dot pulse size="sm">Realtime</Badge>
        </div>
        <div className="grid grid-cols-3 gap-2 p-3">
          {[
            { l: 'Online', v: '24', t: 'text-ok' },
            { l: 'Đã khóa', v: '3', t: 'text-warn' },
            { l: 'Cảnh báo', v: '1', t: 'text-crit' },
          ].map((s) => (
            <div key={s.l} className="rounded-xl border border-line bg-surface2/60 p-2.5">
              <div className="text-2xs uppercase tracking-wider text-muted">{s.l}</div>
              <div className={`num mt-1 text-xl font-bold ${s.t}`}>{s.v}</div>
            </div>
          ))}
        </div>
        <div className="mx-3 mb-3 rounded-xl border border-line bg-surface2/60 p-3">
          <div className="mb-2 flex items-center justify-between text-2xs text-muted"><span>Tải CPU trung bình</span><span className="num text-ink">47%</span></div>
          <Sparkline values={SPARK} width={440} height={44} />
        </div>
        <ul className="divide-y divide-line border-t border-line">
          {DEVICES.map((d) => (
            <li key={d.code} className="flex items-center gap-3 px-4 py-2.5 text-xs">
              <LiveDot tone={d.tone} size={7} />
              <span className="w-14 font-semibold">{d.code}</span>
              <ProgressBar value={d.cpu} thin className="flex-1" />
              <ProgressBar value={d.ram} thin className="flex-1" tone="info" />
            </li>
          ))}
        </ul>
      </div>
      <div className="card absolute -right-4 -top-5 flex items-center gap-2.5 px-3 py-2 shadow-raised animate-fadeUp [animation-delay:.3s]">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-ok/[0.12] text-ok"><Icon name="checkCircle" size={15} /></span>
        <div className="leading-tight"><div className="text-xs font-semibold">Khóa phòng A</div><div className="text-2xs text-muted">12/12 máy thành công</div></div>
      </div>
    </div>
  )
}

export function AuthLayout() {
  const { resolved, toggle } = useTheme()
  return (
    <div className="relative grid min-h-full lg:grid-cols-[1.15fr_1fr]">
      <button onClick={toggle} className="absolute right-4 top-4 z-10 rounded-xl border border-line bg-surface/70 p-2 text-muted backdrop-blur hover:text-ink" aria-label="Đổi giao diện sáng/tối">
        <Icon name={resolved === 'light' ? 'moon' : 'sun'} />
      </button>

      <aside className="relative hidden overflow-hidden border-r border-line bg-surface lg:flex lg:flex-col">
        <div className="surface-grid absolute inset-0 opacity-70 [mask-image:radial-gradient(ellipse_at_30%_30%,black,transparent_75%)]" />
        <div className="absolute -left-32 top-1/3 h-96 w-96 rounded-full bg-accent/20 blur-3xl" />
        <div className="absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-info/10 blur-3xl" />
        <div className="relative flex h-full flex-col justify-between gap-8 p-10 xl:p-12">
          <div className="flex items-center gap-3">
            <img src={logo} alt="" width={44} height={44} className="drop-shadow" />
            <div className="leading-tight">
              <div className="text-xl font-extrabold tracking-tight">LCMS</div>
              <div className="text-2xs font-semibold uppercase tracking-[0.16em] text-muted">Lab Computer Management</div>
            </div>
          </div>

          <div className="flex flex-col gap-8">
            <div className="max-w-xl">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <Badge tone="accent" size="sm">Mô hình Client–Server</Badge>
                <Badge tone="info" size="sm">Giao thức TCP</Badge>
                <Badge tone="ok" size="sm">Mạng LAN</Badge>
              </div>
              <h1 className="text-[36px] font-bold leading-[1.1] tracking-tight xl:text-[44px]">
                Quản lý, giám sát và<br /><span className="bg-gradient-to-r from-accent to-info bg-clip-text text-transparent">điều khiển máy tính từ xa</span> qua mạng LAN
              </h1>
              <p className="mt-4 max-w-lg text-base leading-relaxed text-muted">Máy chủ trung tâm giao tiếp với Agent trên từng máy trạm bằng giao thức TCP; Dashboard giám sát, điều khiển và bảo vệ toàn bộ phòng máy theo thời gian thực.</p>
            </div>
            <ul className="grid gap-3 xl:grid-cols-3">
              {FEATURES.map((f) => (
                <li key={f.title} className="flex items-start gap-3 rounded-2xl border border-line bg-surface2/50 p-3.5 backdrop-blur">
                  <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon name={f.icon} size={17} /></span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{f.title}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-muted">{f.text}</div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden min-[1100px]:block"><Preview /></div>
          </div>

          <p className="text-xs text-muted">© {new Date().getFullYear()} LCMS · Sử dụng giao thức TCP và mô hình Client–Server để xây dựng hệ thống quản lý, giám sát và điều khiển máy tính từ xa qua mạng LAN.</p>
        </div>
      </aside>

      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[420px] animate-fadeUp">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src={logo} alt="" width={40} height={40} />
            <div className="leading-tight">
              <div className="text-lg font-extrabold tracking-tight">LCMS</div>
              <div className="text-2xs font-semibold uppercase tracking-[0.16em] text-muted">Lab Computer Management</div>
            </div>
          </div>
          <div className="card p-7 shadow-raised sm:p-8">
            <Outlet />
          </div>
        </div>
      </main>
    </div>
  )
}
