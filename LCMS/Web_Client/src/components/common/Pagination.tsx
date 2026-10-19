import { cx } from '../../utils/cx'
import { Icon } from './Icon'

function range(page: number, pages: number): (number | '…')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i)
  const out: (number | '…')[] = [0]
  const lo = Math.max(1, page - 1)
  const hi = Math.min(pages - 2, page + 1)
  if (lo > 1) out.push('…')
  for (let i = lo; i <= hi; i++) out.push(i)
  if (hi < pages - 2) out.push('…')
  out.push(pages - 1)
  return out
}

export function Pagination({ page, size, total, onChange }: { page: number; size: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size))
  const from = total === 0 ? 0 : page * size + 1
  const to = Math.min(total, (page + 1) * size)
  const btn = 'inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg px-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40'
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-muted">
      <span>
        Hiển thị <span className="num font-semibold text-ink">{from}–{to}</span> trong <span className="num font-semibold text-ink">{total}</span>
      </span>
      <div className="flex items-center gap-1">
        <button className={cx(btn, 'border border-line bg-surface hover:bg-surface2')} disabled={page <= 0} onClick={() => onChange(page - 1)} aria-label="Trang trước"><Icon name="chevronLeft" size={14} /></button>
        {range(page, pages).map((p, i) =>
          p === '…' ? (
            <span key={`e${i}`} className="px-1 text-muted">…</span>
          ) : (
            <button key={p} className={cx(btn, 'num', p === page ? 'bg-accent text-accent-ink shadow-btn' : 'hover:bg-surface2 hover:text-ink')} onClick={() => onChange(p)} aria-current={p === page ? 'page' : undefined}>
              {p + 1}
            </button>
          ),
        )}
        <button className={cx(btn, 'border border-line bg-surface hover:bg-surface2')} disabled={page + 1 >= pages} onClick={() => onChange(page + 1)} aria-label="Trang sau"><Icon name="chevronRight" size={14} /></button>
      </div>
    </div>
  )
}
