import { describe, expect, it } from 'vitest';
import type { IntegrityDetail, IntegrityStudent } from '../api/types';
import {
  INTEGRITY_SHEET_NAME,
  RISK_LEVEL_LABEL,
  violationDetailText,
  buildIntegritySheet,
  captureSummary,
  countChips,
  evidenceList,
  filterStudents,
  finalScoreOf,
  fmtOffset,
  isSilentAlert,
  mapLimit,
  riskLevelOf,
  scoringNote,
  sortStudents,
  upsertStudent,
} from './integrity';

const st = (computerId: number, over: Partial<IntegrityStudent> = {}): IntegrityStudent => ({
  computerId,
  computerName: `LAB01-PC${String(computerId).padStart(2, '0')}`,
  studentCode: `22IT${computerId}`,
  studentName: `Nguyễn Văn ${computerId}`,
  submitted: true,
  score: 8,
  finalScore: 8,
  riskScore: 0,
  riskLevel: 'NONE',
  counts: {},
  pendingCount: 0,
  evidenceCount: 0,
  lastViolationAt: null,
  verdict: null,
  voidScore: false,
  verdictNote: null,
  reviewedBy: null,
  reviewedAt: null,
  ...over,
});

const detail = (over: Partial<IntegrityDetail> = {}): IntegrityDetail => ({
  ...st(5, { riskScore: 45, riskLevel: 'MEDIUM', counts: { FOCUS_LOST: 3, USB_DEVICE: 1 } }),
  breakdown: [
    { type: 'USB_DEVICE', count: 1, points: 25 },
    { type: 'FOCUS_LOST', count: 3, points: 20 },
  ],
  events: [
    {
      id: 101,
      type: 'TOOL_BLOCKED',
      severity: 'INFO',
      details: 'Khi phát đề đã tắt 2 chương trình',
      detectedAt: '2026-12-05T09:30:01',
      offsetSeconds: 1,
      reviewStatus: 'PENDING',
      reviewedBy: null,
      reviewedAt: null,
      evidence: [],
    },
    {
      id: 102,
      type: 'FOCUS_LOST',
      severity: 'WARN',
      details: 'chrome.exe',
      detectedAt: '2026-12-05T09:42:30',
      offsetSeconds: 750,
      reviewStatus: 'DISMISSED',
      reviewedBy: 'teacher',
      reviewedAt: '2026-12-05T10:00:00',
      evidence: [{ id: 33, kind: 'VIOLATION', capturedAt: '2026-12-05T09:42:31', foregroundProcess: 'chrome.exe', foregroundTitle: 'Google', screens: 1, sizeBytes: 1000 }],
    },
  ],
  manualEvidence: [{ id: 40, kind: 'MANUAL', capturedAt: '2026-12-05T09:35:00', foregroundProcess: 'LabMaster.Agent.exe', foregroundTitle: null, screens: 2, sizeBytes: 900, requestedBy: 'teacher' }],
  ...over,
});

describe('mức rủi ro', () => {
  it('ngưỡng 0 / 1–29 / 30–59 / ≥ 60', () => {
    expect(riskLevelOf(0)).toBe('NONE');
    expect(riskLevelOf(null)).toBe('NONE');
    expect(riskLevelOf(1)).toBe('LOW');
    expect(riskLevelOf(29)).toBe('LOW');
    expect(riskLevelOf(30)).toBe('MEDIUM');
    expect(riskLevelOf(59)).toBe('MEDIUM');
    expect(riskLevelOf(60)).toBe('HIGH');
    expect(riskLevelOf(100)).toBe('HIGH');
    expect(RISK_LEVEL_LABEL.NONE).toBe('Không có dấu hiệu');
  });
  it('ghi chú cách tính dùng trọng số của Server', () => {
    expect(scoringNote({ VM_DETECTED: 50 })).toContain('Chạy trên máy ảo 50');
    expect(scoringNote(null)).toContain('Rời cửa sổ thi 10');
    expect(scoringNote(null)).toContain('tối đa 100');
  });
});

describe('fmtOffset', () => {
  it('Phút mm:ss, phút ≥ 60 vẫn cộng dồn, null → —', () => {
    expect(fmtOffset(750)).toBe('Phút 12:30');
    expect(fmtOffset(0)).toBe('Phút 00:00');
    expect(fmtOffset(5)).toBe('Phút 00:05');
    expect(fmtOffset(4503)).toBe('Phút 75:03');
    expect(fmtOffset(null)).toBe('—');
    expect(fmtOffset(-3)).toBe('Phút 00:00');
  });
});

describe('isSilentAlert', () => {
  it('chỉ INFO là im lặng; thiếu severity = WARN', () => {
    expect(isSilentAlert({ severity: 'INFO' })).toBe(true);
    expect(isSilentAlert({ severity: 'WARN' })).toBe(false);
    expect(isSilentAlert({})).toBe(false);
  });
});

