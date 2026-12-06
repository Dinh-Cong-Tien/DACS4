import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { ClassAttendance, ClassAttendanceCell } from '../api/types';
import {
  ATTENDANCE_MATRIX_SHEET,
  ATTENDANCE_SUMMARY_SHEET,
  applyCell,
  cellOf,
  cellText,
  classAttendanceFileName,
  classAttendanceSheets,
  computeTotals,
  filterStudents,
  fmtRate,
  isAtRisk,
  shortDate,
  summarize,
} from './classAttendance';
import { sheetsToWorkbook } from './reportXlsx';

const c = (status: ClassAttendanceCell['status'], overridden = false, note: string | null = null): ClassAttendanceCell => ({ status, overridden, note });

function fixture(): ClassAttendance {
  const sessions = [1, 2, 3, 4].map((id) => ({ id, title: `Tuần ${id}`, startedAt: `2026-11-0${id}T07:30:00`, endedAt: `2026-11-0${id}T09:30:00` }));
  const ids = sessions.map((s) => s.id);
  const mk = (studentCode: string, fullName: string, cells: Record<string, ClassAttendanceCell>) => ({ studentCode, fullName, cells, ...computeTotals(cells, ids) });
  const students = [
    mk('2251220001', 'Nguyễn Văn An', { 1: c('PRESENT'), 2: c('PRESENT'), 3: c('LATE'), 4: c('PRESENT') }),
    mk('2251220002', 'Trần Thị Bình', { 1: c('ABSENT'), 2: c('ABSENT'), 3: c('PRESENT') }), // buổi 4 thiếu ô → vắng
    mk('2251220003', 'Lê Đức Cường', { 1: c('EXCUSED', true, 'Ốm'), 2: c('PRESENT'), 3: c('PRESENT'), 4: c('LATE') }),
  ];
  const d = { classId: 3, className: 'DACS4 – Nhóm 1', sessions, students, summary: { sessions: 0, students: 0, avgRate: null, atRisk: 0 } };
  return { ...d, summary: summarize(d) };
}

describe('tổng theo người & "Cần chú ý" (docs/03 Mục 18)', () => {
  it('tỉ lệ = (có mặt + trễ) / (số buổi − có phép); ô thiếu = vắng', () => {
    const d = fixture();
    expect(d.students[0]).toMatchObject({ present: 3, late: 1, absent: 0, excused: 0, rate: 1, atRisk: false });
    expect(d.students[1]).toMatchObject({ present: 1, absent: 3, rate: 0.25, atRisk: true });
    expect(d.students[2]).toMatchObject({ present: 2, late: 1, excused: 1, rate: 1, atRisk: false });
  });
  it('không có buổi → rate null; mọi buổi có phép → null', () => {
    expect(computeTotals({}, []).rate).toBeNull();
    expect(computeTotals({ 1: c('EXCUSED') }, [1]).rate).toBeNull();
  });
  it('ngưỡng: cần ≥ 3 buổi; vắng ≥ 3 hoặc tỉ lệ < 80 %', () => {
    expect(isAtRisk(2, 2, 0)).toBe(false);
    expect(isAtRisk(3, 3, 0.9)).toBe(true);
    expect(isAtRisk(5, 1, 0.79)).toBe(true);
    expect(isAtRisk(5, 1, 0.8)).toBe(false);
    expect(isAtRisk(5, 0, null)).toBe(false);
  });
  it('tổng lớp: tỉ lệ TB, số người cần chú ý', () => {
    const s = fixture().summary;
    expect(s).toMatchObject({ sessions: 4, students: 3, atRisk: 1 });
    expect(s.avgRate).toBeCloseTo(0.75, 5);
  });
});

