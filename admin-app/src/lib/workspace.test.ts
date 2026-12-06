import { describe, expect, it } from 'vitest';
import type { WorkspaceRow } from '../api/types';
import {
  clockOffset,
  contentDispositionFileName,
  deadlineInfo,
  fmtBytes,
  lateMinutes,
  mergeRow,
  rowCounts,
  rowStateLabel,
  safeName,
  saveAllFolderName,
  titleFromSource,
  validateWorkspaceForm,
} from './workspace';

const row = (computerId: number, computerName: string, state: WorkspaceRow['state'] = null): WorkspaceRow => ({
  computerId,
  computerName,
  online: true,
  state,
  detail: null,
  studentCode: null,
  studentName: null,
  downloadedAt: null,
  submittedAt: null,
  lateSeconds: null,
  fileSize: null,
  fileCount: null,
  fileName: null,
});

describe('rowStateLabel', () => {
  it('đủ 5 nhãn theo docs/06 Mục 8', () => {
    expect(rowStateLabel(null).label).toBe('Chưa nhận');
    expect(rowStateLabel('SENT').label).toBe('Chưa nhận');
    expect(rowStateLabel('READY')).toEqual({ label: 'Đã nhận đề', tone: 'info' });
    expect(rowStateLabel('DOWNLOAD_FAILED')).toEqual({ label: 'Lỗi nhận đề', tone: 'crit' });
    expect(rowStateLabel('SUBMITTED')).toEqual({ label: 'Đã nộp', tone: 'ok' });
    expect(rowStateLabel('SUBMIT_FAILED')).toEqual({ label: 'Nộp lỗi', tone: 'crit' });
  });
});

describe('fmtBytes', () => {
  it('định dạng B / KB / MB / GB với dấu phẩy', () => {
    expect(fmtBytes(0)).toBe('0 B');
    expect(fmtBytes(1023)).toBe('1023 B');
    expect(fmtBytes(1536)).toBe('1,5 KB');
    expect(fmtBytes(40211)).toBe('39,3 KB');
    expect(fmtBytes(50 * 1024 * 1024)).toBe('50 MB');
    expect(fmtBytes(150 * 1024 * 1024)).toBe('150 MB');
    expect(fmtBytes(3 * 1024 ** 3)).toBe('3 GB');
    expect(fmtBytes(null)).toBe('—');
    expect(fmtBytes(-1)).toBe('—');
    expect(fmtBytes(NaN)).toBe('—');
  });
});

describe('đồng hồ theo giờ Server', () => {
  const client = new Date('2026-11-28T09:00:00').getTime();

  it('clockOffset', () => {
    expect(clockOffset('2026-11-28T09:00:30', client)).toBe(30_000);
    expect(clockOffset('2026-11-28T08:59:00', client)).toBe(-60_000);
    expect(clockOffset(null, client)).toBe(0);
    expect(clockOffset('rác', client)).toBe(0);
  });

  it('đếm ngược còn thời gian (tính cả độ lệch)', () => {
    // Server nhanh hơn 30 s → còn 9:30 chứ không phải 10:00
    const d = deadlineInfo('2026-11-28T09:10:00', 30_000, client)!;
    expect(d.overdue).toBe(false);
    expect(d.remainingSec).toBe(570);
    expect(d.text).toBe('09:30');
    expect(deadlineInfo('2026-11-28T10:30:00', 0, client)!.text).toBe('1:30:00');
  });

  it('hết giờ → "Đã hết giờ · trễ N phút" (làm tròn lên, tối thiểu 1)', () => {
    expect(deadlineInfo('2026-11-28T09:00:00', 0, client)!.text).toBe('Đã hết giờ · trễ 1 phút');
    expect(deadlineInfo('2026-11-28T08:59:50', 0, client)!.lateMinutes).toBe(1);
    const d = deadlineInfo('2026-11-28T08:55:00', -1000, client)!;
    expect(d.overdue).toBe(true);
    expect(d.lateMinutes).toBe(5);
    expect(deadlineInfo('2026-11-28T08:54:59', 0, client)!.text).toBe('Đã hết giờ · trễ 6 phút');
  });

  it('không có hạn → null', () => {
    expect(deadlineInfo(null, 0, client)).toBeNull();
  });

  it('lateMinutes', () => {
    expect(lateMinutes(125)).toBe(3);
    expect(lateMinutes(60)).toBe(1);
    expect(lateMinutes(0)).toBe(0);
    expect(lateMinutes(-30)).toBe(0);
    expect(lateMinutes(null)).toBe(0);
  });
});

