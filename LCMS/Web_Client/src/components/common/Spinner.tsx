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
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-sm text-muted animate-fadeIn">
      <span className="grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface shadow-card">
        <Spinner size={22} />
      </span>
      {label}
    </div>
  )
}

/** Khối placeholder lấp lánh khi đang tải. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} aria-hidden="true" />
}

export function SkeletonRows({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx('space-y-3 p-5', className)} aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-3 w-2/3" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  )
}
