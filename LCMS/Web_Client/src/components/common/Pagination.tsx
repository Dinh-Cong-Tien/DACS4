import { Button } from './Button'

export function Pagination({ page, size, total, onChange }: { page: number; size: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size))
  const from = total === 0 ? 0 : page * size + 1
  const to = Math.min(total, (page + 1) * size)
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-muted">
      <span>{from}–{to} / {total}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={page <= 0} onClick={() => onChange(page - 1)}>Trước</Button>
        <span className="num">{page + 1} / {pages}</span>
        <Button size="sm" disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}>Sau</Button>
      </div>
    </div>
  )
}
