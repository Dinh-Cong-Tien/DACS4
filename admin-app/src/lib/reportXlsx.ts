// Xuất báo cáo buổi học ra .xlsx thật (v1.6 F4) bằng exceljs – nhiều sheet, tiêu đề in đậm, độ rộng cột,
// ngày giờ dd/MM/yyyy HH:mm. Phần dữ liệu → hàng (`buildReportSheets`) là hàm thuần để kiểm thử;
// `buildWorkbook` nhận module ExcelJS làm tham số (renderer: bản trình duyệt nạp động; kiểm thử: bản Node).
import type ExcelJSNs from 'exceljs';
import type { AppUsage, RoomMessage, SessionReport } from '../api/types';
import { appUsageSheet, topAppsLine } from './appUsage';
import { LEVEL_LABEL, fmtAvgWait } from './conversation';
import { ATTENDANCE_LABEL } from './attendance';
import { fmtAuditDetails } from './auditDetails';
import { slug } from './csv';
import { getTerms } from '../store/termsStore';
import { AUDIT_ACTION_LABEL, METRIC_LABEL, VIOLATION_LABEL } from './format';
import { ROSTER_LABEL, rosterAuth, rosterJoinTime, sortRosterRows } from './roster';

export type CellValue = string | number | boolean | Date | null;
export interface SheetSpec {
  name: string;
  headers: string[];
  /** Độ rộng từng cột (ký tự). */
  widths: number[];
  rows: CellValue[][];
  /** Cột (0-based) là ngày giờ → định dạng dd/MM/yyyy HH:mm. */
  dateCols: number[];
}

export const SHEET_NAMES = ['Tổng quan', 'Điểm danh', 'Cảnh báo', 'Vi phạm thi', 'Ứng dụng bị chặn', 'Lệnh điều khiển'] as const;
/** v1.8: sheet thêm (sau "Điểm danh") khi báo cáo có điểm danh theo danh sách lớp. */
export const ROSTER_SHEET_NAME = 'Danh sách lớp';
/** v1.11: sheet "Hội thoại" (cuối) – tin nhắn 2 chiều của buổi (docs/06 Mục 9.1). */
export const CONVERSATION_SHEET_NAME = 'Hội thoại';
export const DATE_FORMAT = 'dd/mm/yyyy hh:mm';

/**
 * ISO không múi giờ của Server (giờ địa phương) → Date mang đúng "giờ đồng hồ" dưới dạng UTC.
 * ExcelJS ghi Date theo thành phần UTC, nên làm vậy Excel hiện đúng 08:15 chứ không lệch +7 giờ.
 */
export function excelDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(iso);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)));
}

const label = (map: Record<string, string>, k: string | null | undefined) => (k ? map[k] ?? k : '');

/** Ghi chú cột cuối: sửa tay (trạng thái tự động cũ, người sửa, lý do). */
export function attendanceNote(a: SessionReport['attendance'][number]): string {
  if (!a.overridden) return '';
  const auto = a.autoStatus ? ATTENDANCE_LABEL[a.autoStatus] ?? a.autoStatus : '';
  return [`Sửa tay${auto ? ` (tự động: ${auto})` : ''}${a.overriddenBy ? ` – ${a.overriddenBy}` : ''}`, a.note].filter(Boolean).join(': ');
}

/** v1.11: dòng của sheet "Hội thoại" – tin TEACHER gửi N máy được gom 1 dòng (cùng messageId). */
export function conversationSheet(messages: RoomMessage[]): SheetSpec {
  const t = getTerms();
  const rows: CellValue[][] = [];
  const seen = new Map<string, CellValue[]>();
  for (const m of [...messages].sort((a, b) => a.id - b.id)) {
    if (m.direction === 'TEACHER' && m.messageId) {
      const row = seen.get(m.messageId);
      if (row) {
        row[3] = `${row[3]}, ${m.computerName}`;
        row[7] = (row[7] as number) + (m.readAt ? 1 : 0);
        row[8] = (row[8] as number) + 1;
        continue;
      }
    }
    const row: CellValue[] = [
      excelDate(m.createdAt),
      m.direction === 'TEACHER' ? `${t.Manager} → máy` : `${t.User} → ${t.manager}`,
      m.direction === 'TEACHER' ? m.senderName ?? '' : [m.studentName, m.studentCode].filter(Boolean).join(' · '),
      m.computerName,
      m.level ? LEVEL_LABEL[m.level] ?? m.level : '',
      m.body,
      m.direction === 'STUDENT' ? (m.readAt ? 'Đã đọc' : 'Chưa đọc') : '',
      m.direction === 'TEACHER' ? (m.readAt ? 1 : 0) : null,
      m.direction === 'TEACHER' ? 1 : null,
    ];
    if (m.direction === 'TEACHER' && m.messageId) seen.set(m.messageId, row);
    rows.push(row);
  }
  return {
    name: CONVERSATION_SHEET_NAME,
    headers: ['Thời điểm', 'Chiều', 'Người gửi', 'Máy', 'Mức', 'Nội dung', 'Trạng thái', 'Số máy đã hiểu', 'Số máy nhận'],
    widths: [18, 20, 26, 24, 12, 60, 12, 14, 12],
    dateCols: [0],
    rows,
  };
}

