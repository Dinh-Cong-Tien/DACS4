import type { ReactNode } from 'react'
import { cx } from '../../utils/cx'

/** Khung bảng thống nhất: cuộn ngang trên màn hình nhỏ, header dính khi cuộn dọc. */
export function TableWrap({ children, className, minWidth = 640, sticky }: { children: ReactNode; className?: string; minWidth?: number; sticky?: boolean }) {
  return (
    <div className={cx('overflow-x-auto', sticky && 'max-h-[70vh] overflow-y-auto', className)}>
      <table className={cx('w-full border-collapse', sticky && '[&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10')} style={{ minWidth }}>{children}</table>
    </div>
  )
}

type Col = string | { label: ReactNode; className?: string; align?: 'left' | 'right' | 'center' }

export function THead({ cols }: { cols: Col[] }) {
  return (
    <thead className="border-b border-line bg-surface2/70 backdrop-blur">
      <tr>
        {cols.map((c, i) => {
          const o = typeof c === 'string' ? { label: c } : c
          const align = 'align' in o ? o.align : undefined
          return (
            <th key={i} className={cx('th', align === 'right' && 'text-right', align === 'center' && 'text-center', 'className' in o ? o.className : undefined)}>
              {o.label}
            </th>
          )
        })}
      </tr>
    </thead>
  )
}

export function TBody({ children, className }: { children: ReactNode; className?: string }) {
  return <tbody className={cx('divide-y divide-line [&>tr]:transition-colors [&>tr:hover]:bg-surface2/60', className)}>{children}</tbody>
}
