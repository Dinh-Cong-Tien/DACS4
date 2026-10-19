import type { ReactNode } from 'react'
import { cx } from '../../utils/cx'

/** Danh sách nhãn – giá trị (key/value) dùng cho các khối "Chi tiết". */
export function DL({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cx('text-sm', className)}>{children}</dl>
}

export function DLRow({ label, children, mono = true, className }: { label: ReactNode; children: ReactNode; mono?: boolean; className?: string }) {
  return (
    <div className={cx('flex items-start justify-between gap-4 border-b border-line/70 py-2.5 first:pt-0 last:border-0 last:pb-0', className)}>
      <dt className="shrink-0 text-xs font-medium text-muted">{label}</dt>
      <dd className={cx('min-w-0 break-words text-right', mono && 'num')}>{children}</dd>
    </div>
  )
}
