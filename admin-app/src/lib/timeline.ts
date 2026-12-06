// v1.12 (docs/03 Mục 17.2, docs/06 Mục 10): dựng thanh "Dòng thời gian" 1 máy từ dữ liệu REST (hàm thuần, có test).
// Thanh ngang: đoạn màu theo ứng dụng, đoạn rảnh (IDLE_START → IDLE_END) tô xám đè lên, chỗ không có dữ liệu
// (máy tắt / mất kết nối) để trống.
import type { ActivitySeverity, ActivityType, AppUsageSegment, TimelineEvent } from '../api/types';
import { friendlyAppName } from './appNames';

export interface BarSegment {
  kind: 'app' | 'idle';
  start: number;
  end: number;
  /** Chỉ có với kind = 'app'. */
  process?: string;
  title?: string | null;
}

/** Hai đoạn cùng ứng dụng cách nhau ≤ 10 s (chuyển cửa sổ thoáng qua) được gộp làm một. */
export const MERGE_GAP_MS = 10_000;

/** Server trả LocalDateTime không múi giờ → hiểu theo giờ máy (như các trang khác). NaN khi lỗi. */
export function parseTs(s: string | null | undefined): number {
  if (!s) return NaN;
  return new Date(s).getTime();
}

type Range = [number, number];

/** Gộp các khoảng chồng / chạm nhau (đã cắt trong [from, to]). */
function normalize(list: Range[], from: number, to: number): Range[] {
  const r = list
    .map(([a, b]): Range => [Math.max(a, from), Math.min(b, to)])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: Range[] = [];
  for (const x of r) {
    const last = out[out.length - 1];
    if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]);
    else out.push([x[0], x[1]]);
  }
  return out;
}

/**
 * Khoảng rảnh từ sự kiện IDLE_START / IDLE_END (cũ → mới). IDLE_END không có START trước (rảnh từ trước `from`)
 * → tính từ `from`; START chưa kết thúc → tới OFFLINE kế tiếp hoặc `to`.
 */
export function idleIntervals(events: readonly TimelineEvent[], from: number, to: number): Range[] {
  const sorted = events
    .map((e) => ({ e, t: parseTs(e.at) }))
    .filter((x) => Number.isFinite(x.t))
    .sort((a, b) => a.t - b.t);
  const out: Range[] = [];
  let open: number | null = null;
  let seenIdle = false;
  for (const { e, t } of sorted) {
    if (e.type === 'IDLE_START') {
      if (open == null) open = t;
      seenIdle = true;
    } else if (e.type === 'IDLE_END') {
      if (open != null) out.push([open, t]);
      else if (!seenIdle) out.push([from, t]);
      open = null;
      seenIdle = true;
    } else if (e.type === 'OFFLINE' || e.type === 'ONLINE') {
      if (open != null) out.push([open, t]);
      open = null;
      seenIdle = true; // sau khi máy kết nối lại, IDLE_END lẻ không kéo ngược về đầu khoảng
    }
  }
  if (open != null) out.push([open, to]);
  return normalize(out, from, to);
}

/** Đoạn ứng dụng: cắt theo khoảng, bỏ phần chồng lên đoạn trước, gộp đoạn liền nhau cùng ứng dụng. */
export function appSegments(apps: readonly AppUsageSegment[], from: number, to: number, mergeGapMs = MERGE_GAP_MS): BarSegment[] {
  const list = apps
    .map((a) => ({ a, s: Math.max(parseTs(a.startedAt), from), e: Math.min(parseTs(a.endedAt), to) }))
    .filter((x) => Number.isFinite(x.s) && Number.isFinite(x.e) && x.e > x.s)
    .sort((x, y) => x.s - y.s);
  const out: BarSegment[] = [];
  for (const { a, s, e } of list) {
    const last = out[out.length - 1];
    const start = last ? Math.max(s, last.end) : s;
    if (e <= start) continue;
    if (last && last.process?.toLowerCase() === a.process.toLowerCase() && start - last.end <= mergeGapMs) {
      last.end = e;
      continue;
    }
    out.push({ kind: 'app', start, end: e, process: a.process, title: a.title });
  }
  return out;
}

