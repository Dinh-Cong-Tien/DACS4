import { Outlet } from 'react-router-dom'
import logo from '../assets/logo/lcms-logo.svg'
import { useTheme } from '../hooks/useTheme'
import { Icon } from '../components/common/Icon'

export function AuthLayout() {
  const { resolved, toggle } = useTheme()
  return (
    <div className="relative grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <button onClick={toggle} className="absolute right-4 top-4 z-10 rounded-lg p-2 text-muted hover:bg-surface2 hover:text-ink" aria-label="Đổi giao diện sáng/tối">
        <Icon name={resolved === 'light' ? 'moon' : 'sun'} />
      </button>
      <aside className="relative hidden overflow-hidden border-r border-line bg-surface lg:block">
        <div className="absolute inset-0 opacity-60" style={{ backgroundImage: 'linear-gradient(rgb(var(--line)/.35) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--line)/.35) 1px, transparent 1px)', backgroundSize: '36px 36px', maskImage: 'radial-gradient(ellipse at 30% 40%, black, transparent 75%)', WebkitMaskImage: 'radial-gradient(ellipse at 30% 40%, black, transparent 75%)' }} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-3">
            <img src={logo} alt="" width={44} height={44} />
            <span className="text-2xl font-bold tracking-wide">LCMS</span>
          </div>
          <div className="max-w-md">
            <h1 className="text-4xl font-semibold leading-tight tracking-tight">Quản lý phòng máy<br /><span className="text-accent">trong tầm tay.</span></h1>
            <p className="mt-4 text-base text-muted">Giám sát CPU, RAM, mạng theo thời gian thực; xem màn hình, điều khiển từ xa, khóa máy và broadcast tới cả phòng — trên một Dashboard duy nhất.</p>
            <ul className="mt-8 space-y-3 text-sm text-muted">
              {['Theo dõi Agent và trạng thái từng máy', 'Phân quyền xem theo thiết bị / phòng', 'Nhật ký thao tác đầy đủ để truy vết'].map((t) => (
                <li key={t} className="flex items-center gap-3"><span className="grid h-5 w-5 place-items-center rounded-full bg-accent/15 text-accent"><Icon name="check" size={12} /></span>{t}</li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-muted">Lab Computer Management System</p>
        </div>
      </aside>
      <main className="flex items-center justify-center p-6">
        <div className="w-full max-w-md animate-fadeUp"><Outlet /></div>
      </main>
    </div>
  )
}
