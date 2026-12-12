// Biểu đồ đường CPU / RAM / Ổ đĩa (SVG vẽ tay, không dùng thư viện) – trang chi tiết máy (v1.3).
import { Activity } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MetricRange } from '../api/types';
import {
  areaPath,
  isolatedIndices,
  keyStep,
  linePath,
  nearestIndex,
  pointLabel,
  scaleLinear,
  tickLabel,
  timeTicks,
  type ChartPoint,
  type SeriesKey,
} from '../lib/chart';
import { cx } from './ui';

export const SERIES: { key: SeriesKey; label: string; color: string }[] = [
  { key: 'cpu', label: 'CPU', color: 'rgb(var(--series-1))' },
  { key: 'ram', label: 'RAM', color: 'rgb(var(--series-2))' },
  { key: 'disk', label: 'Ổ đĩa', color: 'rgb(var(--series-3))' },
];

const PAD = { l: 40, r: 14, t: 12, b: 26 };
// Làm tròn số nguyên (như thẻ máy) – tránh kiểu "0.0%" rườm rà.
const pct = (v: number | null | undefined, digits = 0) => (v == null || !Number.isFinite(v) ? '–' : `${v.toFixed(digits)}%`);

/** Gom ngưỡng theo giá trị (CPU 90 + RAM 90 → 1 nét "CPU, RAM · 90%"), cao xuống thấp. */
function thresholdGroups(t: Partial<Record<SeriesKey, number>> | undefined, hidden: Set<SeriesKey>) {
  const m = new Map<number, string[]>();
  for (const s of SERIES) {
    const v = t?.[s.key];
    if (v == null || hidden.has(s.key)) continue;
    m.set(v, [...(m.get(v) ?? []), s.label]);
  }
  return [...m.entries()].sort((a, b) => b[0] - a[0]).map(([value, labels]) => ({ value, labels }));
}
const Y_TICKS = [0, 25, 50, 75, 100];

