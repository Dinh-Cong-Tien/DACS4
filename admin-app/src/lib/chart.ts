// Hàm thuần cho biểu đồ chỉ số (trang chi tiết máy, v1.3): thang đo, gom bucket, chia đoạn, tick thời gian.
// Không dùng thư viện biểu đồ – SVG vẽ tay trong components/MetricChart.tsx.
import type { MetricPoint, MetricRange } from '../api/types';

export const RANGE_SPEC: Record<MetricRange, { label: string; ms: number; bucketSeconds: number }> = {
  '1h': { label: '1 giờ', ms: 3_600_000, bucketSeconds: 30 },
  '6h': { label: '6 giờ', ms: 6 * 3_600_000, bucketSeconds: 120 },
  '24h': { label: '24 giờ', ms: 24 * 3_600_000, bucketSeconds: 300 },
  '7d': { label: '7 ngày', ms: 7 * 24 * 3_600_000, bucketSeconds: 1800 },
};

/**
 * 1 điểm đã quy đổi thời gian ra epoch ms; `n` = số mẫu đã gộp (để cộng dồn điểm realtime).
 * Giá trị Server trả `null` (bucket thiếu chỉ số đó) được lưu là NaN → nét vẽ ngắt tại đó.
 */
export interface ChartPoint {
  x: number;
  cpu: number;
  ram: number;
  disk: number;
  cpuMax: number;
  ramMax: number;
  n: number;
}

export type SeriesKey = 'cpu' | 'ram' | 'disk';

/** Server trả ISO không múi giờ (giờ địa phương của Server = giờ phòng máy) → `new Date` hiểu là giờ địa phương. */
export function parseTime(iso: string): number {
  return new Date(iso).getTime();
}

const num = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

export function toChartPoints(points: MetricPoint[]): ChartPoint[] {
  return points
    .map((p) => ({
      x: parseTime(p.t),
      cpu: num(p.cpu),
      ram: num(p.ram),
      disk: num(p.disk),
      cpuMax: Number.isFinite(num(p.cpuMax)) ? num(p.cpuMax) : num(p.cpu),
      ramMax: Number.isFinite(num(p.ramMax)) ? num(p.ramMax) : num(p.ram),
      n: 1,
    }))
    .filter((p) => Number.isFinite(p.x) && (Number.isFinite(p.cpu) || Number.isFinite(p.ram) || Number.isFinite(p.disk)))
    .sort((a, b) => a.x - b.x);
}

