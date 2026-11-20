// Câu tóm tắt kết quả lệnh cho toast (hàm thuần, có test).
import type { CommandResult } from '../api/types';

export type NameLookup = (ids: number[]) => string;

/** Tạo hàm đổi danh sách ID → "PC01, PC02, PC03 và 2 máy khác" (tối đa 3 tên). */
export function nameLookup(targets: { id: number; computerName: string }[]): NameLookup {
  const byId = new Map(targets.map((t) => [t.id, t.computerName]));
  return (ids) =>
    ids
      .slice(0, 3)
      .map((i) => byId.get(i) ?? `#${i}`)
      .join(', ') + (ids.length > 3 ? ` và ${ids.length - 3} máy khác` : '');
}

export function summarize(r: CommandResult, names: NameLookup): string {
  const parts = [`${r.dispatched.length} máy đã nhận lệnh`];
  if (r.skippedOffline.length) parts.push(`${r.skippedOffline.length} máy ngoại tuyến (${names(r.skippedOffline)})`);
  if (r.skippedInExam.length) parts.push(`${r.skippedInExam.length} máy đang thi (${names(r.skippedInExam)})`);
  return parts.join(' · ');
}

/** Kết quả gửi tin nhắn (SEND_MESSAGE): máy ngoại tuyến không nhận và không được lưu để gửi sau. */
export function summarizeMessage(r: CommandResult, names: NameLookup): string {
  const parts = [`Đã gửi tới ${r.dispatched.length} máy`];
  if (r.skippedOffline.length) parts.push(`${r.skippedOffline.length} máy ngoại tuyến không nhận được (${names(r.skippedOffline)})`);
  return parts.join(' · ');
}

/**
 * Kết quả Wake-on-LAN cho toast: câu đầy đủ, nêu tên máy. UDP không có xác nhận nên chỉ nói "đã gửi gói",
 * không hứa máy chắc chắn bật.
 */
export function summarizeWake(r: CommandResult, names: NameLookup): { tone: 'success' | 'info' | 'error'; title: string; body: string } {
  const sent = r.dispatched.length;
  const online = r.skippedOnline ?? [];
  const failed = r.skippedOffline;
  const parts: string[] = [];
  if (sent) parts.push(`Đã gửi gói Wake-on-LAN tới ${sent} máy (${names(r.dispatched)}). Máy sẽ trực tuyến sau khi khởi động xong, thường mất 1–2 phút.`);
  if (online.length) parts.push(`Bỏ qua ${online.length} máy đang bật: ${names(online)}.`);
  // Server không gửi được gói UDP cho máy đó (lỗi socket / thiếu MAC) → nằm trong skippedOffline.
  if (failed.length) parts.push(`Không gửi được tới ${failed.length} máy: ${names(failed)}.`);
  if (!parts.length) parts.push('Không có máy nào trong danh sách.');
  return {
    tone: sent ? 'success' : failed.length ? 'error' : 'info',
    title: sent ? `Đã gửi lệnh bật ${sent} máy` : failed.length ? 'Không gửi được lệnh bật máy' : 'Không có máy nào cần bật',
    body: parts.join(' '),
  };
}

/** v1.7: "09:35" (hoặc "09:35:20" khi `seconds`) từ chuỗi ISO của Server; thiếu / hỏng → "—". */
export function fmtClock(iso: string | null | undefined, seconds = false): string {
  const t = iso ? new Date(iso) : null;
  if (!t || Number.isNaN(t.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(t.getHours())}:${p(t.getMinutes())}${seconds ? `:${p(t.getSeconds())}` : ''}`;
}

/** v1.7: 30 → "30 giây", 120 → "2 phút", 90 → "1 phút 30 giây". */
export function fmtDelay(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (!m) return `${s} giây`;
  return s ? `${m} phút ${s} giây` : `${m} phút`;
}
