import type { Computer } from '../api/types';

// v1.7 – tổng hợp chất lượng nhận trình chiếu của các máy đang được chiếu (hàm thuần, có test).

/** Số đo cũ hơn 6 s (Agent báo mỗi 2 s) coi như không còn giá trị. */
export const RX_FRESH_MS = 6000;

export type RxState = 'OK' | 'DEGRADED' | 'NO_SIGNAL' | 'UNKNOWN';

export function rxState(c: Computer, now: number): RxState {
  const r = c.broadcastRx;
  if (!r || now - r.at > RX_FRESH_MS) return 'UNKNOWN';
  return r.state;
}

/**
 * Máy đang được chiếu (targets = null → mọi máy online của phòng, trừ máy nguồn) → đếm theo trạng thái nhận hình.
 * Máy OFFLINE / đang thi / đang khóa không tính (không hiện màn hình bài giảng).
 */
export function receptionSummary(computers: readonly Computer[], targets: number[] | null, sourceId: number | null, now: number) {
  const set = targets ? new Set(targets) : null;
  const watched = computers.filter((c) => c.status === 'ONLINE' && c.id !== sourceId && (!set || set.has(c.id)));
  const by: Record<RxState, Computer[]> = { OK: [], DEGRADED: [], NO_SIGNAL: [], UNKNOWN: [] };
  for (const c of watched) by[rxState(c, now)].push(c);
  return { total: watched.length, ok: by.OK.length, degraded: by.DEGRADED, noSignal: by.NO_SIGNAL, unknown: by.UNKNOWN.length };
}
