import type { ProcessInfo } from '../api/types';

// v1.7 – Task Manager từ xa: sắp xếp / lọc / tổng hợp (hàm thuần, có test).

export type ProcessSort = 'memory' | 'cpu' | 'name';

/** Sắp xếp: RAM / CPU giảm dần (CPU thiếu coi như -1), tên tăng dần; cùng giá trị → PID tăng dần. */
export function sortProcesses(rows: readonly ProcessInfo[], by: ProcessSort): ProcessInfo[] {
  const out = [...rows];
  out.sort((a, b) => {
    const d =
      by === 'memory'
        ? b.memoryMb - a.memoryMb
        : by === 'cpu'
          ? (b.cpuPercent ?? -1) - (a.cpuPercent ?? -1)
          : a.processName.localeCompare(b.processName, 'vi', { sensitivity: 'base' });
    return d || a.pid - b.pid;
  });
  return out;
}

/** Lọc theo tên tiến trình, tiêu đề cửa sổ hoặc PID (không phân biệt hoa thường). */
export function filterProcesses(rows: readonly ProcessInfo[], query: string): ProcessInfo[] {
  const f = query.trim().toLowerCase();
  if (!f) return [...rows];
  return rows.filter((r) => r.processName.toLowerCase().includes(f) || String(r.pid).includes(f) || (r.windowTitle ?? '').toLowerCase().includes(f));
}

/** Tổng RAM, tổng CPU (chỉ các dòng có số đo), có dữ liệu CPU không (Agent ≥ v1.7). */
export function processTotals(rows: readonly ProcessInfo[]) {
  const withCpu = rows.filter((r) => r.cpuPercent != null);
  return {
    memoryMb: rows.reduce((a, r) => a + r.memoryMb, 0),
    cpuPercent: Math.round(withCpu.reduce((a, r) => a + (r.cpuPercent ?? 0), 0) * 10) / 10,
    hasCpu: withCpu.length > 0,
  };
}

/** Tông màu % CPU (≥ 50 đỏ, ≥ 15 vàng). */
export const cpuTone = (v: number | null | undefined) => (v == null ? 'muted' : v >= 50 ? 'crit' : v >= 15 ? 'warn' : 'ok');
