import { describe, expect, it } from 'vitest';
import type { Participant, RosterRow } from '../api/types';
import {
  activationGuideText,
  admittedByComputer,
  cellText,
  decodeText,
  filterRoster,
  formatActivationCode,
  formatRoomCode,
  isHeaderRow,
  mapHeader,
  mergeRosterParses,
  parseRosterTable,
  parseRosterText,
  participantCounts,
  participantTags,
  removedByReplace,
  rosterChips,
  sortRosterRows,
  splitDelimited,
  splitParticipants,
  splitRosterLine,
  summarizeRoster,
} from './roster';

describe('splitRosterLine – dấu phân cách', () => {
  it('Tab (copy từ Excel), chấm phẩy, dấu phẩy', () => {
    expect(splitRosterLine('2251220001\tNguyễn Văn An')).toEqual(['2251220001', 'Nguyễn Văn An']);
    expect(splitRosterLine('2251220001;Nguyễn Văn An')).toEqual(['2251220001', 'Nguyễn Văn An']);
    expect(splitRosterLine('2251220001, Nguyễn Văn An')).toEqual(['2251220001', 'Nguyễn Văn An']);
  });
  it('Tab được ưu tiên – họ tên có dấu phẩy vẫn nguyên', () => {
    expect(splitRosterLine('SV01\tTrần, Thị B')).toEqual(['SV01', 'Trần, Thị B']);
  });
  it('ngoặc kép CSV', () => {
    expect(splitDelimited('"2251220001","Lê ""Bé"" Ba"', ',')).toEqual(['2251220001', 'Lê "Bé" Ba']);
    expect(splitDelimited('1,"Nguyễn, Văn A"', ',')).toEqual(['1', 'Nguyễn, Văn A']);
  });
  it('không có dấu phân cách: tách ở khoảng trắng đầu nếu từ đầu có chữ số', () => {
    expect(splitRosterLine('  2251220001   Nguyễn Văn An ')).toEqual(['2251220001', 'Nguyễn Văn An']);
    expect(splitRosterLine('Nguyễn Văn An')).toEqual(['Nguyễn Văn An']);
  });
});

describe('dòng tiêu đề', () => {
  it('nhận ra tiêu đề tiếng Việt / tiếng Anh, không nhầm dòng dữ liệu', () => {
    expect(isHeaderRow(['MSSV', 'Họ và tên'])).toBe(true);
    expect(isHeaderRow(['STT', 'Mã sinh viên', 'Họ đệm', 'Tên'])).toBe(true);
    expect(isHeaderRow(['Student ID', 'Full name'])).toBe(true);
    expect(isHeaderRow(['2251220001', 'Nguyễn Văn An'])).toBe(false);
  });
  it('ánh xạ cột: STT bỏ qua, "Họ đệm" + "Tên" ghép lại', () => {
    expect(mapHeader(['STT', 'Mã sinh viên', 'Họ và tên', 'Lớp'])).toEqual({ code: 1, name: [2] });
    expect(mapHeader(['STT', 'MSSV', 'Họ đệm', 'Tên'])).toEqual({ code: 1, name: [2, 3] });
    expect(mapHeader(['Mã lớp', 'MSSV', 'Họ tên'])).toEqual({ code: 1, name: [2] });
    expect(mapHeader(['Ghi chú', 'Khác'])).toBeNull();
  });
});

