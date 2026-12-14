import { create } from 'zustand';
import type { AlertEvent, ResourceAlert, ResourceAlertEvent, RiskLevel } from '../api/types';
import { isSilentAlert } from '../lib/integrity';
import type { UsbEvent } from '../lib/computerEvents';
import { isUsbAlert, usbClassLabel, type UsbMark } from '../lib/usb';
import { onBeforeLogout } from './authStore';
import { snoozedNow } from '../lib/alertSnooze';
import { notifyDesktop } from '../lib/desktopNotify';
import { METRIC_LABEL, VIOLATION_LABEL } from '../lib/format';

export interface ActiveAlert extends AlertEvent {
  key: string;
  receivedAt: number;
}

/** Cảnh báo tài nguyên (v1.3, /topic/alerts) trong chuông thông báo. */
export interface ResourceFeedItem {
  key: string;
  alert: ResourceAlert;
  receivedAt: number;
}

/** v1.12: cắm thiết bị USB (mức WARN / CRIT) trong chuông. */
export interface UsbFeedItem {
  key: string;
  event: UsbEvent;
  receivedAt: number;
}

/** Mục trong chuông: vi phạm ca thi, cảnh báo tài nguyên hoặc thiết bị USB (v1.12). */
export type FeedItem = ({ kind: 'exam' } & ActiveAlert) | ({ kind: 'resource' } & ResourceFeedItem) | ({ kind: 'usb' } & UsbFeedItem);

const FEED_MAX = 50;

/**
 * Áp 1 sự kiện /topic/alerts lên danh sách chuông (hàm thuần).
 * OPENED mới → thêm đầu danh sách, +1 chưa đọc; OPENED trùng id (kết nối lại) → chỉ cập nhật.
 * RESOLVED / ACKED → cập nhật trạng thái mục đã có, không tăng chưa đọc, không thêm mục mới.
 */
export function applyResourceEvent(
  list: ResourceFeedItem[],
  unread: number,
  ev: ResourceAlertEvent,
  now = Date.now(),
): { list: ResourceFeedItem[]; unread: number } {
  const key = `res:${ev.alert.id}`;
  const i = list.findIndex((x) => x.key === key);
  if (i >= 0) {
    const next = list.slice();
    next[i] = { ...next[i], alert: ev.alert };
    return { list: next, unread };
  }
  if (ev.event !== 'OPENED') return { list, unread };
  return { list: [{ key, alert: ev.alert, receivedAt: now }, ...list].slice(0, FEED_MAX), unread: unread + 1 };
}

const ts = (iso: string) => {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
};

/**
 * Nạp cảnh báo tài nguyên ĐANG MỞ từ REST (`GET /alerts?status=OPEN`) khi đăng nhập / STOMP kết nối lại,
 * để chuông không trống sau khi mở lại app (hàm thuần).
 * - Chỉ thêm cảnh báo chưa có trong chuông (khử trùng với sự kiện `/topic/alerts` theo id) và chưa nhận RESOLVED
 *   trong lúc chờ phản hồi (`closed`). Thời điểm hiển thị = `startedAt`.
 * - Số chưa xem: + số cảnh báo mới thêm mà **chưa ai xác nhận** (đã xác nhận = đã có người xem).
 * - `complete` (danh sách không bị cắt bởi `limit`): mục đang OPEN trong chuông mà không còn trong danh sách
 *   → đã đóng lúc mất kết nối → đánh dấu RESOLVED.
 */
export function seedResourceAlerts(
  list: ResourceFeedItem[],
  unread: number,
  open: ResourceAlert[],
  opts: { closed?: ReadonlySet<number>; complete?: boolean; now?: number; muted?: (computerId: number) => boolean } = {},
): { list: ResourceFeedItem[]; unread: number } {
  const openIds = new Set(open.map((a) => a.id));
  let changed = false;
  let next = list.map((x) => {
    if (opts.complete && x.alert.status === 'OPEN' && !openIds.has(x.alert.id)) {
      changed = true;
      return { ...x, alert: { ...x.alert, status: 'RESOLVED' as const } };
    }
    return x;
  });
  const have = new Set(list.map((x) => x.alert.id));
  const add = open.filter((a) => a.status === 'OPEN' && !have.has(a.id) && !opts.closed?.has(a.id));
  if (!add.length && !changed) return { list, unread };
  next = [...next, ...add.map((a) => ({ key: `res:${a.id}`, alert: a, receivedAt: ts(a.startedAt) || (opts.now ?? Date.now()) }))]
    .sort((a, b) => b.receivedAt - a.receivedAt)
    .slice(0, FEED_MAX);
  // FT-07: máy đang tạm hoãn không làm tăng số chưa xem (giống pushResource)
  return { list: next, unread: unread + add.filter((a) => !a.acknowledgedBy && !opts.muted?.(a.computerId)).length };
}

