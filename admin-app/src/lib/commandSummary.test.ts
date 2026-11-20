import { describe, expect, it } from 'vitest';
import type { CommandResult } from '../api/types';
import { nameLookup, summarize, summarizeMessage, summarizeWake } from './commandSummary';

const names = nameLookup([
  { id: 1, computerName: 'PC01' },
  { id: 2, computerName: 'PC02' },
  { id: 3, computerName: 'PC03' },
  { id: 4, computerName: 'PC04' },
]);
const res = (over: Partial<CommandResult>): CommandResult => ({
  success: true,
  dispatched: [],
  skippedOffline: [],
  skippedInExam: [],
  skippedOnline: [],
  message: '',
  ...over,
});

describe('nameLookup', () => {
  it('tối đa 3 tên + "và N máy khác", ID lạ thành #id', () => {
    expect(names([1, 2])).toBe('PC01, PC02');
    expect(names([1, 2, 3, 4])).toBe('PC01, PC02, PC03 và 1 máy khác');
    expect(names([99])).toBe('#99');
  });
});

describe('summarize', () => {
  it('liệt kê máy bỏ qua', () => {
    expect(summarize(res({ dispatched: [1, 2], skippedOffline: [3], skippedInExam: [4] }), names)).toBe(
      '2 máy đã nhận lệnh · 1 máy ngoại tuyến (PC03) · 1 máy đang thi (PC04)',
    );
  });
});

describe('summarizeWake', () => {
  it('gửi được + có máy đang bật', () => {
    const s = summarizeWake(res({ dispatched: [1, 2], skippedOnline: [3] }), names);
    expect(s.tone).toBe('success');
    expect(s.title).toBe('Đã gửi lệnh bật 2 máy');
    expect(s.body).toBe(
      'Đã gửi gói Wake-on-LAN tới 2 máy (PC01, PC02). Máy sẽ trực tuyến sau khi khởi động xong, thường mất 1–2 phút. Bỏ qua 1 máy đang bật: PC03.',
    );
  });
  it('không máy nào cần bật', () => {
    const s = summarizeWake(res({ skippedOnline: [1, 2, 3, 4] }), names);
    expect(s.tone).toBe('info');
    expect(s.title).toBe('Không có máy nào cần bật');
    expect(s.body).toBe('Bỏ qua 4 máy đang bật: PC01, PC02, PC03 và 1 máy khác.');
  });
  it('gửi UDP thất bại → nằm trong skippedOffline', () => {
    const s = summarizeWake(res({ dispatched: [1], skippedOffline: [2] }), names);
    expect(s.body).toContain('Không gửi được tới 1 máy: PC02.');
  });
  it('tất cả gửi thất bại → lỗi', () => {
    const s = summarizeWake(res({ skippedOffline: [2] }), names);
    expect(s.tone).toBe('error');
    expect(s.title).toBe('Không gửi được lệnh bật máy');
  });
  it('Server cũ không có skippedOnline vẫn chạy', () => {
    const { skippedOnline: _, ...old } = res({ dispatched: [1] });
    expect(summarizeWake(old as CommandResult, names).body).toContain('tới 1 máy (PC01)');
  });
});

describe('summarizeMessage', () => {
  it('nêu số máy nhận và máy ngoại tuyến', () => {
    expect(summarizeMessage(res({ dispatched: [1, 2], skippedOffline: [3] }), names)).toBe('Đã gửi tới 2 máy · 1 máy ngoại tuyến không nhận được (PC03)');
    expect(summarizeMessage(res({ dispatched: [1] }), names)).toBe('Đã gửi tới 1 máy');
  });
});
