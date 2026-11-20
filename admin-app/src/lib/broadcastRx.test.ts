import { describe, expect, it } from 'vitest';
import type { Computer } from '../api/types';
import { receptionSummary, rxState } from './broadcastRx';

const pc = (id: number, status: Computer['status'], rx?: Computer['broadcastRx']): Computer => ({
  id,
  computerName: `PC${id}`,
  ipAddress: '',
  macAddress: '',
  status,
  specs: null,
  lastHeartbeat: null,
  latestMetrics: null,
  broadcastRx: rx,
});
const now = 100_000;
const rx = (state: 'OK' | 'DEGRADED' | 'NO_SIGNAL', at = now - 1000) => ({ fps: 8, lossPercent: 0, lastFrameAgeMs: 100, state, at });

describe('nhận trình chiếu (v1.7)', () => {
  it('rxState: số đo cũ > 6 s = chưa rõ', () => {
    expect(rxState(pc(1, 'ONLINE', rx('OK')), now)).toBe('OK');
    expect(rxState(pc(1, 'ONLINE', rx('OK', now - 7000)), now)).toBe('UNKNOWN');
    expect(rxState(pc(1, 'ONLINE'), now)).toBe('UNKNOWN');
  });
  it('receptionSummary: chỉ máy online được chiếu, bỏ máy nguồn', () => {
    const cs = [pc(1, 'ONLINE', rx('OK')), pc(2, 'ONLINE', rx('NO_SIGNAL')), pc(3, 'ONLINE', rx('DEGRADED')), pc(4, 'OFFLINE', rx('OK')), pc(5, 'ONLINE', rx('OK')), pc(6, 'ONLINE')];
    const all = receptionSummary(cs, null, 5, now);
    expect(all.total).toBe(4);
    expect(all.ok).toBe(1);
    expect(all.noSignal.map((c) => c.id)).toEqual([2]);
    expect(all.degraded.map((c) => c.id)).toEqual([3]);
    expect(all.unknown).toBe(1);
    expect(receptionSummary(cs, [1, 2], null, now).total).toBe(2);
  });
});
