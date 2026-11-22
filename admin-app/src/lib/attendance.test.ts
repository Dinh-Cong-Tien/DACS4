import { describe, expect, it } from 'vitest';
import type { AttendanceRow } from '../api/types';
import { filterAttendance, fmtMinutes, sortAttendance, suggestSessionTitle, summarizeAttendance } from './attendance';

const row = (computerId: number, name: string, status: AttendanceRow['status'], extra: Partial<AttendanceRow> = {}): AttendanceRow => ({
  computerId,
  computerName: name,
  ipAddress: `10.0.0.${computerId}`,
  seat: null,
  windowsUser: status === 'ABSENT' ? null : `sv${computerId}`,
  status,
  firstSeen: null,
  lastSeen: null,
  onlineMinutes: 0,
  online: false,
  ...extra,
});

const rows = [
  row(1, 'PC01', 'PRESENT', { seat: 'A1' }),
  row(2, 'PC02', 'LATE', { seat: 'A2' }),
  row(3, 'PC03', 'ABSENT', { seat: 'B1' }),
  row(1, 'PC01', 'PRESENT', { seat: 'A1', windowsUser: 'sv-khac' }),
  row(4, 'PC10', 'PRESENT'),
];

describe('filterAttendance', () => {
  it('lọc theo trạng thái', () => {
    expect(filterAttendance(rows, 'ALL')).toHaveLength(5);
    expect(filterAttendance(rows, 'PRESENT')).toHaveLength(3);
    expect(filterAttendance(rows, 'LATE').map((r) => r.computerId)).toEqual([2]);
    expect(filterAttendance(rows, 'ABSENT').map((r) => r.computerId)).toEqual([3]);
  });
  it('tìm theo tên máy, tài khoản, chỗ ngồi', () => {
    expect(filterAttendance(rows, 'ALL', 'pc10')).toHaveLength(1);
    expect(filterAttendance(rows, 'ALL', 'sv-khac')).toHaveLength(1);
    expect(filterAttendance(rows, 'ALL', 'b1').map((r) => r.computerId)).toEqual([3]);
    expect(filterAttendance(rows, 'PRESENT', 'pc02')).toHaveLength(0);
  });
});

describe('summarizeAttendance', () => {
  it('đếm theo dòng + tỷ lệ theo máy (1 máy 2 tài khoản tính 1)', () => {
    const s = summarizeAttendance(rows);
    expect(s.counts).toEqual({ ALL: 5, PRESENT: 3, LATE: 1, ABSENT: 1, EXCUSED: 0 });
    expect(s.totalMachines).toBe(4);
    expect(s.attendedMachines).toBe(3);
    expect(s.rate).toBe(75);
  });
  it('rỗng', () => expect(summarizeAttendance([]).rate).toBe(0));
});

describe('sắp xếp / định dạng', () => {
  it('theo chỗ ngồi rồi tên', () => {
    expect(sortAttendance(rows).map((r) => r.seat ?? r.computerName)).toEqual(['A1', 'A1', 'A2', 'B1', 'PC10']);
  });
  it('phút / tiêu đề gợi ý', () => {
    expect(fmtMinutes(45)).toBe('45 phút');
    expect(fmtMinutes(65)).toBe('1 giờ 05 phút');
    expect(fmtMinutes(null)).toBe('—');
    expect(suggestSessionTitle('A101', new Date(2026, 10, 3))).toBe('Thực hành A101 – 03/11');
  });
});
