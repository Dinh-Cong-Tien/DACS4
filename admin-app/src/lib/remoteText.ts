// v1.7 – "Gửi văn bản" trong điều khiển từ xa: Agent gõ bằng KEYEVENTF_UNICODE, mỗi sự kiện ≤ 500 ký tự (Server chuyển
// nguyên văn, giới hạn 4 KB / tin STOMP). Văn bản dài được cắt thành nhiều phần, không cắt đôi cặp surrogate (emoji).
export const REMOTE_TEXT_CHUNK = 500;
export const REMOTE_TEXT_MAX = 5000;

export function chunkRemoteText(text: string, size = REMOTE_TEXT_CHUNK): string[] {
  const t = text.replace(/\r\n?/g, '\n').slice(0, REMOTE_TEXT_MAX);
  const out: string[] = [];
  let i = 0;
  while (i < t.length) {
    let end = Math.min(t.length, i + size);
    const last = t.charCodeAt(end - 1);
    if (end < t.length && last >= 0xd800 && last <= 0xdbff) end--; // giữ nguyên cặp surrogate
    out.push(t.slice(i, end));
    i = end;
  }
  return out;
}

/** Độ phân giải khung hình → chuỗi hiển thị "1152 × 720". */
export const fmtRes = (w: number, h: number) => `${w} × ${h}`;

// ---- v1.12 (docs/03 Mục 17.4): clipboard & chọn màn hình trong cửa sổ Điều khiển ----
/** Giới hạn ký tự của giao thức (CLIPBOARD_SET / CLIPBOARD_DATA). */
export const CLIPBOARD_MAX_CHARS = 65_536;
/**
 * Server giới hạn 1 tin STOMP từ Admin ở 64 KB (vượt → đóng cả kết nối WebSocket). Tiếng Việt UTF-8 tới 3 byte / ký tự
 * nên ngoài 65 536 ký tự còn phải giữ thân JSON dưới ~60 KB (chừa chỗ cho header STOMP).
 */
export const CLIPBOARD_MAX_BYTES = 60_000;

/** Cắt văn bản clipboard để gửi `/clipboard` an toàn (không cắt đôi cặp surrogate). */
export function clampClipboardText(text: string, maxChars = CLIPBOARD_MAX_CHARS, maxBytes = CLIPBOARD_MAX_BYTES): { text: string; truncated: boolean } {
  const enc = new TextEncoder();
  const fits = (t: string) => t.length <= maxChars && enc.encode(JSON.stringify({ text: t })).length <= maxBytes;
  if (fits(text)) return { text, truncated: false };
  // tìm nhị phân độ dài lớn nhất còn vừa
  let lo = 0;
  let hi = Math.min(text.length, maxChars);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(text.slice(0, mid))) lo = mid;
    else hi = mid - 1;
  }
  let end = lo;
  const last = text.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end--;
  return { text: text.slice(0, end), truncated: true };
}

/** "Màn hình 2 · 1600 × 900" (+ " · chính"). */
export function monitorLabel(m: { index: number; width: number; height: number; primary?: boolean }): string {
  return `Màn hình ${m.index + 1} · ${fmtRes(m.width, m.height)}${m.primary ? ' · chính' : ''}`;
}