describe('parseRosterText', () => {
  it('dán 2 cột có tiêu đề, cắt khoảng trắng, mã chữ hoa, gộp khoảng trắng trong họ tên', () => {
    const r = parseRosterText('MSSV\tHọ tên\n 2251220001 \t Nguyễn   Văn  An \n\nsv02\tTrần Thị Bình\n');
    expect(r.headerLine).toBe(1);
    expect(r.rows).toEqual([
      { line: 2, studentCode: '2251220001', fullName: 'Nguyễn Văn An' },
      { line: 4, studentCode: 'SV02', fullName: 'Trần Thị Bình' },
    ]);
    expect(r.invalid).toEqual([]);
  });
  it('CSV có BOM, cột STT + Họ đệm + Tên', () => {
    const r = parseRosterText('﻿STT,MSSV,Họ đệm,Tên\r\n1,2251220001,Nguyễn Văn,An\r\n2,2251220002,Lê Thị,Cúc');
    expect(r.rows.map((x) => [x.studentCode, x.fullName])).toEqual([
      ['2251220001', 'Nguyễn Văn An'],
      ['2251220002', 'Lê Thị Cúc'],
    ]);
  });
  it('không tiêu đề, cột đầu là STT → mã ở cột 2', () => {
    const r = parseRosterText('1;2251220001;Nguyễn Văn An\n2;2251220002;Lê Văn Bình');
    expect(r.headerLine).toBeNull();
    expect(r.rows.map((x) => x.studentCode)).toEqual(['2251220001', '2251220002']);
    expect(r.rows[1].fullName).toBe('Lê Văn Bình');
  });
  it('mã trùng: giữ dòng đầu, dòng sau báo trùng (không phân biệt hoa thường)', () => {
    const r = parseRosterText('sv01,An\nSV02,Bình\nSv01,An khác');
    expect(r.rows.map((x) => x.studentCode)).toEqual(['SV01', 'SV02']);
    expect(r.duplicates).toEqual([{ line: 3, studentCode: 'SV01', fullName: 'An khác', reason: 'Trùng mã với dòng 1' }]);
  });
  it('dòng sai: thiếu họ tên, mã có ký tự lạ, mã quá dài', () => {
    const r = parseRosterText('2251220001\nx y\tTên\n' + 'A'.repeat(21) + '1,Tên dài');
    expect(r.rows).toEqual([]);
    expect(r.invalid.map((x) => x.reason)).toEqual(['Thiếu họ tên', 'Mã chỉ gồm chữ, số, . _ -', 'Mã dài quá 20 ký tự']);
  });
  it('chữ "Tên" ở dòng dữ liệu sau không bị coi là tiêu đề', () => {
    const r = parseRosterText('2251220001,An\nMSSV,Họ tên');
    expect(r.headerLine).toBeNull();
    expect(r.rows.map((x) => x.studentCode)).toEqual(['2251220001', 'MSSV']);
  });
  it('bảng từ Excel có ô trống ở cuối / số dòng bắt đầu khác', () => {
    const r = parseRosterTable(
      [
        ['MSSV', 'Họ và tên', ''],
        ['2251220001', 'An', ''],
        ['', '', ''],
      ],
      1,
    );
    expect(r.rows).toEqual([{ line: 2, studentCode: '2251220001', fullName: 'An' }]);
  });
});

describe('gộp nguồn, thay thế danh sách, ô Excel, giải mã file', () => {
  it('trùng giữa dán và file → giữ dòng đầu', () => {
    const a = parseRosterText('SV01,An');
    const b = parseRosterText('SV01,An\nSV02,Bình');
    const m = mergeRosterParses({ label: 'Nội dung dán', parse: a }, { label: 'roster.csv', parse: b });
    expect(m.rows.map((x) => x.studentCode)).toEqual(['SV01', 'SV02']);
    expect(m.duplicates[0].reason).toBe('Trùng mã với Nội dung dán dòng 1');
  });
  it('removedByReplace: người hiện có không còn trong danh sách mới', () => {
    expect(removedByReplace([{ studentCode: 'SV01' }, { studentCode: 'SV03' }], [{ studentCode: 'sv01' }])).toEqual(['SV03']);
  });
  it('cellText: số, rich text, công thức, liên kết', () => {
    expect(cellText(2251220001)).toBe('2251220001');
    expect(cellText({ richText: [{ text: 'Nguyễn ' }, { text: 'An' }] })).toBe('Nguyễn An');
    expect(cellText({ formula: 'A1', result: 'SV01' })).toBe('SV01');
    expect(cellText({ text: 'Lê Bình', hyperlink: 'mailto:x' })).toBe('Lê Bình');
    expect(cellText(null)).toBe('');
  });
  it('decodeText: UTF-8 có BOM', () => {
    const bytes = new TextEncoder().encode('﻿MSSV,Họ tên');
    expect(decodeText(bytes.buffer as ArrayBuffer)).toBe('MSSV,Họ tên');
  });
});

describe('mã phòng / mã kích hoạt', () => {
  it('định dạng XXX-XXX', () => {
    expect(formatRoomCode('K7M2QX')).toBe('K7M-2QX');
    expect(formatRoomCode(' k7m-2qx ')).toBe('K7M-2QX');
    expect(formatRoomCode(null)).toBe('');
    expect(formatRoomCode('ABC')).toBe('ABC');
  });
  it('mã kích hoạt XXXX-XXXX', () => {
    expect(formatActivationCode('abcdefgh')).toBe('ABCD-EFGH');
    expect(formatActivationCode('ABCD-EFGH')).toBe('ABCD-EFGH');
  });
});

const P = (o: Partial<Participant>): Participant => ({
  id: 1,
  studentCode: 'SV01',
  fullName: 'An',
  status: 'PENDING',
  inRoster: true,
  verified: true,
  computerId: 1,
  computerName: 'PC01',
  joinedAt: '2026-11-22T07:30:00',
  admittedAt: null,
  decidedBy: null,
  leftAt: null,
  ...o,
});