/** `messages` (v1.11) ≠ undefined → thêm sheet "Hội thoại" cuối file; `appUsage` (v1.13) → thêm sheet "Ứng dụng". */
export function buildReportSheets(r: SessionReport, messages?: RoomMessage[], appUsage?: AppUsage | null): SheetSpec[] {
  const s = r.session;
  const sum = r.summary;
  const t = getTerms();
  const overview: SheetSpec = {
    name: SHEET_NAMES[0],
    headers: ['Mục', 'Giá trị'],
    widths: [28, 48],
    dateCols: [],
    rows: [
      ['Phòng máy', s.roomName ?? `#${s.roomId}`],
      [t.Session, s.title],
      ['Bắt đầu', excelDate(s.startedAt)],
      ['Kết thúc', excelDate(s.endedAt) ?? 'Đang diễn ra'],
      ['Thời lượng (phút)', s.durationMinutes ?? null],
      ['Người bắt đầu', s.startedByUsername ?? ''],
      ['Người kết thúc', s.endedByUsername ?? ''],
      ['Tổng số máy', sum.totalComputers],
      ['Có mặt (gồm đi trễ)', sum.present],
      ['Đi trễ', sum.late],
      ['Vắng', sum.absent],
      ['Vắng có phép', sum.excused ?? 0],
      ['Cảnh báo tài nguyên', sum.alerts],
      ['Vi phạm thi', sum.violations],
      ['Ứng dụng bị chặn', sum.appBlocks],
      [`Lệnh ${t.manager}`, sum.commands],
      ...(r.communication
        ? ([
            [`Tin nhắn ${t.manager} gửi`, r.communication.teacherMessages],
            [`Tin nhắn ${t.user} gửi`, r.communication.studentMessages],
            ['Số lần giơ tay', r.communication.handRaises],
            ['Thời gian chờ hỗ trợ trung bình', fmtAvgWait(r.communication.avgHandWaitSeconds)],
          ] as CellValue[][])
        : []),
      ...(r.topApps?.length ? ([['Ứng dụng dùng nhiều', topAppsLine(r.topApps, 5)]] as CellValue[][]) : []),
      ...(r.roster
        ? ([
            ['Lớp', s.className ?? ''],
            ['Danh sách lớp – số người', r.roster.summary.total],
            ['Danh sách lớp – có mặt (gồm đi trễ)', r.roster.summary.present],
            ['Danh sách lớp – đi trễ', r.roster.summary.late],
            ['Danh sách lớp – vắng', r.roster.summary.absent],
            ['Khách được cho vào', r.roster.summary.guests],
            ['Chờ duyệt', r.roster.summary.pending],
            ['Từ chối', r.roster.summary.rejected],
          ] as CellValue[][])
        : []),
    ],
  };
  // Cột ngày giờ ở sheet Tổng quan nằm ở cột "Giá trị" của 2 dòng → định dạng theo từng ô (xem buildWorkbook).
  const attendance: SheetSpec = {
    name: SHEET_NAMES[1],
    headers: ['STT', 'Máy', 'Chỗ ngồi', 'IP', 'Tài khoản Windows', 'Trạng thái', 'Vào lần đầu', 'Lần cuối', 'Thời gian trực tuyến (phút)', 'Đang trực tuyến', 'Ghi chú'],
    widths: [6, 18, 10, 16, 22, 14, 18, 18, 14, 12, 36],
    dateCols: [6, 7],
    rows: r.attendance.map((a, i) => [
      i + 1,
      a.computerName,
      a.seat ?? '',
      a.ipAddress ?? '',
      a.windowsUser ?? '',
      ATTENDANCE_LABEL[a.status] ?? a.status,
      excelDate(a.firstSeen),
      excelDate(a.lastSeen),
      a.onlineMinutes ?? 0,
      a.online ? 'Có' : 'Không',
      attendanceNote(a),
    ]),
  };
  const alerts: SheetSpec = {
    name: SHEET_NAMES[2],
    headers: ['Thời điểm', 'Máy', 'Chỉ số', 'Giá trị (%)', 'Trạng thái'],
    widths: [18, 18, 10, 12, 16],
    dateCols: [0],
    rows: r.alerts.map((a) => [
      excelDate(a.time),
      a.computerName,
      label(METRIC_LABEL, a.metric),
      a.value,
      a.status === 'OPEN' ? 'Đang mở' : a.status === 'RESOLVED' ? 'Đã bình thường' : a.status,
    ]),
  };
  const violations: SheetSpec = {
    name: SHEET_NAMES[3],
    headers: ['Thời điểm', 'Máy', t.Exam, 'Loại vi phạm', 'Chi tiết'],
    widths: [18, 18, 28, 22, 40],
    dateCols: [0],
    rows: r.violations.map((v) => [excelDate(v.time), v.computerName, v.examTitle ?? '', label(VIOLATION_LABEL, v.type), v.detail ?? '']),
  };
  const blocks: SheetSpec = {
    name: SHEET_NAMES[4],
    headers: ['Thời điểm', 'Máy', 'Ứng dụng', 'Tiêu đề cửa sổ', 'Kết quả'],
    widths: [18, 18, 24, 40, 14],
    dateCols: [0],
    rows: r.appBlocks.map((b) => [excelDate(b.time), b.computerName, b.processName, b.windowTitle ?? '', b.action === 'KILLED' ? 'Đã tắt' : 'Không tắt được']),
  };
  const commands: SheetSpec = {
    name: SHEET_NAMES[5],
    headers: ['Thời điểm', 'Người thực hiện', 'Lệnh', 'Đối tượng', 'Chi tiết'],
    widths: [18, 18, 24, 20, 48],
    dateCols: [0],
    rows: r.commands.map((c) => [excelDate(c.time), c.username ?? '', label(AUDIT_ACTION_LABEL, c.action), c.target ?? '', fmtAuditDetails(c.action, c.details) ?? '']),
  };
  const sheets = [overview, attendance, alerts, violations, blocks, commands];
  if (r.roster) {
    sheets.splice(2, 0, {
      name: ROSTER_SHEET_NAME,
      headers: ['STT', t.UserCode, 'Họ tên', 'Trong danh sách', 'Trạng thái', 'Máy', 'Giờ vào', 'Giờ rời', 'Xác thực'],
      widths: [6, 16, 28, 14, 12, 16, 18, 18, 12],
      dateCols: [6, 7],
      rows: sortRosterRows(r.roster.rows).map((x, i) => [
        i + 1,
        x.studentCode,
        x.fullName,
        x.inRoster ? 'Có' : 'Khách',
        ROSTER_LABEL[x.status] ?? x.status,
        x.computerName ?? '',
        excelDate(rosterJoinTime(x)),
        excelDate(x.leftAt),
        rosterAuth(x),
      ]),
    });
  }
  if (appUsage) sheets.push(appUsageSheet(appUsage));
  if (messages) sheets.push(conversationSheet(messages));
  return sheets;
}

