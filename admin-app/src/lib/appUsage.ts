// v1.13 (docs/03 Mục 18.5, docs/06 Mục 11): thời gian dùng ứng dụng trong buổi – thanh ngang, nhãn chính sách,
// sheet Excel "Ứng dụng". Hàm thuần, có test.
import type { AppUsage, AppUsageApp, AppUsagePolicy } from '../api/types';
import { friendlyAppName } from './appNames';
import type { CellValue, SheetSpec } from './reportXlsx';

export const APP_USAGE_SHEET = 'Ứng dụng';
export const POLICY_LABEL: Record<AppUsagePolicy, string> = { BLOCKED: 'Bị chặn', ALLOWED: 'Được phép', NONE: '' };

/** "45 giây" / "12 phút" / "1 giờ 05 phút" – làm tròn tới phút khi ≥ 1 phút. */
export function fmtUsage(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} giây`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} phút`;
  return `${Math.floor(m / 60)} giờ ${String(m % 60).padStart(2, '0')} phút`;
}

export interface UsageBar {
  process: string;
  name: string;
  seconds: number;
  /** Độ dài thanh 0..100 so với ứng dụng dùng nhiều nhất. */
  pct: number;
  /** Phần trăm trên tổng thời gian của phòng (0..100, 1 chữ số thập phân). */
  share: number;
  computers: number | null;
  blocked: boolean;
}

/** Thanh ngang top ứng dụng (sắp giảm dần theo thời gian, tối đa `max`). */
export function usageBars(apps: AppUsageApp[], totalSeconds?: number | null, max = 15): UsageBar[] {
  const list = [...apps].filter((a) => a.seconds > 0).sort((a, b) => b.seconds - a.seconds).slice(0, max);
  const top = list[0]?.seconds ?? 0;
  const total = totalSeconds && totalSeconds > 0 ? totalSeconds : list.reduce((a, b) => a + b.seconds, 0);
  return list.map((a) => ({
    process: a.process,
    name: friendlyAppName(a.process),
    seconds: a.seconds,
    pct: top ? Math.max(1, Math.round((a.seconds / top) * 100)) : 0,
    share: total ? Math.round((a.seconds / total) * 1000) / 10 : 0,
    computers: a.computers ?? null,
    blocked: a.policy === 'BLOCKED',
  }));
}

/** Dòng ngắn cho thẻ tổng quan: "VS Code 3 giờ 10 phút · Chrome 45 phút". */
export function topAppsLine(apps: AppUsageApp[] | null | undefined, n = 3): string {
  return [...(apps ?? [])]
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, n)
    .map((a) => `${friendlyAppName(a.process)} ${fmtUsage(a.seconds)}`)
    .join(' · ');
}

/** Ứng dụng của 1 máy dạng chữ: "VS Code 52 phút, Chrome 20 phút". */
export function computerAppsText(apps: { process: string; seconds: number }[], n = 5): string {
  return [...apps]
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, n)
    .map((a) => `${friendlyAppName(a.process)} ${fmtUsage(a.seconds)}`)
    .join(', ');
}

const minutes = (s: number) => Math.round((s / 60) * 10) / 10;

/** Sheet "Ứng dụng": phần cả phòng rồi phần từng máy. */
export function appUsageSheet(u: AppUsage): SheetSpec {
  const rows: CellValue[][] = [];
  for (const a of [...u.apps].sort((x, y) => y.seconds - x.seconds)) {
    rows.push(['Cả phòng', '', friendlyAppName(a.process), a.process, minutes(a.seconds), a.computers ?? null, a.policy ? POLICY_LABEL[a.policy] ?? a.policy : '']);
  }
  for (const c of u.computers) {
    for (const a of [...c.apps].sort((x, y) => y.seconds - x.seconds)) {
      rows.push(['Theo máy', c.computerName, friendlyAppName(a.process), a.process, minutes(a.seconds), null, '']);
    }
  }
  return {
    name: APP_USAGE_SHEET,
    headers: ['Phạm vi', 'Máy', 'Ứng dụng', 'Tiến trình', 'Thời gian (phút)', 'Số máy dùng', 'Chính sách hiện tại'],
    widths: [12, 18, 24, 24, 14, 12, 16],
    dateCols: [],
    rows,
  };
}
