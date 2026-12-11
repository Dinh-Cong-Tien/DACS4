// Điều khiển máy trạm từ điện thoại: quy đổi chạm → INPUT_EVENT (docs/01 Mục 3 `0x0013`). Logic thuần – có unit test.

export type InputEvent =
  | { type: 'mouse'; action: 'move'; x: number; y: number }
  | { type: 'mouse'; action: 'down' | 'up'; btn: number; x: number; y: number }
  | { type: 'mouse'; action: 'wheel'; delta: number; x: number; y: number }
  | { type: 'key'; action: 'down' | 'up'; code: string }
  | { type: 'text'; text: string };

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Giải mã base64 tối đa `maxBytes` byte đầu (đủ để đọc header JPEG, không giải cả ảnh). */
function b64Head(s: string, maxBytes: number): Uint8Array {
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < s.length && out.length < maxBytes; i++) {
    const v = B64.indexOf(s[i]);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

/** Kích thước ảnh JPEG (base64) đọc từ đoạn SOF – null nếu không đọc được. */
export function jpegSize(base64: string, scanBytes = 65536): { w: number; h: number } | null {
  const b = b64Head(base64, scanBytes);
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      i += 2;
      continue;
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    // SOF0..SOF15 trừ DHT(C4), JPG(C8), DAC(CC)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const h = (b[i + 5] << 8) | b[i + 6];
      const w = (b[i + 7] << 8) | b[i + 8];
      return w > 0 && h > 0 ? { w, h } : null;
    }
    i += 2 + len;
  }
  return null;
}

/** Vùng ảnh thật bên trong khung hiển thị khi `resizeMode="contain"`. */
export function fitRect(boxW: number, boxH: number, imgW: number, imgH: number): Rect {
  if (boxW <= 0 || boxH <= 0 || imgW <= 0 || imgH <= 0) return { x: 0, y: 0, w: Math.max(boxW, 0), h: Math.max(boxH, 0) };
  const s = Math.min(boxW / imgW, boxH / imgH);
  const w = imgW * s;
  const h = imgH * s;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Điểm chạm (tọa độ trong khung) → tọa độ chuẩn hóa 0–1 của màn hình máy trạm (kẹp biên). */
export function toNorm(px: number, py: number, rect: Rect): { x: number; y: number } {
  const x = rect.w > 0 ? (px - rect.x) / rect.w : 0;
  const y = rect.h > 0 ? (py - rect.y) / rect.h : 0;
  return { x: r4(Math.min(1, Math.max(0, x))), y: r4(Math.min(1, Math.max(0, y))) };
}

export function click(p: { x: number; y: number }, btn = 0): InputEvent[] {
  return [
    { type: 'mouse', action: 'move', ...p },
    { type: 'mouse', action: 'down', btn, ...p },
    { type: 'mouse', action: 'up', btn, ...p },
  ];
}

/** Tổ hợp phím: giữ các phím trước, bấm phím cuối, nhả ngược lại. vd chord('ControlLeft','KeyC'). */
export function chord(...codes: string[]): InputEvent[] {
  const down: InputEvent[] = codes.map((code) => ({ type: 'key', action: 'down', code }));
  const up: InputEvent[] = [...codes].reverse().map((code) => ({ type: 'key', action: 'up', code }));
  return [...down, ...up];
}

/**
 * Bàn phím điện thoại (kể cả bộ gõ tiếng Việt Telex / VNI sửa ký tự vừa gõ): so ô nhập trước / sau →
 * số lần Backspace cần gửi + đoạn chữ mới cần gõ. So theo điểm mã (không cắt đôi emoji).
 */
export function textDiff(prev: string, next: string): { backspaces: number; insert: string } {
  const a = Array.from(prev);
  const b = Array.from(next);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return { backspaces: a.length - i, insert: b.slice(i).join('') };
}

/**
 * v1.19: ô gõ có 2 nội dung "có thể đúng": chữ ô vừa báo (`native`) và giá trị app vừa đặt lại (`controlled` – đã cắt ngắn
 * khi quá dài). Lần onChangeText kế tiếp có thể đến TRƯỚC hoặc SAU khi ô nhận giá trị cắt ngắn → so với bản nào cần ít
 * Backspace hơn (bản đúng luôn chỉ khác vài ký tự cuối).
 */
export function pickDiffBase(native: string, controlled: string, next: string): string {
  if (native === controlled) return native;
  return textDiff(controlled, next).backspaces <= textDiff(native, next).backspaces ? controlled : native;
}

/** Diff → danh sách sự kiện (Backspace × n rồi 1 sự kiện text ≤ 500 ký tự / lần). */
export function diffEvents(prev: string, next: string): InputEvent[] {
  const { backspaces, insert } = textDiff(prev, next);
  const out: InputEvent[] = [];
  for (let k = 0; k < backspaces; k++) out.push(...chord('Backspace'));
  for (const part of chunkUtf16(insert, 500)) out.push({ type: 'text', text: part });
  return out;
}

/**
 * v1.19: cắt chuỗi thành đoạn ≤ `max` ĐƠN VỊ UTF-16 (Agent cắt ở 500 đơn vị UTF-16, không phải 500 điểm mã) và không
 * cắt đôi cặp surrogate. Trước đây đếm theo điểm mã: 400 emoji = 800 đơn vị → Agent chỉ gõ 250, có thể nửa emoji.
 */
export function chunkUtf16(s: string, max = 500): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    let end = Math.min(s.length, i + max);
    if (end < s.length && end > i + 1) {
      const c = s.charCodeAt(end - 1);
      if (c >= 0xd800 && c <= 0xdbff) end--; // đừng để nửa đầu cặp surrogate ở cuối đoạn
    }
    out.push(s.slice(i, end));
    i = end;
  }
  return out;
}

