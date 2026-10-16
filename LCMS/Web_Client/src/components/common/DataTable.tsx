import type { ReactNode } from 'react'
import { cx } from '../../utils/cx'

/** Khung bảng thống nhất: cuộn ngang trên màn hình nhỏ. */
export function TableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('overflow-x-auto', className)}>
      <table className="w-full min-w-[640px] border-collapse">{children}</table>
    </div>
  )
}

export function THead({ cols }: { cols: (string | { label: string; className?: string })[] }) {
  return (
    <thead className="border-b border-line bg-surface2/60">
      <tr>
        {cols.map((c, i) => {
          const o = typeof c === 'string' ? { label: c } : c
          return (
            <th key={i} className={cx('th', (o as { className?: string }).className)}>
              {o.label}
            </th>
          )
        })}
      </tr>
    </thead>
  )
}