/** Gộp vi phạm ca thi + cảnh báo tài nguyên + thiết bị USB, mới nhất trước. */
export function mergeFeed(exam: ActiveAlert[], resource: ResourceFeedItem[], limit = FEED_MAX, usb: UsbFeedItem[] = []): FeedItem[] {
  const all: FeedItem[] = [
    ...exam.map((a) => ({ kind: 'exam' as const, ...a })),
    ...resource.map((r) => ({ kind: 'resource' as const, ...r })),
    ...usb.map((u) => ({ kind: 'usb' as const, ...u })),
  ];
  return all.sort((a, b) => b.receivedAt - a.receivedAt).slice(0, limit);
}

interface AlertState {
  /** Popup đỏ đang hiện (tối đa 6). */
  alerts: ActiveAlert[];
  /** Lịch sử cảnh báo trong phiên đăng nhập (chuông thông báo, trang Tổng quan) – tối đa 50, mới nhất trước. */
  history: ActiveAlert[];
  /** Cảnh báo tài nguyên (CPU/RAM/Đĩa vượt ngưỡng) nhận trong phiên – tối đa 50, mới nhất trước. */
  resource: ResourceFeedItem[];
  /**
   * Số mục chưa xem trong chuông: vi phạm ca thi mới + cảnh báo tài nguyên mới mở (live `OPENED`, hoặc nạp từ REST
   * mà chưa ai xác nhận). Mở chuông → về 0.
   */
  unread: number;
  /** computerId → thời điểm vi phạm gần nhất (ms) – thẻ nhấp nháy đỏ 60s. */
  flashing: Record<number, number>;
  /** v1.12: cắm thiết bị USB mức WARN / CRIT nhận trong phiên – tối đa 50, mới nhất trước. */
  usb: UsbFeedItem[];
  /** v1.12: computerId → lần cắm USB gần nhất (huy hiệu thẻ máy 10 phút). */
  usbMarks: Record<number, UsbMark>;
  /** v1.15: computerId → điểm / mức rủi ro mới nhất (từ `riskLevel` trong alerts) – huy hiệu "Rủi ro cao/TB" trên thẻ máy. */
  risk: Record<number, RiskMark>;
  /** v1.12: sự kiện USB từ /topic/computers/events. Trả true khi là mục mới cần thông báo. */
  pushUsb: (e: UsbEvent) => boolean;
  push: (a: AlertEvent) => void;
  pushResource: (e: ResourceAlertEvent) => void;
  /** Nạp cảnh báo đang mở từ REST (xem `seedResourceAlerts`). */
  seedResource: (open: ResourceAlert[], complete: boolean) => void;
  /** UX-06: giảng viên bấm "Đã xem" → thẻ máy thôi báo đỏ. */
  acknowledge: (computerId: number) => void;
  dismiss: (key: string) => void;
  dismissAll: () => void;
  markRead: () => void;
}

export interface RiskMark {
  examId: number;
  level: RiskLevel;
  score: number | null;
  at: number;
}

const FLASH_MS = 60_000;
const seen = new Set<string>();
/** id cảnh báo tài nguyên đã nhận RESOLVED trong phiên – phản hồi REST đến muộn không được mở lại chúng. */
const closedResource = new Set<number>();
let audio: HTMLAudioElement | null = null;
let lastSound = 0;

function playAlarm() {
  // Đang mở cả Dashboard watcher lẫn trang ca thi → chỉ phát 1 lần (khử trùng theo key + chặn 1.5s).
  const now = Date.now();
  // UX-06: gộp vi phạm dồn dập (nhiều máy / nhiều loại cùng lúc) thành 1 tiếng còi mỗi 5 giây.
  if (now - lastSound < 5000) return;
  lastSound = now;
  try {
    audio ??= new Audio(new URL('../assets/alert.wav', import.meta.url).href);
    audio.currentTime = 0;
    void audio.play().catch(() => {});
  } catch {
    /* thiết bị âm thanh không sẵn sàng */
  }
}

