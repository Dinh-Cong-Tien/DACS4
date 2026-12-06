// v1.13 (docs/03 Mục 18.1–18.3, docs/06 Mục 11): hồ sơ chuyên cần của lớp – ma trận người × buổi, tổng theo người,
// "Cần chú ý", sửa ô lạc quan (optimistic) và dữ liệu xuất Excel. Hàm thuần, có test.
import type { ClassAttendance, ClassAttendanceCell, ClassAttendanceStatus, ClassAttendanceStudent } from '../api/types';
import { excelDate, type CellValue, type SheetSpec } from './reportXlsx';
import { slug } from './csv';
import { normHeader } from './roster';

export const CLASS_STATUS_LABEL: Record<ClassAttendanceStatus, string> = { PRESENT: 'Có mặt', LATE: 'Trễ', ABSENT: 'Vắng', EXCUSED: 'Vắng có phép' };
/** Chữ viết tắt trong ô ma trận (đọc được cả khi không phân biệt màu). */
export const CLASS_STATUS_SHORT: Record<ClassAttendanceStatus, string> = { PRESENT: 'C', LATE: 'T', ABSENT: 'V', EXCUSED: 'P' };
/** Màu ô: có mặt xanh, trễ vàng, vắng đỏ, có phép tím. */
export const CLASS_CELL_CLASS: Record<ClassAttendanceStatus, string> = {
  PRESENT: 'bg-ok/80 text-white',
  LATE: 'bg-warn/85 text-[#1a1200]',
  ABSENT: 'bg-crit/75 text-white',
  EXCUSED: 'bg-violet-500/85 text-white',
};
export const CLASS_STATUSES: ClassAttendanceStatus[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];

/** Ngưỡng "Cần chú ý" (docs/03 Mục 18): ≥ 3 buổi và (vắng ≥ 3 hoặc tỉ lệ < 80 %). */
export const AT_RISK_MIN_SESSIONS = 3;
export const AT_RISK_ABSENT = 3;
export const AT_RISK_RATE = 0.8;
export const ROSTER_NOTE_MAX = 200;

/** Ô của 1 người ở 1 buổi; thiếu = không có dữ liệu (coi như vắng tự động). */
export function cellOf(s: ClassAttendanceStudent, sessionId: number): ClassAttendanceCell | null {
  return s.cells?.[String(sessionId)] ?? null;
}

export interface AttendanceTotals {
  present: number;
  late: number;
  absent: number;
  excused: number;
  rate: number | null;
  atRisk: boolean;
}

/** Tổng theo người trên các buổi `sessionIds`: tỉ lệ = (có mặt + trễ) / (số buổi − có phép). */
export function computeTotals(cells: Record<string, ClassAttendanceCell>, sessionIds: number[]): AttendanceTotals {
  const t = { present: 0, late: 0, absent: 0, excused: 0 };
  for (const id of sessionIds) {
    const st = cells[String(id)]?.status ?? 'ABSENT';
    if (st === 'PRESENT') t.present++;
    else if (st === 'LATE') t.late++;
    else if (st === 'EXCUSED') t.excused++;
    else t.absent++;
  }
  const denom = sessionIds.length - t.excused;
  const rate = sessionIds.length && denom > 0 ? (t.present + t.late) / denom : null;
  return { ...t, rate, atRisk: isAtRisk(sessionIds.length, t.absent, rate) };
}

export function isAtRisk(sessions: number, absent: number, rate: number | null): boolean {
  return sessions >= AT_RISK_MIN_SESSIONS && (absent >= AT_RISK_ABSENT || (rate != null && rate < AT_RISK_RATE));
}

/** Tổng của lớp: tỉ lệ TB (trung bình các tỉ lệ khác null), số người cần chú ý. */
export function summarize(data: Pick<ClassAttendance, 'sessions' | 'students'>): ClassAttendance['summary'] {
  const rates = data.students.map((s) => s.rate).filter((r): r is number => r != null);
  return {
    sessions: data.sessions.length,
    students: data.students.length,
    avgRate: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null,
    atRisk: data.students.filter((s) => s.atRisk).length,
  };
}

/**
 * Đặt ô (sessionId, studentCode) = `cell` (null = bỏ ô), tính lại tổng của người đó + tổng lớp.
 * Dùng cho cập nhật lạc quan và khi Server trả ô mới (18.2). Không tìm thấy người → trả nguyên `data`.
 */
export function applyCell(data: ClassAttendance, sessionId: number, studentCode: string, cell: ClassAttendanceCell | null): ClassAttendance {
  const ids = data.sessions.map((s) => s.id);
  let hit = false;
  const students = data.students.map((s) => {
    if (s.studentCode !== studentCode) return s;
    hit = true;
    const cells = { ...s.cells };
    if (cell) cells[String(sessionId)] = cell;
    else delete cells[String(sessionId)];
    return { ...s, cells, ...computeTotals(cells, ids) };
  });
  if (!hit) return data;
  const next = { ...data, students };
  return { ...next, summary: summarize(next) };
}