type ExcelModule = typeof ExcelJSNs;

export function buildWorkbook(Excel: ExcelModule, r: SessionReport, messages?: RoomMessage[]): ExcelJSNs.Workbook {
  return sheetsToWorkbook(Excel, buildReportSheets(r, messages));
}

/** Dựng workbook từ danh sách sheet (dùng chung: báo cáo buổi, bảng điểm chi tiết v1.9). */
export function sheetsToWorkbook(Excel: ExcelModule, sheets: SheetSpec[]): ExcelJSNs.Workbook {
  const wb = new Excel.Workbook();
  wb.creator = 'Hybrid LabMaster';
  wb.created = new Date();
  for (const spec of sheets) {
    const ws = wb.addWorksheet(spec.name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = spec.headers.map((h, i) => ({ header: h, width: spec.widths[i] ?? 16 }));
    const head = ws.getRow(1);
    head.font = { bold: true };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF9' } };
    head.alignment = { vertical: 'middle' };
    for (const row of spec.rows) ws.addRow(row);
    for (const c of spec.dateCols) ws.getColumn(c + 1).numFmt = DATE_FORMAT;
    // Ô ngày giờ lẻ (sheet Tổng quan)
    ws.eachRow((row, n) => {
      if (n === 1) return;
      row.eachCell((cell) => {
        if (cell.value instanceof Date) cell.numFmt = DATE_FORMAT;
      });
    });
    if (spec.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: spec.headers.length } };
  }
  return wb;
}

export function reportFileName(r: SessionReport, ext: 'xlsx' | 'pdf'): string {
  const d = excelDate(r.session.startedAt);
  const ymd = d ? `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}` : 'buoi';
  return `BaoCao_${slug(r.session.roomName ?? 'phong')}_${ymd}_${slug(r.session.title)}.${ext}`;
}

/** Renderer: nạp exceljs (bản trình duyệt) khi cần, dựng workbook, tải về qua <a download>. */
export async function downloadReportXlsx(r: SessionReport, messages?: RoomMessage[], appUsage?: AppUsage | null): Promise<void> {
  await downloadSheetsXlsx(buildReportSheets(r, messages, appUsage), reportFileName(r, 'xlsx'));
}

/** Renderer: tải các sheet về thành file .xlsx (exceljs nạp động). */
export async function downloadSheetsXlsx(sheets: SheetSpec[], fileName: string): Promise<void> {
  const mod = (await import('exceljs')) as unknown as { default?: ExcelModule } & ExcelModule;
  const Excel = (mod.default ?? mod) as ExcelModule;
  const wb = sheetsToWorkbook(Excel, sheets);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
