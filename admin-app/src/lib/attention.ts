// FT-03 – hàng đợi "Cần chú ý" của trang Giám sát (hàm thuần, có test).
// Gộp mọi tín hiệu cần giảng viên xử lý vào một danh sách, sắp theo mức độ, để không phải dò từng thẻ máy.
import type { AlertMetric, Computer, RaisedHand, ViolationType } from '../api/types';
import { METRIC_LABEL, VIOLATION_LABEL } from './format';
import { appsOf } from './appNames';
import { watchHit } from './appWatch';

export type AttentionKind = 'violation' | 'hand' | 'usb' | 'app' | 'offline' | 'resource' | 'unread';
export type AttentionTone = 'crit' | 'warn' | 'info';

export interface AttentionItem {
  key: string;
  kind: AttentionKind;
  tone: AttentionTone;
  /** null = mục gộp nhiều máy (vd. máy rớt mạng khi đang thi). */
  computerId: number | null;
  title: string;
  detail: string;
  /** epoch ms – dùng để sắp các mục cùng mức (cũ trước: chờ lâu hơn xử lý trước). */
  at: number;
}

export interface AttentionInput {
  computers: Record<number, Computer | undefined>;
  /** computerId → lúc vi phạm gần nhất (thẻ đang báo đỏ, chưa bấm "Đã xem"). */
  flashing: Record<number, number>;
  /** Vi phạm gần nhất theo máy (để ghi loại vi phạm). */
  violations: { computerId: number; violationType: ViolationType; receivedAt: number }[];
  hands: RaisedHand[];
  usb: Record<number, { severity: 'WARN' | 'CRIT'; at: number; label: string } | null | undefined>;
  resource: { computerId: number; computerName: string; metric: AlertMetric; peakPercent: number; status: string; acknowledgedAt: string | null; startedAt: string }[];
  unread: Record<number, number>;
  /** Đang có ca thi / buổi học → máy ngoại tuyến đáng chú ý (ngoài giờ thì máy tắt là bình thường). */
  inSession: boolean;
  /** Chỉ xét máy thuộc phòng đang xem. */
  roomIds: ReadonlySet<number>;
  /** v1.22: computerId → từ khóa "ứng dụng cần để ý" khớp ứng dụng đang dùng (lib/appWatch). */
  apps?: ReadonlyMap<number, string>;
}

const TONE_RANK: Record<AttentionTone, number> = { crit: 0, warn: 1, info: 2 };
const KIND_RANK: Record<AttentionKind, number> = { violation: 0, hand: 1, usb: 2, app: 3, offline: 4, resource: 5, unread: 6 };

const t = (iso: string) => {
  const v = new Date(iso).getTime();
  return Number.isFinite(v) ? v : 0;
};

export function buildAttention(i: AttentionInput): AttentionItem[] {
  const out: AttentionItem[] = [];
  const name = (id: number, fallback?: string) => i.computers[id]?.computerName ?? fallback ?? `#${id}`;
  const inRoom = (id: number) => i.roomIds.has(id);

  for (const [k, at] of Object.entries(i.flashing)) {
    const id = Number(k);
    if (!inRoom(id)) continue;
    const v = i.violations.find((x) => x.computerId === id);
    out.push({
      key: `v:${id}`,
      kind: 'violation',
      tone: 'crit',
      computerId: id,
      title: name(id),
      detail: v ? `Vi phạm: ${VIOLATION_LABEL[v.violationType] ?? v.violationType}` : 'Vi phạm trong giờ thi',
      at,
    });
  }
  for (const h of i.hands) {
    if (!inRoom(h.computerId)) continue;
    out.push({
      key: `h:${h.computerId}`,
      kind: 'hand',
      tone: 'warn',
      computerId: h.computerId,
      title: name(h.computerId, h.computerName),
      detail: h.note ? `Giơ tay: “${h.note}”` : h.studentName ? `${h.studentName} giơ tay` : 'Giơ tay cần hỗ trợ',
      at: t(h.raisedAt),
    });
  }
  for (const [k, mark] of Object.entries(i.usb)) {
    const id = Number(k);
    if (!mark || !inRoom(id)) continue;
    out.push({
      key: `u:${id}`,
      kind: 'usb',
      tone: mark.severity === 'CRIT' ? 'crit' : 'warn',
      computerId: id,
      title: name(id),
      detail: `Cắm thiết bị USB: ${mark.label}`,
      at: mark.at,
    });
  }
  for (const [id, word] of i.apps ?? []) {
    if (!inRoom(id)) continue;
    const c = i.computers[id];
    const app = c ? (appsOf(c).find((a) => watchHit(a, [word])) ?? c.activeApp) : null;
    const title = app?.title ? ` – ${app.title.length > 60 ? app.title.slice(0, 59) + '…' : app.title}` : '';
    out.push({ key: `a:${id}`, kind: 'app', tone: 'warn', computerId: id, title: name(id), detail: `Đang mở ${word}${title}`, at: 0 });
  }
  if (i.inSession) {
    const off = [...i.roomIds].filter((id) => i.computers[id]?.status === 'OFFLINE');
    if (off.length) {
      const names = off.slice(0, 4).map((id) => name(id)).join(', ') + (off.length > 4 ? ` và ${off.length - 4} máy khác` : '');
      out.push({ key: 'offline', kind: 'offline', tone: 'warn', computerId: null, title: `${off.length} máy ngoại tuyến`, detail: names, at: 0 });
    }
  }
  const seenRes = new Set<number>();
  for (const r of i.resource) {
    if (r.status !== 'OPEN' || r.acknowledgedAt || !inRoom(r.computerId) || seenRes.has(r.computerId)) continue;
    seenRes.add(r.computerId);
    out.push({
      key: `r:${r.computerId}`,
      kind: 'resource',
      tone: 'info',
      computerId: r.computerId,
      title: name(r.computerId, r.computerName),
      detail: `${METRIC_LABEL[r.metric]} vượt ngưỡng (đỉnh ${Math.round(r.peakPercent)}%)`,
      at: t(r.startedAt),
    });
  }
  for (const [k, n] of Object.entries(i.unread)) {
    const id = Number(k);
    if (!n || !inRoom(id)) continue;
    out.push({ key: `m:${id}`, kind: 'unread', tone: 'info', computerId: id, title: name(id), detail: `${n} tin nhắn chưa đọc`, at: 0 });
  }

  return out.sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone] || KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.at - b.at);
}
