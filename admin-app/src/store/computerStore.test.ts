import { describe, expect, it } from 'vitest';
import type { Computer, StatusEvent } from '../api/types';
import { applyStatus, useComputers } from './computerStore';

const pc = (id: number, name: string, status: Computer['status'] = 'ONLINE'): Computer => ({
  id,
  computerName: name,
  ipAddress: `10.0.0.${id}`,
  macAddress: '',
  status,
  specs: null,
  lastHeartbeat: '2026-11-10T08:00:00Z',
  latestMetrics: { cpuPercent: 10, ramPercent: 20, diskPercent: 30 },
});
const ev = (computerId: number, roomId: number, status: StatusEvent['status'], name = `PC${computerId}`): StatusEvent => ({
  computerId,
  roomId,
  computerName: name,
  status,
  ipAddress: '',
  timestamp: '2026-11-10T08:00:05Z',
});

describe('applyStatus', () => {
  it('cập nhật trạng thái, xóa metrics khi OFFLINE', () => {
    const m = { 1: pc(1, 'PC1') };
    const order = applyStatus(m, [1], ev(1, 7, 'OFFLINE'), 7);
    expect(order).toEqual([1]);
    expect(m[1].status).toBe('OFFLINE');
    expect(m[1].latestMetrics).toBeNull();
    expect(m[1].ipAddress).toBe('10.0.0.1');
  });
  it('thêm máy mới đúng phòng (sắp theo tên), bỏ qua máy phòng khác', () => {
    const m: Record<number, Computer> = { 1: pc(1, 'PC10') };
    expect(applyStatus(m, [1], ev(2, 7, 'ONLINE', 'PC2'), 7)).toEqual([2, 1]);
    expect(applyStatus(m, [2, 1], ev(3, 8, 'ONLINE'), 7)).toEqual([2, 1]);
    expect(m[3]).toBeUndefined();
  });
  it('máy chuyển sang phòng khác → bỏ khỏi lưới', () => {
    const m = { 1: pc(1, 'PC1'), 2: pc(2, 'PC2') };
    expect(applyStatus(m, [1, 2], ev(1, 8, 'ONLINE'), 7)).toEqual([2]);
    expect(m[1]).toBeUndefined();
  });
});

describe('setComputers replay', () => {
  it('sự kiện nhận trong lúc chờ REST không bị snapshot cũ ghi đè', () => {
    useComputers.getState().setRoom(7);
    useComputers.getState().setComputers(7, [pc(1, 'PC1', 'ONLINE'), pc(2, 'PC2', 'ONLINE')], [ev(1, 7, 'LOCKED'), ev(3, 7, 'ONLINE')]);
    const st = useComputers.getState();
    expect(st.computers[1].status).toBe('LOCKED');
    expect(st.computers[2].status).toBe('ONLINE');
    expect(st.order).toEqual([1, 2, 3]);
    expect(st.loaded).toBe(true);
  });
});
