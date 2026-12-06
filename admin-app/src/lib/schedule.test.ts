import { describe, expect, it } from 'vitest';
import type { ScheduleInput } from '../api/types';
import { TEACHING_SCHEDULE_ACTIONS, actionsFor, daysToMask, isTeachingScheduleAction, formatDays, formatNextRun, formatRecurrence, jsDayToDow, maskToDays, normTime, paramsFor, validateSchedule } from './schedule';

const NOW = new Date(2026, 10, 13, 10, 0, 0); // T6 13/11/2026

describe('daysOfWeek: 1 = T2 … 7 = CN, bitmask T2 = 1 … CN = 64', () => {
  it('Date.getDay → 1..7', () => {
    expect(jsDayToDow(0)).toBe(7);
    expect(jsDayToDow(1)).toBe(1);
    expect(jsDayToDow(6)).toBe(6);
  });
  it('mask khứ hồi', () => {
    expect(daysToMask([1])).toBe(1);
    expect(daysToMask([7])).toBe(64);
    expect(daysToMask([1, 2, 3, 4, 5])).toBe(31);
    expect(daysToMask([1, 2, 3, 4, 5, 6, 7])).toBe(127);
    expect(maskToDays(31)).toEqual([1, 2, 3, 4, 5]);
    expect(maskToDays(65)).toEqual([1, 7]);
  });
});

describe('formatDays / formatRecurrence', () => {
  it('dải liên tiếp ≥ 3 ngày gộp bằng gạch', () => {
    expect(formatDays([1, 2, 3, 4, 5])).toBe('T2–T6');
    expect(formatDays([5, 1, 3])).toBe('T2, T4, T6');
    expect(formatDays([1, 2])).toBe('T2, T3');
    expect(formatDays([1, 2, 3, 6, 7])).toBe('T2–T4, T7, CN');
    expect(formatDays([1, 2, 3, 4, 5, 6, 7])).toBe('Hằng ngày');
    expect(formatDays([])).toBe('—');
  });
  it('hằng tuần / một lần', () => {
    expect(formatRecurrence({ daysOfWeek: [1, 2, 3, 4, 5], runDate: null, runTime: '07:00:00' }, NOW)).toBe('T2–T6 07:00');
    expect(formatRecurrence({ daysOfWeek: null, runDate: '2026-11-20', runTime: '7:05' }, NOW)).toBe('20/11 07:05');
    expect(formatRecurrence({ daysOfWeek: null, runDate: '2027-01-02', runTime: '08:00' }, NOW)).toBe('02/01/2027 08:00');
    expect(normTime('06:45:00')).toBe('06:45');
  });
});

describe('formatNextRun', () => {
  it('hôm nay / ngày mai / thứ + ngày', () => {
    expect(formatNextRun('2026-11-13T17:30:00', NOW)).toBe('Hôm nay 17:30');
    expect(formatNextRun('2026-11-14T06:45:00', NOW)).toBe('Ngày mai 06:45');
    expect(formatNextRun('2026-11-16T06:45:00', NOW)).toBe('T2 16/11 06:45');
    expect(formatNextRun('2026-11-22T06:45:00', NOW)).toBe('CN 22/11 06:45');
    expect(formatNextRun(null, NOW)).toBe('—');
  });
});

describe('validateSchedule / paramsFor', () => {
  const base: ScheduleInput = { roomId: 1, name: 'Bật máy', action: 'WAKE_ON_LAN', daysOfWeek: [1], runDate: null, runTime: '06:45', examId: null, params: null, enabled: true };
  it('hợp lệ', () => expect(validateSchedule(base, NOW)).toEqual({}));
  it('thiếu tên, không có ngày, giờ sai', () => {
    const e = validateSchedule({ ...base, name: ' ', daysOfWeek: [], runTime: '' }, NOW);
    expect(Object.keys(e).sort()).toEqual(['days', 'name', 'runTime']);
  });
  it('một lần ở quá khứ', () => {
    expect(validateSchedule({ ...base, daysOfWeek: null, runDate: '2026-11-12' }, NOW).runDate).toBeTruthy();
    expect(validateSchedule({ ...base, daysOfWeek: null, runDate: '2026-11-13' }, NOW).runDate).toBeUndefined();
  });
  it('ca thi bắt buộc với START_EXAM', () => {
    expect(validateSchedule({ ...base, action: 'START_EXAM' }, NOW).examId).toBeTruthy();
    expect(validateSchedule({ ...base, action: 'START_EXAM', examId: 3 }, NOW).examId).toBeUndefined();
  });
  it('FOCUS_ON: WHITELIST rỗng → lỗi', () => {
    expect(validateSchedule({ ...base, action: 'FOCUS_ON', params: { mode: 'WHITELIST', processes: [] } }, NOW).params).toBeTruthy();
    expect(validateSchedule({ ...base, action: 'FOCUS_ON', params: { mode: 'BLACKLIST', processes: ['zalo.exe'] } }, NOW).params).toBeUndefined();
  });
  it('chỉ gửi tham số của đúng hành động', () => {
    expect(paramsFor({ ...base, params: { message: 'x' } })).toBeNull();
    expect(paramsFor({ ...base, action: 'LOCK_SCREEN', params: { message: '  Hết giờ ' } })).toEqual({ message: 'Hết giờ' });
    expect(paramsFor({ ...base, action: 'START_SESSION', params: { title: '' } })).toBeNull();
    expect(paramsFor({ ...base, action: 'FOCUS_ON', params: { mode: 'BLACKLIST', processes: ['a.exe'], message: '' } })).toEqual({
      mode: 'BLACKLIST',
      processes: ['a.exe'],
      message: null,
    });
  });
  it('SHUTDOWN chỉ ADMIN', () => {
    expect(actionsFor(false)).not.toContain('SHUTDOWN');
    expect(actionsFor(true)).toContain('SHUTDOWN');
  });
  it('ADMIN chỉ tạo lịch vận hành; giảng viên giữ nguyên mọi hành động giảng dạy', () => {
    expect(actionsFor(true)).toEqual(['WAKE_ON_LAN', 'SHUTDOWN', 'LOCK_SCREEN', 'UNLOCK_SCREEN']);
    expect(actionsFor(false)).toEqual(['WAKE_ON_LAN', 'LOCK_SCREEN', 'UNLOCK_SCREEN', 'START_EXAM', 'END_EXAM', 'START_SESSION', 'END_SESSION', 'FOCUS_ON', 'FOCUS_OFF']);
  });
  it('isTeachingScheduleAction', () => {
    for (const a of TEACHING_SCHEDULE_ACTIONS) expect(isTeachingScheduleAction(a)).toBe(true);
    for (const a of ['WAKE_ON_LAN', 'SHUTDOWN', 'LOCK_SCREEN', 'UNLOCK_SCREEN'] as const) expect(isTeachingScheduleAction(a)).toBe(false);
    expect(TEACHING_SCHEDULE_ACTIONS).toHaveLength(6);
  });
});
