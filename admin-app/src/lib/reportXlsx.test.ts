import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { SessionReport } from '../api/types';
import { DATE_FORMAT, SHEET_NAMES, buildReportSheets, buildWorkbook, excelDate, reportFileName } from './reportXlsx';

const report: SessionReport = {
  session: {
    id: 7,
    roomId: 1,
    roomName: 'Phòng A101',
    title: 'Thực hành Mạng máy tính',
    startedAt: '2026-11-13T07:00:00',
    endedAt: '2026-11-13T09:30:00',
    startedByUsername: 'teacher',
    endedByUsername: 'teacher',
    durationMinutes: 150,
  },
  summary: { totalComputers: 3, present: 1, absent: 1, late: 1, alerts: 1, violations: 0, appBlocks: 1, commands: 1 },
  attendance: [
    { computerId: 1, computerName: 'PC01', ipAddress: '10.0.0.1', seat: 'A1', windowsUser: 'sv01', status: 'PRESENT', firstSeen: '2026-11-13T07:01:00', lastSeen: '2026-11-13T09:30:00', onlineMinutes: 149, online: false },
    { computerId: 2, computerName: 'PC02', ipAddress: '10.0.0.2', seat: null, windowsUser: 'sv02', status: 'LATE', firstSeen: '2026-11-13T07:20:00', lastSeen: '2026-11-13T09:30:00', onlineMinutes: 130, online: false },
    { computerId: 3, computerName: 'PC03', ipAddress: '10.0.0.3', seat: null, windowsUser: null, status: 'ABSENT', firstSeen: null, lastSeen: null, onlineMinutes: 0, online: false },
  ],
  alerts: [{ time: '2026-11-13T08:00:00', computerName: 'PC01', metric: 'CPU', value: 97, status: 'RESOLVED' }],
  violations: [],
  appBlocks: [{ time: '2026-11-13T08:15:30', computerName: 'PC02', processName: 'zalo.exe', windowTitle: 'Zalo', action: 'KILLED' }],
  commands: [{ time: '2026-11-13T07:05:00', username: 'teacher', action: 'LOCK_SCREEN', target: 'PC02', details: null }],
};

describe('excelDate – giữ đúng giờ đồng hồ của Server', () => {
  it('ISO không múi giờ → Date UTC cùng thành phần', () => {
    const d = excelDate('2026-11-13T08:15:30')!;
    expect([d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]).toEqual([8, 15, 30]);
    expect(excelDate(null)).toBeNull();
    expect(excelDate('rác')).toBeNull();
  });
});

describe('buildReportSheets – dữ liệu → hàng', () => {
  const sheets = buildReportSheets(report);
  it('6 sheet đúng tên, số cột khớp tiêu đề và độ rộng', () => {
    expect(sheets.map((s) => s.name)).toEqual([...SHEET_NAMES]);
    for (const s of sheets) {
      expect(s.widths).toHaveLength(s.headers.length);
      for (const r of s.rows) expect(r).toHaveLength(s.headers.length);
    }
  });
  it('điểm danh: nhãn tiếng Việt, ngày giờ là Date, máy vắng không có giờ', () => {
    const att = sheets[1];
    expect(att.headers).toContain('Tài khoản Windows');
    expect(att.rows.map((r) => r[5])).toEqual(['Đúng giờ', 'Đi trễ', 'Vắng']);
    expect(att.rows[0][6]).toBeInstanceOf(Date);
    expect(att.rows[2][6]).toBeNull();
    expect(att.dateCols).toEqual([6, 7]);
  });
  it('nhãn lệnh / chỉ số / kết quả chặn / tổng quan', () => {
    expect(sheets[5].rows[0][2]).toBe('Khóa màn hình');
    expect(sheets[2].rows[0][2]).toBe('CPU');
    expect(sheets[4].rows[0][4]).toBe('Đã tắt');
    expect(sheets[0].rows.find((r) => r[0] === 'Phiên làm việc')?.[1]).toBe('Thực hành Mạng máy tính');
  });
});

describe('buildWorkbook – file .xlsx thật (exceljs)', () => {
  it('ghi rồi đọc lại: tên sheet, tiêu đề in đậm, định dạng ngày giờ', async () => {
    const buf = await buildWorkbook(ExcelJS, report).xlsx.writeBuffer();
    expect(buf.byteLength).toBeGreaterThan(1000);
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(buf as ArrayBuffer);
    expect(back.worksheets.map((w) => w.name)).toEqual([...SHEET_NAMES]);
    const att = back.getWorksheet('Điểm danh')!;
    expect(att.getRow(1).getCell(2).value).toBe('Máy');
    expect(att.getRow(1).getCell(2).font?.bold).toBe(true);
    expect(att.getRow(2).getCell(7).numFmt).toBe(DATE_FORMAT);
    expect(att.rowCount).toBe(4);
    const d = att.getRow(2).getCell(7).value as Date;
    expect([d.getUTCHours(), d.getUTCMinutes()]).toEqual([7, 1]);
  });
  it('tên file không dấu', () => {
    expect(reportFileName(report, 'xlsx')).toBe('BaoCao_Phong_A101_20261113_Thuc_hanh_Mang_may_tinh.xlsx');
  });
});
