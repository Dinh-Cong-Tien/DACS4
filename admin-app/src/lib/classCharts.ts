// v1.13 (docs/03 Mục 18.4, docs/06 Mục 11 – tab "Thống kê" của lớp): dựng số liệu biểu đồ (SVG tự vẽ, không thư viện).
// Hàm thuần, có test.
import type { ClassAttendance, ClassStatsSession } from '../api/types';
import { AT_RISK_RATE, shortDate } from './classAttendance';

export interface Bar {
  key: string;
  /** Nhãn trục X ngắn ("20/11" / tên bài rút gọn). */
  label: string;
  /** Chú thích đầy đủ khi rê chuột. */
  title: string;
  /** null = không có số liệu (không vẽ cột). */
  value: number | null;
  tone: 'ok' | 'warn' | 'crit' | 'accent' | 'muted';
}

/** Ngưỡng chuyên cần (%) – đường kẻ ngang trên biểu đồ tỉ lệ. */
export const RATE_THRESHOLD_PCT = AT_RISK_RATE * 100;

/** Cột tỉ lệ chuyên cần theo buổi (%); dưới ngưỡng 80 % → vàng. */
export function attendanceRateBars(sessions: ClassStatsSession[]): Bar[] {
  return sessions.map((s) => {
    const v = s.rate == null ? null : Math.round(s.rate * 1000) / 10;
    return {
      key: String(s.id),
      label: shortDate(s.startedAt),
      title: `${s.title} (${shortDate(s.startedAt)}): ${v == null ? 'chưa có số liệu' : `${v}%`} · có mặt ${s.present}, trễ ${s.late}, vắng ${s.absent}, có phép ${s.excused} / ${s.rosterTotal}`,
      value: v,
      tone: v == null ? 'muted' : v < RATE_THRESHOLD_PCT ? 'warn' : 'ok',
    };
  });
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Cột điểm TB từng bài kiểm tra (thang 10), mỗi bài 1 cột theo thứ tự buổi; bài lặp ở nhiều buổi → lấy lần đầu. */
export function examScoreBars(sessions: ClassStatsSession[]): Bar[] {
  const seen = new Set<number>();
  const out: Bar[] = [];
  for (const s of sessions) {
    for (const e of s.exams ?? []) {
      if (seen.has(e.examId)) continue;
      seen.add(e.examId);
      const v = e.avgScore == null ? null : Math.round(e.avgScore * 100) / 100;
      out.push({
        key: String(e.examId),
        label: clip(e.title, 14),
        title: `${e.title} (${shortDate(s.startedAt)}): ${v == null ? 'chưa có bài nộp' : `điểm TB ${v}`} · ${e.submissions} bài nộp`,
        value: v,
        tone: v == null ? 'muted' : v < 5 ? 'crit' : v < 6.5 ? 'warn' : 'accent',
      });
    }
  }
  return out;
}

export const EVENT_SERIES = [
  { key: 'violations', label: 'Vi phạm', color: 'rgb(var(--crit))' },
  { key: 'appBlocks', label: 'Ứng dụng bị chặn', color: 'rgb(var(--warn))' },
  { key: 'handRaises', label: 'Giơ tay', color: 'rgb(var(--info))' },
  { key: 'studentMessages', label: 'Tin nhắn', color: 'rgb(var(--accent))' },
] as const;
export type EventKey = (typeof EVENT_SERIES)[number]['key'];

export interface StackedBar {
  key: string;
  label: string;
  title: string;
  segments: { key: EventKey; value: number }[];
  total: number;
}

/** Cột chồng sự kiện theo buổi (vi phạm, ứng dụng bị chặn, giơ tay, tin nhắn). */
export function eventStacks(sessions: ClassStatsSession[]): StackedBar[] {
  return sessions.map((s) => {
    const segments = EVENT_SERIES.map((x) => ({ key: x.key, value: Math.max(0, Number(s[x.key]) || 0) }));
    const total = segments.reduce((a, b) => a + b.value, 0);
    return {
      key: String(s.id),
      label: shortDate(s.startedAt),
      title: `${s.title} (${shortDate(s.startedAt)}): ${EVENT_SERIES.map((x, i) => `${x.label} ${segments[i].value}`).join(', ')}`,
      segments,
      total,
    };
  });
}

/** Giá trị trục Y "đẹp" ≥ v (1, 2, 5 × 10^n); v ≤ 0 → 1. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Các mốc trục Y: 0 → max, `n` khoảng. */
export function ticks(max: number, n = 4): number[] {
  return Array.from({ length: n + 1 }, (_, i) => Math.round(((max * i) / n) * 100) / 100);
}

/** Thẻ tổng: số buổi, tỉ lệ TB (từ 18.1 nếu có, không thì trung bình các buổi), số người cần chú ý. */
export function statsSummary(sessions: ClassStatsSession[], attendance?: ClassAttendance | null) {
  const rates = sessions.map((s) => s.rate).filter((r): r is number => r != null);
  const avgRate = attendance?.summary?.avgRate ?? (rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null);
  const events = eventStacks(sessions).reduce((a, b) => a + b.total, 0);
  return { sessions: sessions.length, avgRate, atRisk: attendance?.summary?.atRisk ?? null, events };
}
