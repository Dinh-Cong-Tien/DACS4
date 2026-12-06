// v1.17 – sơ đồ chỗ ngồi tô màu theo mã đề (hộp Tạo ca thi: bản thu nhỏ dự kiến; Chi tiết ca thi: tab "Mã đề").
import { rowLabel, seatLabel, shortName } from '../lib/seatLayout';
import { variantCodes, variantColor, variantLabel } from '../lib/examMatrix';
import { cx } from './ui';

export interface VariantCell {
  computerId: number;
  name: string;
  code: number;
  row: number | null;
  col: number | null;
}

export function VariantLegend({ count, cells, className }: { count: number; cells: VariantCell[]; className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted', className)}>
      {variantCodes(count).map((code) => (
        <span key={code} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: variantColor(code) }} />
          <span className="text-ink/85">{variantLabel(code)}</span>
          <span className="num">· {cells.filter((c) => c.code === code).length} máy</span>
        </span>
      ))}
    </div>
  );
}

export function VariantSeatMap({
  rows,
  cols,
  count,
  cells,
  compact,
  ariaLabel = 'Sơ đồ chỗ ngồi theo mã đề',
}: {
  rows: number;
  cols: number;
  count: number;
  cells: VariantCell[];
  compact?: boolean;
  ariaLabel?: string;
}) {
  const at = new Map<string, VariantCell>();
  for (const c of cells) if (c.row != null && c.col != null) at.set(`${c.row}:${c.col}`, c);
  const unseated = cells.filter((c) => c.row == null || c.col == null).sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }));
  const size = compact ? 26 : 64;
  return (
    <div>
      <div className="overflow-auto rounded-xl border border-line bg-surface2/40 p-2" role="group" aria-label={ariaLabel}>
        <div className="mb-1 text-center text-2xs uppercase tracking-wide text-muted">Bàn giảng viên</div>
        <div className="inline-grid gap-1" style={{ gridTemplateColumns: `16px repeat(${cols}, ${size}px)` }}>
          {Array.from({ length: rows }, (_, r) => (
            <div key={r} className="contents">
              <span className="self-center text-center text-2xs text-muted">{rowLabel(r)}</span>
              {Array.from({ length: cols }, (_, c) => {
                const cell = at.get(`${r}:${c}`);
                if (!cell) return <span key={c} className="rounded-md border border-dashed border-line/70" style={{ height: compact ? 22 : 44 }} />;
                const color = variantColor(cell.code);
                return (
                  <span
                    key={c}
                    title={`${seatLabel(r, c)} · ${cell.name} · ${variantLabel(cell.code)}`}
                    className="flex flex-col items-center justify-center rounded-md border text-center leading-tight"
                    style={{ height: compact ? 22 : 44, background: `${color}2e`, borderColor: `${color}aa` }}
                  >
                    {!compact && <span className="max-w-full truncate px-1 text-2xs text-ink/85">{shortName(cell.name)}</span>}
                    <span className="num text-2xs font-semibold" style={{ color }}>
                      {cell.code}
                    </span>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <VariantLegend count={count} cells={cells} className="mt-2" />
      {unseated.length > 0 && (
        <div className="mt-1.5 text-2xs text-muted">
          <span className="font-medium text-ink/85">Máy chưa xếp chỗ ({unseated.length}):</span>{' '}
          {unseated.map((c, i) => (
            <span key={c.computerId}>
              {i > 0 && ', '}
              {c.name} <span style={{ color: variantColor(c.code) }}>({c.code})</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