/** Lọc: chỉ người cần chú ý + tìm theo mã / họ tên (không phân biệt dấu). */
export function filterStudents(list: ClassAttendanceStudent[], atRiskOnly: boolean, query: string): ClassAttendanceStudent[] {
  const q = normHeader(query);
  return list.filter((s) => (!atRiskOnly || s.atRisk) && (!q || normHeader(s.studentCode).includes(q) || normHeader(s.fullName).includes(q)));
}

/** 0.856 → "86%"; null → "—". */
export function fmtRate(rate: number | null | undefined): string {
  return rate == null || !Number.isFinite(rate) ? '—' : `${Math.round(rate * 100)}%`;
}

/** "20/11" từ ISO giờ địa phương của Server. */
export function shortDate(iso: string | null | undefined): string {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return m ? `${m[3]}/${m[2]}` : '—';
}

/** Nhãn ô (tooltip / Excel): "Vắng có phép · sửa tay · Ốm, có giấy". */
export function cellText(cell: ClassAttendanceCell | null): string {
  if (!cell) return CLASS_STATUS_LABEL.ABSENT;
  return [CLASS_STATUS_LABEL[cell.status] ?? cell.status, cell.overridden ? 'sửa tay' : '', cell.note ?? ''].filter(Boolean).join(' · ');
}

// ------------------------------------------------------------------ Excel

export const ATTENDANCE_MATRIX_SHEET = 'Chuyên cần';
export const ATTENDANCE_SUMMARY_SHEET = 'Tổng hợp';
const blankRow = (): CellValue[] => [null, null, null, null, null, null, null];

/** Sheet "Chuyên cần" (ma trận người × buổi + cột tổng) và "Tổng hợp" (số liệu lớp + từng buổi + người cần chú ý). */
export function classAttendanceSheets(data: ClassAttendance, codeLabel = 'Mã'): SheetSpec[] {
  const sessions = data.sessions;
  const matrix: SheetSpec = {
    name: ATTENDANCE_MATRIX_SHEET,
    headers: ['STT', codeLabel, 'Họ tên', ...sessions.map((s) => `${shortDate(s.startedAt)} ${s.title}`.trim()), 'Có mặt', 'Trễ', 'Vắng', 'Vắng có phép', 'Tỉ lệ (%)', 'Cần chú ý'],
    widths: [6, 16, 28, ...sessions.map(() => 16), 9, 8, 8, 12, 10, 11],
    dateCols: [],
    rows: data.students.map((s, i) => [
      i + 1,
      s.studentCode,
      s.fullName,
      ...sessions.map((x) => cellText(cellOf(s, x.id))),
      s.present,
      s.late,
      s.absent,
      s.excused,
      s.rate == null ? null : Math.round(s.rate * 1000) / 10,
      s.atRisk ? 'Có' : '',
    ]),
  };
  const sum = data.summary ?? summarize(data);
  const rows: CellValue[][] = [
    ['Lớp', data.className, null, null, null, null, null],
    ['Số buổi', sum.sessions, null, null, null, null, null],
    ['Số người', sum.students, null, null, null, null, null],
    ['Tỉ lệ chuyên cần trung bình (%)', sum.avgRate == null ? null : Math.round(sum.avgRate * 1000) / 10, null, null, null, null, null],
    ['Số người cần chú ý', sum.atRisk, null, null, null, null, null],
    blankRow(),
    ['Buổi', 'Bắt đầu', 'Có mặt', 'Trễ', 'Vắng', 'Vắng có phép', 'Tỉ lệ (%)'],
  ];
  for (const x of sessions) {
    const c = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 } as Record<ClassAttendanceStatus, number>;
    for (const s of data.students) c[cellOf(s, x.id)?.status ?? 'ABSENT']++;
    const denom = data.students.length - c.EXCUSED;
    rows.push([x.title, excelDate(x.startedAt), c.PRESENT, c.LATE, c.ABSENT, c.EXCUSED, denom > 0 ? Math.round(((c.PRESENT + c.LATE) / denom) * 1000) / 10 : null]);
  }
  const risky = data.students.filter((s) => s.atRisk);
  if (risky.length) {
    rows.push(blankRow(), ['Cần chú ý', 'Họ tên', 'Có mặt', 'Trễ', 'Vắng', 'Vắng có phép', 'Tỉ lệ (%)']);
    for (const s of risky) rows.push([s.studentCode, s.fullName, s.present, s.late, s.absent, s.excused, s.rate == null ? null : Math.round(s.rate * 1000) / 10]);
  }
  const summary: SheetSpec = {
    name: ATTENDANCE_SUMMARY_SHEET,
    headers: ['Mục', 'Giá trị', '', '', '', '', ''],
    widths: [34, 28, 10, 8, 8, 12, 10],
    dateCols: [],
    rows,
  };
  return [matrix, summary];
}

export function classAttendanceFileName(className: string, now = new Date()): string {
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return `ChuyenCan_${slug(className || 'lop')}_${ymd}.xlsx`;
}