/** Cuộn 2 ngón: mỗi `step` px kéo = 1 nấc (120). Ngón kéo LÊN = nội dung cuộn XUỐNG = delta âm (chuẩn Win32). */
export function wheelSteps(accumDy: number, step = 40): { notches: number; rest: number } {
  const notches = accumDy > 0 ? Math.floor(accumDy / step) : Math.ceil(accumDy / step);
  return { notches, rest: accumDy - notches * step };
}

/**
 * Vùng ảnh khi phóng to `zoom` lần, giữ điểm `focus` (0–1) ở giữa khung, kẹp để ảnh không trôi khỏi khung.
 * zoom = 1 → đúng `fitRect`.
 */
export function viewRect(boxW: number, boxH: number, imgW: number, imgH: number, zoom: number, focus: { x: number; y: number }): Rect {
  const fit = fitRect(boxW, boxH, imgW, imgH);
  if (zoom <= 1) return fit;
  const w = fit.w * zoom;
  const h = fit.h * zoom;
  const place = (box: number, size: number, f: number) =>
    size <= box ? (box - size) / 2 : Math.min(0, Math.max(box - size, box / 2 - f * size));
  return { x: place(boxW, w, focus.x), y: place(boxH, h, focus.y), w, h };
}

/**
 * v1.19: tốc độ ngón (px/ms) theo dấu thời gian CỦA SỰ KIỆN chạm (nativeEvent.timestamp), không theo Date.now() lúc JS xử lý.
 * Luồng JS bận (đang giải mã khung hình) → nhiều sự kiện rê dồn tới cùng lúc, Date.now() chênh ~0–1 ms → tốc độ ảo rất lớn →
 * hệ số tăng tốc kịch trần, con trỏ nhảy vọt dù ngón đi chậm. Thiếu / hỏng dấu thời gian → dùng `fallbackDt`.
 */
export function fingerSpeed(dist: number, t: number | undefined, prevT: number | undefined, fallbackDt: number): number {
  const dt = typeof t === 'number' && typeof prevT === 'number' && Number.isFinite(t - prevT) && t > prevT ? t - prevT : fallbackDt;
  return dist / Math.max(1, dt);
}

export type MouseSpeed = 'slow' | 'normal' | 'fast';
const SPEED: Record<MouseSpeed, number> = { slow: 0.6, normal: 1, fast: 1.6 };

/**
 * Hệ số di chuột kiểu touchpad: ngón đi chậm → con trỏ đi chậm hơn ngón (chỉnh chính xác),
 * ngón vuốt nhanh → con trỏ đi xa hơn (đỡ phải vuốt nhiều lần). `v` = tốc độ ngón (px/ms).
 */
export function pointerGain(v: number, speed: MouseSpeed = 'normal'): number {
  const accel = Math.min(2.5, Math.max(0.5, 0.5 + v * 1.2));
  return accel * SPEED[speed];
}

/** Dời con trỏ chuẩn hóa theo độ dời ngón (px) trên ảnh đang hiện rộng `shownW` × cao `shownH`, kẹp 0–1. */
export function moveCursor(
  cur: { x: number; y: number },
  dx: number,
  dy: number,
  shownW: number,
  shownH: number,
  gain: number,
): { x: number; y: number } {
  const nx = shownW > 0 ? cur.x + (dx * gain) / shownW : cur.x;
  const ny = shownH > 0 ? cur.y + (dy * gain) / shownH : cur.y;
  return { x: r4(Math.min(1, Math.max(0, nx))), y: r4(Math.min(1, Math.max(0, ny))) };
}