describe('applyCell – sửa ô lạc quan / hoàn tác', () => {
  it('đặt ô → tính lại tổng người + lớp, không đổi dữ liệu gốc', () => {
    const d = fixture();
    const n = applyCell(d, 1, '2251220002', c('EXCUSED', true, 'Có giấy'));
    expect(cellOf(n.students[1], 1)).toEqual(c('EXCUSED', true, 'Có giấy'));
    expect(n.students[1]).toMatchObject({ absent: 2, excused: 1 });
    expect(n.students[1].rate).toBeCloseTo(1 / 3, 5);
    expect(d.students[1].absent).toBe(3); // bất biến
    expect(n.students[0]).toBe(d.students[0]);
  });
  it('hoàn tác bằng ô cũ trả về đúng số liệu; ô null = bỏ ô', () => {
    const d = fixture();
    const prev = cellOf(d.students[0], 2);
    const n = applyCell(applyCell(d, 2, '2251220001', c('ABSENT', true)), 2, '2251220001', prev);
    expect(n.students[0]).toMatchObject({ present: 3, absent: 0, rate: 1 });
    const removed = applyCell(d, 2, '2251220001', null);
    expect(cellOf(removed.students[0], 2)).toBeNull();
    expect(removed.students[0].absent).toBe(1);
  });
  it('người không có trong lớp → giữ nguyên', () => {
    const d = fixture();
    expect(applyCell(d, 1, 'X', c('PRESENT'))).toBe(d);
  });
});

describe('lọc / định dạng', () => {
  it('chỉ người cần chú ý + tìm không dấu theo mã / tên', () => {
    const l = fixture().students;
    expect(filterStudents(l, true, '').map((s) => s.studentCode)).toEqual(['2251220002']);
    expect(filterStudents(l, false, 'cuong').map((s) => s.fullName)).toEqual(['Lê Đức Cường']);
    expect(filterStudents(l, false, '0001')).toHaveLength(1);
  });
  it('fmtRate, shortDate, cellText', () => {
    expect(fmtRate(0.856)).toBe('86%');
    expect(fmtRate(null)).toBe('—');
    expect(shortDate('2026-11-20T07:30:00')).toBe('20/11');
    expect(cellText(c('EXCUSED', true, 'Ốm'))).toBe('Vắng có phép · sửa tay · Ốm');
    expect(cellText(null)).toBe('Vắng');
  });
});

describe('Excel "Chuyên cần" + "Tổng hợp"', () => {
  it('ma trận đủ cột, ghi / đọc lại file .xlsx thật', async () => {
    const d = fixture();
    const sheets = classAttendanceSheets(d, 'Mã SV');
    expect(sheets.map((s) => s.name)).toEqual([ATTENDANCE_MATRIX_SHEET, ATTENDANCE_SUMMARY_SHEET]);
    for (const s of sheets) {
      expect(s.widths).toHaveLength(s.headers.length);
      for (const r of s.rows) expect(r).toHaveLength(s.headers.length);
    }
    const m = sheets[0];
    expect(m.headers.slice(0, 4)).toEqual(['STT', 'Mã SV', 'Họ tên', '01/11 Tuần 1']);
    expect(m.rows[1][3 + 3]).toBe('Vắng'); // ô thiếu
    expect(m.rows[1][m.headers.length - 1]).toBe('Có');
    expect(m.rows[1][m.headers.length - 2]).toBe(25);
    const wb = sheetsToWorkbook(ExcelJS, sheets);
    const back = new ExcelJS.Workbook();
    await back.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    expect(back.getWorksheet(ATTENDANCE_MATRIX_SHEET)?.getCell('C2').value).toBe('Nguyễn Văn An');
    expect(back.getWorksheet(ATTENDANCE_SUMMARY_SHEET)?.getCell('B2').value).toBe('DACS4 – Nhóm 1');
  });
  it('tên file không dấu', () => {
    expect(classAttendanceFileName('DACS4 – Nhóm 1', new Date(2026, 10, 30))).toMatch(/^ChuyenCan_.*20261130\.xlsx$/);
    expect(classAttendanceFileName('DACS4 – Nhóm 1')).not.toMatch(/[ơóư]/);
  });
});
