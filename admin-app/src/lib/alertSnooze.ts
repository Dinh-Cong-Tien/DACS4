// FT-07 – tạm hoãn cảnh báo tài nguyên theo máy (vd. máy đang chạy biên dịch nặng có chủ đích): trong thời gian hoãn,
// cảnh báo của máy đó không tăng số chưa xem ở chuông, không bật thông báo desktop, không vào hàng "Cần chú ý".
import { create } from 'zustand';

const KEY = 'labmaster.alertSnooze';
export const SNOOZE_CHOICES = [15, 60, 240] as const;

function load(): Record<number, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>;
    const now = Date.now();
    return Object.fromEntries(Object.entries(raw).filter(([, until]) => until > now).map(([k, v]) => [Number(k), v]));
  } catch {
    return {};
  }
}

export const useSnooze = create<{ until: Record<number, number> }>(() => ({ until: load() }));

function persist(until: Record<number, number>) {
  useSnooze.setState({ until });
  try {
    localStorage.setItem(KEY, JSON.stringify(until));
  } catch {
    /* bỏ qua */
  }
}

export function snooze(computerId: number, minutes: number, now = Date.now()) {
  persist({ ...useSnooze.getState().until, [computerId]: now + minutes * 60_000 });
}

export function unsnooze(computerId: number) {
  const { [computerId]: _gone, ...rest } = useSnooze.getState().until;
  persist(rest);
}

export function isSnoozed(until: Record<number, number>, computerId: number, now = Date.now()): boolean {
  return (until[computerId] ?? 0) > now;
}

export const snoozedNow = (computerId: number) => isSnoozed(useSnooze.getState().until, computerId);