export const useAlerts = create<AlertState>((set) => ({
  alerts: [],
  history: [],
  resource: [],
  unread: 0,
  flashing: {},
  usb: [],
  usbMarks: {},
  risk: {},
  pushUsb: (e) => {
    if (!isUsbAlert(e)) return false;
    const key = `usb:${e.computerId}:${e.at}:${e.name ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    const now = Date.now();
    set((s) => ({
      usb: [{ key, event: e, receivedAt: now }, ...s.usb].slice(0, FEED_MAX),
      unread: s.unread + 1,
      usbMarks: { ...s.usbMarks, [e.computerId]: { severity: e.severity as 'WARN' | 'CRIT', at: now, label: usbClassLabel(e.deviceClass) } },
    }));
    return true;
  },
  pushResource: (e) =>
    set((s) => {
      if (e.event === 'RESOLVED') closedResource.add(e.alert.id);
      // FT-07: máy đang tạm hoãn → vẫn ghi vào danh sách, không tăng chưa xem, không thông báo desktop
      const snoozed = snoozedNow(e.alert.computerId);
      const r = applyResourceEvent(s.resource, s.unread, e);
      if (r.list === s.resource) return s;
      if (!snoozed && r.unread > s.unread)
        notifyDesktop(`${e.alert.computerName}: ${METRIC_LABEL[e.alert.metric]} vượt ngưỡng`, `Đang ở ${Math.round(e.alert.peakPercent)}% (ngưỡng ${Math.round(e.alert.thresholdPercent)}%)`, 'resource');
      return { resource: r.list, unread: snoozed ? s.unread : r.unread };
    }),
  seedResource: (open, complete) =>
    set((s) => {
      const r = seedResourceAlerts(s.resource, s.unread, open, { closed: closedResource, complete, muted: snoozedNow });
      return r.list === s.resource ? s : { resource: r.list, unread: r.unread };
    }),
  push: (a) => {
    const key = `${a.examId}:${a.computerId}:${a.violationType}:${a.detectedAt}`;
    if (seen.has(key)) return;
    seen.add(key);
    // v1.15: điểm rủi ro mới của máy (cả vi phạm INFO cũng có thể gửi kèm).
    if (a.riskLevel) {
      const mark: RiskMark = { examId: a.examId, level: a.riskLevel, score: a.riskScore ?? null, at: Date.now() };
      set((s) => ({ risk: { ...s.risk, [a.computerId]: mark } }));
    }
    // v1.15: vi phạm INFO (chỉ ghi nhận, vd. quét lúc phát đề) → không hú còi, không popup, không nhấp nháy thẻ.
    if (isSilentAlert(a)) return;
    playAlarm();
    notifyDesktop(`Vi phạm: ${a.computerName}`, VIOLATION_LABEL[a.violationType] ?? a.violationType, 'violation');
    const item = { ...a, key, receivedAt: Date.now() };
    set((s) => ({
      alerts: [item, ...s.alerts].slice(0, 6),
      history: [item, ...s.history].slice(0, FEED_MAX),
      unread: s.unread + 1,
      flashing: { ...s.flashing, [a.computerId]: Date.now() },
    }));
    setTimeout(() => {
      set((s) => {
        const t = s.flashing[a.computerId];
        if (!t || Date.now() - t < FLASH_MS - 50) return s;
        const { [a.computerId]: _, ...rest } = s.flashing;
        return { flashing: rest };
      });
    }, FLASH_MS);
  },
  acknowledge: (computerId) =>
    set((s) => {
      if (!s.flashing[computerId]) return s;
      const { [computerId]: _, ...rest } = s.flashing;
      return { flashing: rest };
    }),
  dismiss: (key) => set((s) => ({ alerts: s.alerts.filter((x) => x.key !== key) })),
  dismissAll: () => set({ alerts: [] }),
  markRead: () => set({ unread: 0 }),
}));

// Đăng xuất → không để cảnh báo/thẻ nhấp nháy của phiên trước hiện lại cho người đăng nhập sau.
onBeforeLogout(() => {
  closedResource.clear();
  useAlerts.setState({ alerts: [], history: [], resource: [], unread: 0, flashing: {}, usb: [], usbMarks: {}, risk: {} });
});

/** v1.15: mức rủi ro mới nhất của 1 máy (undefined = chưa có). */
export const useRiskOf = (computerId: number) => useAlerts((s) => s.risk[computerId]);
