import { cx } from '../../utils/cx'

export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg className={cx('animate-spin text-accent', className)} width={size} height={size} viewBox="0 0 24 24" fill="none" role="status" aria-label="Đang tải">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.2" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export function PageLoader({ label = 'Đang tải dữ liệu...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-20 text-sm text-muted">
      <Spinner size={22} />
      {label}
    </div>
  )
}
