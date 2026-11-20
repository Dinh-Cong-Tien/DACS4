import { describe, expect, it } from 'vitest';
import type { ResourceAlert } from '../api/types';
import { alertDurationSeconds, applyAlertEvent } from './alerts';
import { fmtDuration } from './format';

const a = (id: number, over: Partial<ResourceAlert> = {}): ResourceAlert => ({
  id,
  computerId: 1,
  computerName: 'PC01',
  roomId: 1,
  metric: 'CPU',
  thresholdPercent: 90,
  peakPercent: 95,
  status: 'OPEN',
  startedAt: `2026-11-11T09:${String(10 + id).padStart(2, '0')}:00`,
  resolvedAt: null,
  acknowledgedBy: null,
  acknowledgedAt: null,
  ...over,
});

describe('applyAlertEvent', () => {
  it('OPENED → thêm đầu danh sách, không trùng', () => {
    const l1 = applyAlertEvent([a(1)], { event: 'OPENED', alert: a(2) }, { status: 'OPEN' });
    expect(l1.map((x) => x.id)).toEqual([2, 1]);
    const l2 = applyAlertEvent(l1, { event: 'OPENED', alert: a(2) }, { status: 'OPEN' });
    expect(l2).toHaveLength(2);
  });
  it('RESOLVED: chế độ Đang mở → bỏ; chế độ Tất cả → cập nhật', () => {
    const resolved = a(1, { status: 'RESOLVED', resolvedAt: '2026-11-11T09:20:00' });
    expect(applyAlertEvent([a(1), a(2)], { event: 'RESOLVED', alert: resolved }, { status: 'OPEN' }).map((x) => x.id)).toEqual([2]);
    const all = applyAlertEvent([a(2), a(1)], { event: 'RESOLVED', alert: resolved }, { status: 'ALL' });
    expect(all.find((x) => x.id === 1)?.status).toBe('RESOLVED');
  });
  it('ACKED cập nhật người xác nhận', () => {
    const l = applyAlertEvent([a(1)], { event: 'ACKED', alert: a(1, { acknowledgedBy: 'teacher' }) }, { status: 'OPEN' });
    expect(l[0].acknowledgedBy).toBe('teacher');
  });
  it('lọc theo máy', () => {
    const list = [a(1)];
    expect(applyAlertEvent(list, { event: 'OPENED', alert: a(3, { computerId: 7 }) }, { status: 'ALL', computerId: 1 })).toBe(list);
  });
});

describe('alertDurationSeconds / fmtDuration', () => {
  it('đang mở tính tới now, đã đóng tính tới resolvedAt', () => {
    const open = a(1, { startedAt: '2026-11-11T09:00:00' });
    expect(alertDurationSeconds(open, new Date('2026-11-11T09:02:30').getTime())).toBe(150);
    const closed = a(1, { startedAt: '2026-11-11T09:00:00', resolvedAt: '2026-11-11T10:30:00', status: 'RESOLVED' });
    expect(fmtDuration(alertDurationSeconds(closed))).toBe('1 giờ 30 phút');
  });
  it('fmtDuration', () => {
    expect(fmtDuration(45)).toBe('45 giây');
    expect(fmtDuration(120)).toBe('2 phút');
    expect(fmtDuration(90)).toBe('1 phút 30 giây');
    expect(fmtDuration(3600)).toBe('1 giờ');
  });
});