describe('mergeRow / rowCounts', () => {
  it('thay dòng cũ, thêm dòng mới theo thứ tự tên máy', () => {
    const rows = [row(1, 'PC2'), row(2, 'PC10')];
    const a = mergeRow(rows, { ...row(1, 'PC2', 'READY') });
    expect(a.map((r) => r.state)).toEqual(['READY', null]);
    expect(rows[0].state).toBeNull();
    const b = mergeRow(a, row(3, 'PC3', 'SUBMITTED'));
    expect(b.map((r) => r.computerName)).toEqual(['PC2', 'PC3', 'PC10']);
  });
  it('đếm', () => {
    const c = rowCounts([row(1, 'a', 'READY'), row(2, 'b', 'SUBMITTED'), row(3, 'c', 'SUBMIT_FAILED'), row(4, 'd', 'DOWNLOAD_FAILED'), row(5, 'e', null), row(6, 'f', 'SENT')]);
    expect(c).toEqual({ total: 6, received: 3, submitted: 1, failed: 2, missing: 5 });
  });
});

describe('tên file / thư mục', () => {
  it('safeName bỏ dấu, thay ký tự lạ, ≤ 40', () => {
    expect(safeName('Lab 3 – Danh sách liên kết')).toBe('Lab 3 _ Danh sach lien ket');
    expect(safeName('Đồ án/Phần 1')).toBe('Do an_Phan 1');
    expect(safeName('x'.repeat(60))).toHaveLength(40);
    expect(safeName('   ')).toBe('BaiTap');
    expect(safeName('..')).toBe('BaiTap');
  });
  it('saveAllFolderName', () => {
    expect(saveAllFolderName('Lab 3', new Date(2026, 10, 28, 9, 5))).toBe('Lab 3_20261128-0905');
  });
  it('contentDispositionFileName', () => {
    expect(contentDispositionFileName('attachment; filename="a b.zip"')).toBe('a b.zip');
    expect(contentDispositionFileName("attachment; filename=\"x.zip\"; filename*=UTF-8''Nguy%E1%BB%85n.zip")).toBe('Nguyễn.zip');
    expect(contentDispositionFileName('attachment; filename=plain.zip')).toBe('plain.zip');
    expect(contentDispositionFileName('attachment')).toBeNull();
    expect(contentDispositionFileName(undefined)).toBeNull();
  });
  it('titleFromSource', () => {
    expect(titleFromSource('Lab_3-DSLK.zip')).toBe('Lab 3 DSLK');
    expect(titleFromSource('BaiTap1')).toBe('BaiTap1');
  });
});

describe('validateWorkspaceForm', () => {
  it('hợp lệ', () => {
    expect(validateWorkspaceForm({ title: 'Lab 3', minutes: '45', hasSource: true })).toEqual([]);
  });
  it('báo đủ lỗi', () => {
    expect(validateWorkspaceForm({ title: ' ', minutes: '0', hasSource: false })).toHaveLength(3);
    expect(validateWorkspaceForm({ title: 'x'.repeat(101), minutes: '45', hasSource: true })[0]).toMatch(/100/);
    expect(validateWorkspaceForm({ title: 'a', minutes: '601', hasSource: true })[0]).toMatch(/600/);
    expect(validateWorkspaceForm({ title: 'a', minutes: '4.5', hasSource: true })).toHaveLength(1);
    expect(validateWorkspaceForm({ title: 'a', minutes: '', hasSource: true })).toHaveLength(1);
  });
});