describe('lọc / sắp xếp', () => {
  const list = [
    st(3, { riskScore: 10, riskLevel: 'LOW' }),
    st(10, { riskScore: 70, riskLevel: 'HIGH', pendingCount: 2 }),
    st(2, { riskScore: 70, riskLevel: 'HIGH' }),
    st(1, { studentName: 'Trần Đức Anh' }),
  ];
  it('điểm giảm dần rồi tên máy (số tự nhiên)', () => {
    expect(sortStudents(list).map((s) => s.computerId)).toEqual([2, 10, 3, 1]);
  });
  it('theo mức, chỉ chưa xem xét, tìm bỏ dấu', () => {
    expect(filterStudents(list, { level: 'HIGH', pendingOnly: false }).map((s) => s.computerId)).toEqual([2, 10]);
    expect(filterStudents(list, { level: 'ALL', pendingOnly: true }).map((s) => s.computerId)).toEqual([10]);
    expect(filterStudents(list, { level: 'ALL', pendingOnly: false, q: 'duc anh' }).map((s) => s.computerId)).toEqual([1]);
    expect(filterStudents(list, { level: 'ALL', pendingOnly: false, q: 'pc03' }).map((s) => s.computerId)).toEqual([3]);
  });
  it('upsertStudent thay đúng người và sắp lại', () => {
    const next = upsertStudent(list, st(1, { riskScore: 90, riskLevel: 'HIGH', studentName: 'X' }));
    expect(next[0].computerId).toBe(1);
    expect(next).toHaveLength(4);
    expect(upsertStudent(list, st(99))).toHaveLength(5);
  });
  it('chip loại vi phạm theo thứ tự nặng → nhẹ, bỏ số 0', () => {
    expect(countChips({ FOCUS_LOST: 3, VM_DETECTED: 1, USB_DEVICE: 0 })).toEqual([
      { type: 'VM_DETECTED', count: 1 },
      { type: 'FOCUS_LOST', count: 3 },
    ]);
    expect(countChips(null)).toEqual([]);
  });
});

describe('ảnh bằng chứng & điểm sau xử lý', () => {
  it('evidenceList gộp ảnh vi phạm + theo yêu cầu theo thời gian, tính phút thứ cho ảnh MANUAL', () => {
    const l = evidenceList(detail(), '2026-12-05T09:30:00');
    expect(l.map((x) => x.id)).toEqual([40, 33]);
    expect(l[0].type).toBeNull();
    expect(l[0].offsetSeconds).toBe(300);
    expect(l[1].type).toBe('FOCUS_LOST');
    expect(l[1].offsetSeconds).toBe(750);
  });
  it('finalScoreOf', () => {
    expect(finalScoreOf({ score: 8, verdict: 'CHEATING', voidScore: true })).toBe(0);
    expect(finalScoreOf({ score: 8, verdict: 'CHEATING', voidScore: false })).toBe(8);
    expect(finalScoreOf({ score: 8, finalScore: 0 })).toBe(0);
    expect(finalScoreOf({ score: null })).toBeNull();
  });
});

describe('sheet Excel "Gian lận"', () => {
  it('mỗi vi phạm 1 dòng (cả INFO), số cột khớp tiêu đề', () => {
    const s = buildIntegritySheet([detail(), { ...detail(), ...st(1), events: [], manualEvidence: [], breakdown: [] }]);
    expect(s.name).toBe(INTEGRITY_SHEET_NAME);
    expect(s.widths).toHaveLength(s.headers.length);
    expect(s.rows).toHaveLength(2);
    for (const r of s.rows) expect(r).toHaveLength(s.headers.length);
    const [info, warn] = s.rows;
    expect(info[0]).toBe(1);
    expect(info[1]).toBe('LAB01-PC05');
    expect(info[2]).toBe('Nguyễn Văn 5 (22IT5)');
    expect(info[3]).toBeInstanceOf(Date);
    expect(info[4]).toBe('00:01');
    expect(info[6]).toBe('Không tính điểm');
    expect(info[9]).toBe('Không');
    expect(warn[5]).toBe('Rời cửa sổ thi');
    expect(warn[8]).toBe('Đã bỏ qua (báo nhầm)');
    expect(warn[9]).toBe('Có');
  });
});

describe('captureSummary / mapLimit', () => {
  it('thông báo theo kết quả 19.6', () => {
    expect(captureSummary({ dispatched: [1, 2], skippedOffline: [], skippedRateLimited: [] })).toMatchObject({ kind: 'success', title: 'Đã gửi yêu cầu chụp màn hình tới 2 máy' });
    const w = captureSummary({ dispatched: [1], skippedOffline: [2], skippedRateLimited: [3] });
    expect(w.kind).toBe('warning');
    expect(w.body).toContain('1 máy ngoại tuyến');
    expect(w.body).toContain('1 máy vừa được chụp');
    expect(captureSummary({ dispatched: [], skippedOffline: [], skippedRateLimited: [] }).title).toBe('Không gửi được yêu cầu chụp');
  });
  it('mapLimit giữ thứ tự, giới hạn song song, lỗi → null', async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5], 2, async (x) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      if (x === 3) throw new Error('x');
      return x * 10;
    });
    expect(out).toEqual([10, 20, null, 40, 50]);
    expect(peak).toBe(2);
  });
});

describe('violationDetailText', () => {
  it('dịch chi tiết FOCUS_LOST của Agent cũ, giữ nguyên chi tiết khác', () => {
    expect(violationDetailText('Foreground window changed')).toBe('Chuyển sang cửa sổ khác ngoài bài thi');
    expect(violationDetailText('Screens=2')).toBe('Screens=2');
    expect(violationDetailText(null)).toBe('');
  });
});