export function MetricChart({
  points,
  range,
  bucketSeconds,
  start,
  end,
  live,
  height = 280,
  thresholds,
}: {
  points: ChartPoint[];
  range: MetricRange;
  bucketSeconds: number;
  /** Cửa sổ thời gian hiển thị (epoch ms). */
  start: number;
  end: number;
  /** Đang nhận điểm realtime → chấm nhấp nháy ở điểm cuối. */
  live?: boolean;
  height?: number;
  /** Ngưỡng cảnh báo đang bật (đường nét đứt). */
  thresholds?: Partial<Record<SeriesKey, number>>;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  // id SVG (gradient, clipPath) phải duy nhất trong trang – nhiều biểu đồ cùng lúc không được dùng chung.
  const uid = useId().replace(/:/g, '');
  const [width, setWidth] = useState(800);
  const [hidden, setHidden] = useState<Set<SeriesKey>>(new Set());
  // Giữ THỜI ĐIỂM đang trỏ (không giữ chỉ số mảng): điểm realtime nối thêm / cửa sổ trượt bỏ điểm đầu
  // làm chỉ số dịch đi, tooltip sẽ nhảy sang điểm khác nếu lưu theo chỉ số.
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [kbd, setKbd] = useState(false);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = (w: number) => setWidth(Math.max(320, Math.floor(w)));
    measure(el.clientWidth || 800); // đo ngay để lần vẽ đầu không bị co giãn
    const ro = new ResizeObserver(([e]) => measure(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const iw = width - PAD.l - PAD.r;
  const ih = height - PAD.t - PAD.b;
  const sx = useMemo(() => scaleLinear(start, end, PAD.l, PAD.l + iw), [start, end, iw]);
  const sy = useMemo(() => scaleLinear(0, 100, PAD.t + ih, PAD.t), [ih]);
  const xTicks = useMemo(() => timeTicks(start, end, Math.max(3, Math.floor(iw / 110))), [start, end, iw]);
  const shown = SERIES.filter((s) => !hidden.has(s.key));
  const firstShown = shown[0];

  const hover = useMemo(() => {
    if (hoverX == null || !points.length) return null;
    const i = nearestIndex(points, hoverX);
    return points[i].x === hoverX ? i : null; // điểm đã trượt ra khỏi cửa sổ → bỏ trỏ
  }, [points, hoverX]);
  const hp = hover != null ? points[hover] : null;
  const last = points[points.length - 1];
  const legendValue = (k: SeriesKey) => (hp ?? last)?.[k];

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const rect = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const x = start + ((px - PAD.l) / iw) * (end - start);
    const i = nearestIndex(points, x);
    // Chỉ bắt điểm trong bán kính ~ 40 px để không "dính" vào điểm ở xa khi máy tắt lâu.
    setKbd(false);
    setHoverX(i >= 0 && Math.abs(sx(points[i].x) - px) < 40 ? points[i].x : null);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setHoverX(null);
      return;
    }
    const next = keyStep(e.key, hover, points.length);
    if (next === hover || next == null) return;
    e.preventDefault();
    setKbd(true);
    setHoverX(points[next].x);
  };
  const isolated = useMemo(
    () => shown.map((s) => ({ s, idx: isolatedIndices(points, s.key, bucketSeconds) })),
    [points, bucketSeconds, hidden],
  );

  const toggle = (k: SeriesKey) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else if (n.size < SERIES.length - 1) n.add(k); // luôn giữ ít nhất 1 chuỗi
      return n;
    });

  const tipLeft = hp ? sx(hp.x) : 0;
  const TIP_W = 184;
  const tipX = hp ? Math.max(0, Math.min(width - TIP_W, tipLeft > width - TIP_W - 24 ? tipLeft - TIP_W - 12 : tipLeft + 12)) : 0;
  const summary = last
    ? `${SERIES.map((s) => `${s.label} ${pct(last[s.key])}`).join(', ')} (mới nhất)`
    : 'chưa có dữ liệu';

  return (
    <div>
      {/* Chú giải – bấm để ẩn/hiện chuỗi; giá trị = điểm đang trỏ hoặc điểm mới nhất */}
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Chuỗi dữ liệu">
        {SERIES.map((s) => {
          const off = hidden.has(s.key);
          const v = legendValue(s.key);
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => toggle(s.key)}
              aria-pressed={!off}
              title={off ? `Hiện ${s.label}` : `Ẩn ${s.label}`}
              className={cx(
                'inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-xs font-semibold transition',
                off ? 'border-dashed border-line text-muted/70' : 'border-line bg-surface2/70 text-ink hover:border-line-strong',
              )}
            >
              <span className="h-[3px] w-4 rounded-full" style={{ background: off ? 'rgb(var(--muted) / 0.4)' : s.color }} />
              {s.label}
              <span className="num font-medium text-muted">{off ? '–' : pct(v)}</span>
            </button>
          );
        })}
        {live && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-2xs font-semibold text-ok">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ok" />
            Đang cập nhật trực tiếp
          </span>
        )}
      </div>

      <div
        ref={wrap}
        className="relative w-full select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
        style={{ height }}
        tabIndex={points.length ? 0 : -1}
        onKeyDown={onKey}
        onBlur={() => kbd && setHoverX(null)}
        aria-label={`Biểu đồ CPU, RAM, ổ đĩa theo thời gian: ${summary}. Dùng phím mũi tên để xem từng điểm.`}
      >
        <svg width={width} height={height} className="block overflow-visible" aria-hidden="true">
          <defs>
            {SERIES.map((s) => (
              <linearGradient key={s.key} id={`${uid}-area-${s.key}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </linearGradient>
            ))}
            <clipPath id={`${uid}-clip`}>
              <rect x={PAD.l} y={PAD.t - 4} width={iw} height={ih + 8} />
            </clipPath>
          </defs>

          {/* Lưới ngang + nhãn trục Y */}
          {Y_TICKS.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={PAD.l + iw} y1={sy(v)} y2={sy(v)} stroke="rgb(var(--line))" strokeWidth={1} strokeDasharray={v === 0 ? undefined : '3 4'} />
              <text x={PAD.l - 8} y={sy(v)} dy="0.32em" textAnchor="end" className="num fill-muted text-[10.5px]">
                {v}%
              </text>
            </g>
          ))}
          {/* Nhãn trục X */}
          {xTicks.map((t) => {
            const x = sx(t);
            // Mốc sát mép phải/trái: neo chữ vào trong để không bị cắt.
            const anchor = x > width - 24 ? 'end' : x < PAD.l + 16 ? 'start' : 'middle';
            return (
              <g key={t}>
                <line x1={x} x2={x} y1={PAD.t + ih} y2={PAD.t + ih + 4} stroke="rgb(var(--line-strong))" strokeWidth={1} />
                <text x={x} y={height - 6} textAnchor={anchor} className="num fill-muted text-[10.5px]">
                  {tickLabel(t, range)}
                </text>
              </g>
            );
          })}

          {/* Ngưỡng cảnh báo – các chuỗi cùng ngưỡng gộp 1 nét, nhãn xếp theo thứ tự để không chồng nhau */}
          {thresholdGroups(thresholds, hidden).map((g, i, arr) => {
            const y = sy(g.value);
            const near = i > 0 && Math.abs(sy(arr[i - 1].value) - y) < 14;
            return (
              <g key={`th-${g.value}`}>
                <line x1={PAD.l} x2={PAD.l + iw} y1={y} y2={y} stroke="rgb(var(--crit))" strokeOpacity={0.5} strokeWidth={1} strokeDasharray="6 5" />
                <text x={PAD.l + iw - 4} y={near ? y + 12 : y - 5} textAnchor="end" className="fill-muted text-[11px] font-semibold">
                  Ngưỡng {g.labels.join(', ')} · {g.value}%
                </text>
              </g>
            );
          })}

          <g clipPath={`url(#${uid}-clip)`}>
            {firstShown && points.length > 0 && (
              <path d={areaPath(points, firstShown.key, sx, sy, bucketSeconds, PAD.t + ih)} fill={`url(#${uid}-area-${firstShown.key})`} />
            )}
            {shown.map((s) => (
              <path
                key={s.key}
                d={linePath(points, s.key, sx, sy, bucketSeconds)}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {/* Điểm lẻ (1 bucket kẹp giữa 2 khoảng trống / null, hoặc chỉ có 1 điểm) vẫn phải thấy được */}
            {isolated.map(({ s, idx }) =>
              idx.map((i) => <circle key={`${s.key}-${points[i].x}`} cx={sx(points[i].x)} cy={sy(points[i][s.key])} r={2.5} fill={s.color} />),
            )}
          </g>

          {live && last && !hp && (
            <g>
              {shown.filter((s) => Number.isFinite(last[s.key])).map((s) => (
                <circle key={s.key} cx={sx(last.x)} cy={sy(last[s.key])} r={4} fill={s.color} stroke="rgb(var(--surface))" strokeWidth={2} />
              ))}
            </g>
          )}

          {hp && (
            <g pointerEvents="none">
              <line x1={sx(hp.x)} x2={sx(hp.x)} y1={PAD.t} y2={PAD.t + ih} stroke="rgb(var(--muted))" strokeOpacity={0.6} strokeWidth={1} />
              {shown.filter((s) => Number.isFinite(hp[s.key])).map((s) => (
                <circle key={s.key} cx={sx(hp.x)} cy={sy(hp[s.key])} r={4.5} fill={s.color} stroke="rgb(var(--surface))" strokeWidth={2} />
              ))}
            </g>
          )}

          {/* Vùng bắt chuột lớn hơn nét vẽ */}
          <rect x={PAD.l} y={PAD.t} width={iw} height={ih} fill="transparent" onMouseMove={onMove} onMouseLeave={() => !kbd && setHoverX(null)} />
        </svg>

        {!points.length && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center" style={{ paddingLeft: PAD.l }}>
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface2 text-muted">
              <Activity className="h-5 w-5" />
            </span>
            <div className="text-sm font-semibold">Chưa có dữ liệu trong khoảng này</div>
            <div className="max-w-xs text-xs text-muted">Máy trạm ghi chỉ số mỗi 30 giây khi đang kết nối với máy chủ.{range !== '7d' && ' Thử chọn khoảng thời gian dài hơn.'}</div>
          </div>
        )}

        {hp && (
          <div
            className="card pointer-events-none absolute top-2 z-10 px-3 py-2.5 text-xs shadow-pop"
            style={{ left: tipX, width: TIP_W }}
            role="status"
            aria-live="polite"
          >
            <div className="num mb-1.5 font-semibold text-ink">{pointLabel(hp.x, range)}</div>
            <div className="space-y-1">
              {shown.map((s) => (
                <div key={s.key} className="flex items-center gap-2">
                  <span className="h-[3px] w-3 rounded-full" style={{ background: s.color }} />
                  <span className="text-muted">{s.label}</span>
                  <span className="num ml-auto font-semibold text-ink">{pct(hp[s.key])}</span>
                </div>
              ))}
            </div>
            {bucketSeconds > 30 && (shown.some((s) => s.key === 'cpu') || shown.some((s) => s.key === 'ram')) && (
              <div className="num mt-1.5 border-t border-line pt-1.5 text-2xs text-muted">
                Cao nhất: CPU {pct(hp.cpuMax)} · RAM {pct(hp.ramMax)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