describe('phòng chờ', () => {
  it('huy hiệu theo verified / inRoster', () => {
    expect(participantTags({ verified: true, inRoster: true }).map((t) => t.label)).toEqual(['Đã xác thực PIN']);
    expect(participantTags({ verified: true, inRoster: false }).map((t) => t.label)).toEqual(['Đã xác thực PIN', 'Ngoài danh sách']);
    expect(participantTags({ verified: false, inRoster: false }).map((t) => t.label)).toEqual(['Vào bằng mã phòng', 'Ngoài danh sách']);
  });
  it('tách nhóm, máy → người đang ngồi, đếm', () => {
    const list = [
      P({ id: 1, status: 'ADMITTED', computerId: 3, admittedAt: '2026-11-22T07:31:00' }),
      P({ id: 2, status: 'PENDING', computerId: 4, joinedAt: '2026-11-22T07:40:00' }),
      P({ id: 3, status: 'ADMITTED', computerId: 5, leftAt: '2026-11-22T08:00:00' }),
      P({ id: 4, status: 'REJECTED', computerId: 6 }),
      P({ id: 5, status: 'PENDING', computerId: 7, joinedAt: '2026-11-22T07:35:00' }),
    ];
    const g = splitParticipants(list);
    expect(g.pending.map((p) => p.id)).toEqual([5, 2]);
    expect(g.admitted.map((p) => p.id)).toEqual([1, 3]);
    expect(g.rejected.map((p) => p.id)).toEqual([4]);
    expect(Object.keys(admittedByComputer(list))).toEqual(['3']);
    expect(participantCounts(list, null)).toEqual({ admitted: 1, pending: 2 });
    expect(participantCounts(null, { participantCount: 9, pendingCount: 1 })).toEqual({ admitted: 9, pending: 1 });
  });
});

const R = (o: Partial<RosterRow>): RosterRow => ({
  studentCode: 'SV01',
  fullName: 'An',
  inRoster: true,
  verified: true,
  status: 'PRESENT',
  computerName: 'PC01',
  joinedAt: null,
  admittedAt: null,
  leftAt: null,
  ...o,
});

describe('báo cáo theo danh sách lớp', () => {
  const rows = [
    R({ studentCode: 'SV03', status: 'LATE' }),
    R({ studentCode: 'SV01' }),
    R({ studentCode: 'SV02', status: 'ABSENT', computerName: null }),
    R({ studentCode: 'K01', inRoster: false, verified: false, fullName: 'Khách' }),
    R({ studentCode: 'K02', inRoster: false, status: 'PENDING' }),
    R({ studentCode: 'K03', inRoster: false, status: 'REJECTED' }),
  ];
  it('tổng hợp đúng quy tắc 14.5', () => {
    expect(summarizeRoster(rows)).toEqual({ total: 3, present: 2, late: 1, absent: 1, guests: 1, pending: 1, rejected: 1 });
  });
  it('chip: Có mặt dạng x/y', () => {
    const c = rosterChips(summarizeRoster(rows));
    expect(c.map((x) => x.label)).toEqual(['Có mặt', 'Đi trễ', 'Vắng', 'Khách', 'Chờ duyệt', 'Từ chối']);
    expect(c[0].display).toBe('2/3');
  });
  it('sắp xếp: trong danh sách trước, theo mã', () => {
    expect(sortRosterRows(rows).map((r) => r.studentCode)).toEqual(['SV01', 'SV02', 'SV03', 'K01', 'K02', 'K03']);
  });
  it('lọc theo chip và tìm không dấu', () => {
    expect(filterRoster(rows, 'GUEST').map((r) => r.studentCode)).toEqual(['K01']);
    expect(filterRoster(rows, 'ATTENDED').map((r) => r.studentCode)).toEqual(['SV03', 'SV01']);
    expect(filterRoster(rows, 'ALL', 'khach').map((r) => r.studentCode)).toEqual(['K01']);
  });
});

describe('hướng dẫn kích hoạt', () => {
  it('có tên lớp, mã kích hoạt và dùng bộ từ hiện hành', () => {
    const t = activationGuideText({ name: 'DACS4 – Nhóm 1', activationCode: 'abcdefgh' }, { user: 'sinh viên', userCode: 'mã sinh viên', manager: 'giảng viên', session: 'buổi học' });
    expect(t).toContain('Lớp: DACS4 – Nhóm 1');
    expect(t).toContain('Mã kích hoạt: ABCD-EFGH');
    expect(t).toContain('nhập mã sinh viên và mã kích hoạt');
    expect(t).toContain('nhờ giảng viên đặt lại PIN');
  });
});