/** Bỏ các khoảng `cut` khỏi 1 đoạn (trả về các mảnh còn lại). */
function subtract(seg: BarSegment, cut: readonly Range[]): BarSegment[] {
  let pieces: BarSegment[] = [seg];
  for (const [a, b] of cut) {
    if (b <= seg.start || a >= seg.end) continue;
    const next: BarSegment[] = [];
    for (const p of pieces) {
      if (b <= p.start || a >= p.end) next.push(p);
      else {
        if (a > p.start) next.push({ ...p, end: a });
        if (b < p.end) next.push({ ...p, start: b });
      }
    }
    pieces = next;
  }
  return pieces;
}

export interface TimelineBar {
  from: number;
  to: number;
  segments: BarSegment[];
}

/** Khung tự thu: lùi 5 phút trước hoạt động đầu tiên, khung tối thiểu 15 phút. */
export const FIT_PAD_MS = 5 * 60_000;
export const MIN_SPAN_MS = 15 * 60_000;

/** Thời điểm hoạt động sớm nhất (sự kiện hoặc đoạn ứng dụng); NaN nếu không có. */
export function firstActivity(tl: { apps: readonly AppUsageSegment[]; events: readonly TimelineEvent[] }): number {
  let first = Number.POSITIVE_INFINITY;
  for (const e of tl.events) { const t = parseTs(e.at); if (Number.isFinite(t) && t < first) first = t; }
  for (const a of tl.apps) { const t = parseTs(a.startedAt); if (Number.isFinite(t) && t < first) first = t; }
  return Number.isFinite(first) ? first : Number.NaN;
}

/**
 * Dựng thanh: `to` không vượt quá `now` (buổi đang mở / hôm nay). Đoạn rảnh đè lên đoạn ứng dụng.
 * Kết quả sắp theo thời gian, không chồng nhau.
 */
export function buildTimelineBar(
  tl: { from: string; to: string; apps: readonly AppUsageSegment[]; events: readonly TimelineEvent[] },
  now = Date.now(),
  fitToActivity = false,
): TimelineBar {
  let from = parseTs(tl.from);
  let to = Math.min(parseTs(tl.to), now);
  if (!Number.isFinite(from)) return { from: now, to: now, segments: [] };
  // "Hôm nay": thu khung về lúc có hoạt động đầu tiên (lùi 5 phút) – vẽ từ 00:00 thì 1 buổi sáng chỉ là 1 vạch mảnh
  if (fitToActivity) {
    const first = firstActivity(tl);
    if (Number.isFinite(first)) from = Math.max(from, first - FIT_PAD_MS);
    if (Number.isFinite(to) && to - from < MIN_SPAN_MS) from = Math.max(parseTs(tl.from), to - MIN_SPAN_MS);
  }
  if (!Number.isFinite(to) || to < from) to = from;
  const idle = idleIntervals(tl.events, from, to);
  const apps = appSegments(tl.apps, from, to).flatMap((s) => subtract(s, idle));
  const segments = [...apps, ...idle.map(([a, b]): BarSegment => ({ kind: 'idle', start: a, end: b }))].sort((x, y) => x.start - y.start);
  return { from, to, segments };
}

/** Vị trí đoạn trên thanh (% trái / rộng). */
export function segmentBox(seg: { start: number; end: number }, bar: { from: number; to: number }): { left: number; width: number } {
  const span = bar.to - bar.from;
  if (span <= 0) return { left: 0, width: 0 };
  return { left: ((seg.start - bar.from) / span) * 100, width: ((seg.end - seg.start) / span) * 100 };
}

// ---- Màu & chú thích ----
/** Bảng màu đủ phân biệt ở cả giao diện sáng / tối. */
export const APP_PALETTE = ['#4f7cff', '#22b07d', '#f59e0b', '#e5568a', '#8b5cf6', '#06b6d4', '#ef6c3a', '#84cc16'] as const;
export const OTHER_APP_COLOR = '#94a3b8';
export const IDLE_COLOR = '#6b7280';

export interface LegendItem {
  key: string;
  name: string;
  seconds: number;
  color: string;
}

/**
 * Tổng thời gian theo ứng dụng trên thanh (đã trừ rảnh), nhiều nhất trước; `max` ứng dụng đầu có màu riêng,
 * còn lại gộp "Khác". `colors` ánh xạ tên tiến trình (chữ thường) → màu để tô thanh.
 */
