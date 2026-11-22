// Điểm danh & báo cáo buổi học (v1.6 F4): lọc, tóm tắt, nhãn – hàm thuần.
import type { AttendanceRow, AttendanceStatus } from '../api/types';

export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = { PRESENT: 'Đúng giờ', LATE: 'Đi trễ', ABSENT: 'Vắng', EXCUSED: 'Vắng có phép' };
export const ATTENDANCE_TONE: Record<AttendanceStatus, 'ok' | 'warn' | 'muted' | 'info'> = { PRESENT: 'ok', LATE: 'warn', ABSENT: 'muted', EXCUSED: 'info' };

export type AttendanceFilter = 'ALL' | AttendanceStatus;

/** Lọc theo trạng thái + tìm theo tên máy / tài khoản Windows / IP / chỗ ngồi. */
export function filterAttendance(rows: AttendanceRow[], filter: AttendanceFilter, query = ''): AttendanceRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (filter === 'ALL' || r.status === filter) &&
      (!q ||
        r.computerName.toLowerCase().includes(q) ||
        (r.windowsUser ?? '').toLowerCase().includes(q) ||
        (r.ipAddress ?? '').includes(q) ||
        (r.seat ?? '').toLowerCase() === q),
  );
}

/**
 * Tóm tắt điểm danh. "Có mặt" theo nghĩa tổng = PRESENT + LATE (máy có đi học); `machines` đếm máy khác nhau
 * (1 máy đổi tài khoản Windows giữa buổi có 2 dòng).
 */
export function summarizeAttendance(rows: AttendanceRow[]) {
  const c = { ALL: rows.length, PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 } as Record<AttendanceFilter, number>;
  for (const r of rows) c[r.status] = (c[r.status] ?? 0) + 1;
  const attended = new Set(rows.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').map((r) => r.computerId));
  const machines = new Set(rows.map((r) => r.computerId));
  const rate = machines.size ? Math.round((attended.size / machines.size) * 100) : 0;
  return { counts: c, attendedMachines: attended.size, totalMachines: machines.size, rate };
}

/** Sắp xếp: theo chỗ ngồi (A1, A2…, B1) nếu có, rồi theo tên máy. */
export function sortAttendance(rows: AttendanceRow[]): AttendanceRow[] {
  const seatKey = (s: string | null) => {
    const m = s ? /^([A-Z])(\d+)$/.exec(s) : null;
    return m ? (m[1].charCodeAt(0) - 64) * 1000 + Number(m[2]) : Number.MAX_SAFE_INTEGER;
  };
  return [...rows].sort((a, b) => seatKey(a.seat) - seatKey(b.seat) || a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }));
}

/** Gợi ý tiêu đề buổi học: "Thực hành Phòng A101 – 13/11". */
export function suggestSessionTitle(roomName: string | undefined, now = new Date()): string {
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `Thực hành ${roomName ?? ''}`.trim() + ` – ${dd}/${mm}`;
}

/** "45 phút" / "1 giờ 05 phút". */
export function fmtMinutes(min: number | null | undefined): string {
  if (min == null || !Number.isFinite(min)) return '—';
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} phút`;
  return `${Math.floor(m / 60)} giờ ${String(m % 60).padStart(2, '0')} phút`;
}