/** Đầu bucket chứa thời điểm `ms` (căn theo epoch, như `date_bin`). */
export function bucketStart(ms: number, bucketSeconds: number): number {
  const b = bucketSeconds * 1000;
  return Math.floor(ms / b) * b;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
/** Trung bình cộng dồn; giá trị cũ thiếu (NaN) → lấy mẫu mới. */
const avgIn = (a: number, n: number, b: number) => (Number.isFinite(a) ? round1((a * n + b) / (n + 1)) : b);
const maxIn = (a: number, b: number) => (Number.isFinite(a) ? Math.max(a, b) : b);

/**
 * Thêm 1 mẫu realtime (STOMP metrics, ~2 s/lần) vào chuỗi: cùng bucket với điểm cuối → cộng dồn trung bình,
 * bucket mới → thêm điểm. Bỏ điểm cũ hơn cửa sổ `windowMs` tính tới `ms`. Không sửa mảng đầu vào.
 */
export function appendSample(
  points: ChartPoint[],
  sample: { ms: number; cpu: number; ram: number; disk: number },
  bucketSeconds: number,
  windowMs: number,
): ChartPoint[] {
  const x = bucketStart(sample.ms, bucketSeconds);
  const last = points[points.length - 1];
  let next: ChartPoint[];
  if (last && last.x === x) {
    next = points.slice(0, -1);
    next.push({
      x,
      cpu: avgIn(last.cpu, last.n, sample.cpu),
      ram: avgIn(last.ram, last.n, sample.ram),
      disk: avgIn(last.disk, last.n, sample.disk),
      cpuMax: maxIn(last.cpuMax, sample.cpu),
      ramMax: maxIn(last.ramMax, sample.ram),
      n: last.n + 1,
    });
  } else if (last && last.x > x) {
    return points; // mẫu đến muộn hơn điểm cuối → bỏ qua
  } else {
    next = [...points, { x, cpu: sample.cpu, ram: sample.ram, disk: sample.disk, cpuMax: sample.cpu, ramMax: sample.ram, n: 1 }];
  }
  const from = sample.ms - windowMs;
  let i = 0;
  while (i < next.length && next[i].x < from) i++;
  return i ? next.slice(i) : next;
}

/** Thang tuyến tính [d0,d1] → [r0,r1]; miền rỗng thì trả giữa khoảng. */
export function scaleLinear(d0: number, d1: number, r0: number, r1: number) {
  const span = d1 - d0;
  return (v: number) => (span === 0 ? (r0 + r1) / 2 : r0 + ((v - d0) / span) * (r1 - r0));
}

/**
 * Đường SVG cho 1 chuỗi; bucket trống (máy tắt) bị Server lược bỏ → khoảng cách > 2,5 bucket thì ngắt nét
 * thay vì nối thẳng qua khoảng mất dữ liệu.
 */
export function linePath(
  points: ChartPoint[],
  key: SeriesKey,
  sx: (v: number) => number,
  sy: (v: number) => number,
  bucketSeconds: number,
): string {
  const gap = bucketSeconds * 1000 * 2.5;
  let d = '';
  let prev: number | null = null;
  for (const p of points) {
    if (!Number.isFinite(p[key])) {
      prev = null;
      continue;
    }
    const cmd = prev == null || p.x - prev > gap ? 'M' : 'L';
    d += `${cmd}${sx(p.x).toFixed(1)},${sy(p[key]).toFixed(1)}`;
    prev = p.x;
  }
  return d;
}

/** Vùng tô dưới đường (cùng quy tắc ngắt nét), khép về đáy `y0`. */
export function areaPath(
  points: ChartPoint[],
  key: SeriesKey,
  sx: (v: number) => number,
  sy: (v: number) => number,
  bucketSeconds: number,
  y0: number,
): string {
  const gap = bucketSeconds * 1000 * 2.5;
  const segs: ChartPoint[][] = [];
  let broken = true;
  for (const p of points) {
    if (!Number.isFinite(p[key])) {
      broken = true;
      continue;
    }
    const cur = segs[segs.length - 1];
    if (broken || !cur || p.x - cur[cur.length - 1].x > gap) segs.push([p]);
    else cur.push(p);
    broken = false;
  }
  return segs
    .map((s) => {
      const top = s.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p[key]).toFixed(1)}`).join('');
      return `${top}L${sx(s[s.length - 1].x).toFixed(1)},${y0}L${sx(s[0].x).toFixed(1)},${y0}Z`;
    })
    .join('');
}

/** Chỉ số điểm có `x` gần nhất (mảng đã sắp tăng dần); rỗng → -1. */
export function nearestIndex(points: { x: number }[], x: number): number {
  if (!points.length) return -1;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x < x) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(points[lo - 1].x - x) <= Math.abs(points[lo].x - x)) return lo - 1;
  return lo;
}

const STEPS_MS = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440].map((m) => m * 60_000);

/** Mốc trục thời gian "tròn" (theo giờ địa phương) trong [start,end], tối đa `max` mốc. */
export function timeTicks(start: number, end: number, max = 6): number[] {
  if (!(end > start) || max < 1) return [];
  const step = STEPS_MS.find((s) => (end - start) / s <= max) ?? Math.ceil((end - start) / max / 86_400_000) * 86_400_000;
  // căn theo giờ địa phương: bù độ lệch múi giờ để mốc rơi vào hh:00, hh:30, 00:00...
  const tz = new Date(start).getTimezoneOffset() * 60_000;
  let t = Math.ceil((start - tz) / step) * step + tz;
  const out: number[] = [];
  while (t <= end) {
    out.push(t);
    t += step;
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Nhãn mốc trục X: 7 ngày → dd/MM; còn lại → HH:mm, riêng mốc nửa đêm hiện ngày (dd/MM) để thấy chỗ sang ngày mới. */
export function tickLabel(ms: number, range: MetricRange): string {
  const d = new Date(ms);
  const day = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  if (range === '7d' || (d.getHours() === 0 && d.getMinutes() === 0)) return day;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Chỉ số các điểm "lẻ" của 1 chuỗi: có giá trị nhưng cả 2 bên đều bị ngắt nét (khoảng trống / null)
 * → `linePath` chỉ sinh 1 lệnh M nên không thấy gì; MetricChart vẽ chấm tròn cho các điểm này.
 */
export function isolatedIndices(points: ChartPoint[], key: SeriesKey, bucketSeconds: number): number[] {
  const gap = bucketSeconds * 1000 * 2.5;
  const joined = (a: ChartPoint | undefined, b: ChartPoint | undefined) =>
    !!a && !!b && Number.isFinite(a[key]) && Number.isFinite(b[key]) && Math.abs(b.x - a.x) <= gap;
  const out: number[] = [];
  points.forEach((p, i) => {
    if (Number.isFinite(p[key]) && !joined(points[i - 1], p) && !joined(p, points[i + 1])) out.push(i);
  });
  return out;
}

/** Bước di chuyển con trỏ bằng bàn phím trên biểu đồ: ←/→ 1 điểm, PageUp/PageDown 10 điểm, Home/End đầu/cuối. */
export function keyStep(key: string, index: number | null, length: number): number | null {
  if (!length) return null;
  const last = length - 1;
  const cur = index ?? last;
  switch (key) {
    case 'ArrowLeft':
      return index == null ? last : Math.max(0, cur - 1);
    case 'ArrowRight':
      return index == null ? last : Math.min(last, cur + 1);
    case 'PageUp':
      return Math.max(0, cur - 10);
    case 'PageDown':
      return Math.min(last, cur + 10);
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return index;
  }
}

/** Nhãn thời gian trong tooltip (có ngày khi xem 24h/7 ngày). */
export function pointLabel(ms: number, range: MetricRange): string {
  const d = new Date(ms);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return range === '1h' || range === '6h' ? `${hm}:${pad(d.getSeconds())}` : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hm}`;
}

/** Trung bình & đỉnh của 1 chuỗi trong cửa sổ đang xem (thẻ tóm tắt cạnh biểu đồ). */
export function seriesStats(points: ChartPoint[], key: SeriesKey): { avg: number | null; max: number | null } {
  let sum = 0;
  let cnt = 0;
  let max = -Infinity;
  for (const p of points) {
    if (!Number.isFinite(p[key])) continue;
    sum += p[key];
    cnt++;
    const peak = key === 'cpu' ? p.cpuMax : key === 'ram' ? p.ramMax : p.disk;
    max = Math.max(max, Number.isFinite(peak) ? peak : p[key]);
  }
  return cnt ? { avg: round1(sum / cnt), max: round1(max) } : { avg: null, max: null };
}