export function buildLegend(segments: readonly BarSegment[], max: number = APP_PALETTE.length): { items: LegendItem[]; idleSeconds: number; colorOf: (process: string) => string } {
  const totals = new Map<string, { process: string; ms: number }>();
  let idleMs = 0;
  for (const s of segments) {
    if (s.kind === 'idle') {
      idleMs += s.end - s.start;
      continue;
    }
    const k = (s.process ?? '').toLowerCase();
    const t = totals.get(k) ?? { process: s.process ?? '', ms: 0 };
    t.ms += s.end - s.start;
    totals.set(k, t);
  }
  const ranked = [...totals.entries()].sort((a, b) => b[1].ms - a[1].ms || a[0].localeCompare(b[0]));
  const colors = new Map<string, string>();
  const items: LegendItem[] = [];
  let otherMs = 0;
  ranked.forEach(([k, v], i) => {
    if (i < max) {
      const color = APP_PALETTE[i % APP_PALETTE.length];
      colors.set(k, color);
      items.push({ key: k, name: friendlyAppName(v.process), seconds: Math.round(v.ms / 1000), color });
    } else otherMs += v.ms;
  });
  if (otherMs > 0) items.push({ key: '__other', name: 'Khác', seconds: Math.round(otherMs / 1000), color: OTHER_APP_COLOR });
  return { items, idleSeconds: Math.round(idleMs / 1000), colorOf: (p) => colors.get(p.toLowerCase()) ?? OTHER_APP_COLOR };
}

/** Vạch chia trục thời gian: bước tròn (15 phút … 6 giờ) sao cho ≤ `maxTicks` vạch. */
export function timeTicks(from: number, to: number, maxTicks = 8): number[] {
  const span = to - from;
  if (!(span > 0)) return [];
  const steps = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720].map((m) => m * 60_000);
  const step = steps.find((s) => span / s <= maxTicks) ?? steps[steps.length - 1];
  const d = new Date(from);
  d.setSeconds(0, 0);
  // làm tròn lên theo bước, tính từ nửa đêm theo giờ máy
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  let t = midnight + Math.ceil((from - midnight) / step) * step;
  const out: number[] = [];
  for (; t <= to && out.length < 50; t += step) out.push(t);
  return out;
}

// ---- Sự kiện ----
export type EventTone = 'ok' | 'warn' | 'crit' | 'info' | 'accent' | 'muted';

export const EVENT_LABEL: Record<ActivityType, string> = {
  ONLINE: 'Máy trực tuyến',
  OFFLINE: 'Máy ngoại tuyến',
  IDLE_START: 'Bắt đầu rảnh (không thao tác)',
  IDLE_END: 'Thao tác trở lại',
  USB_IN: 'Cắm thiết bị USB',
  USB_OUT: 'Rút thiết bị USB',
  LOCK: 'Khóa màn hình',
  UNLOCK: 'Mở khóa màn hình',
  REMOTE_START: 'Bắt đầu điều khiển từ xa',
  REMOTE_STOP: 'Kết thúc điều khiển từ xa',
  EXAM_START: 'Bắt đầu làm bài',
  EXAM_SUBMIT: 'Nộp bài',
  VIOLATION: 'Vi phạm',
  APP_BLOCKED: 'Bị chặn ứng dụng',
  HAND_RAISE: 'Giơ tay',
  MESSAGE: 'Gửi tin nhắn',
};

const BASE_TONE: Record<ActivityType, EventTone> = {
  ONLINE: 'ok',
  OFFLINE: 'muted',
  IDLE_START: 'muted',
  IDLE_END: 'muted',
  USB_IN: 'info',
  USB_OUT: 'muted',
  LOCK: 'warn',
  UNLOCK: 'ok',
  REMOTE_START: 'accent',
  REMOTE_STOP: 'accent',
  EXAM_START: 'info',
  EXAM_SUBMIT: 'info',
  VIOLATION: 'crit',
  APP_BLOCKED: 'warn',
  HAND_RAISE: 'warn',
  MESSAGE: 'info',
};

/** Màu sự kiện: CRIT → đỏ, WARN → vàng, INFO → màu riêng theo loại. */
export function eventTone(e: { type: string; severity: ActivitySeverity | string }): EventTone {
  if (e.severity === 'CRIT') return 'crit';
  if (e.severity === 'WARN') return 'warn';
  return BASE_TONE[e.type as ActivityType] ?? 'muted';
}

export function eventLabel(type: string): string {
  return EVENT_LABEL[type as ActivityType] ?? type;
}
