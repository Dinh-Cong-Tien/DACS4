// Phát hiện thay đổi khung hình cho bài giảng (docs/06 Mục 1) – bỏ qua frame giống hệt frame trước.
//
// Thuật toán: thu nhỏ frame về lưới 160×90, đổi sang độ sáng (luma BT.601, số nguyên),
// so từng điểm với frame đã gửi gần nhất. Có ít nhất `minChangedPixels` điểm lệch > `pixelDelta`
// → frame đã thay đổi → gửi. Ngưỡng `pixelDelta` loại nhiễu nén/khử răng cưa; con trỏ chuột (~4 điểm ở lưới 160)
// vẫn đủ để coi là thay đổi. Màn hình đứng yên vẫn gửi 1 KEYFRAME mỗi `keyframeMs` để Agent mới vào
// (hoặc vừa mất gói) có hình và cửa sổ xem không tự ẩn (Agent ẩn sau 5 s không có frame).
// Chi phí: O(W·H) = 14 400 phép so/tick, rất rẻ so với nén JPEG 1280×720.

export const DIFF_W = 160;
export const DIFF_H = 90;

/** RGBA → luma 8 bit: Y = (77R + 150G + 29B) >> 8 (xấp xỉ 0.299/0.587/0.114, chỉ dùng số nguyên). */
export function toLuma(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  const n = rgba.length >> 2;
  const y = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    y[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2]) >> 8;
  }
  return y;
}

export class FrameChangeDetector {
  private prev: Uint8Array | null = null;
  private lastSentAt = -Infinity;
  skipped = 0;

  constructor(
    private readonly pixelDelta = 6,
    private readonly minChangedPixels = 2,
    private readonly keyframeMs = 1000,
  ) {}

  /** true → nên mã hóa & gửi frame này. Gọi `markSent` sau khi gửi thành công. */
  shouldSend(luma: Uint8Array, nowMs: number): boolean {
    if (!this.prev || this.prev.length !== luma.length) return true;
    if (nowMs - this.lastSentAt >= this.keyframeMs) return true;
    let changed = 0;
    const p = this.prev;
    for (let i = 0; i < luma.length; i++) {
      const d = luma[i] - p[i];
      if (d > this.pixelDelta || d < -this.pixelDelta) {
        if (++changed >= this.minChangedPixels) return true; // dừng sớm
      }
    }
    this.skipped++;
    return false;
  }

  markSent(luma: Uint8Array, nowMs: number) {
    this.prev = luma;
    this.lastSentAt = nowMs;
  }

  reset() {
    this.prev = null;
    this.lastSentAt = -Infinity;
    this.skipped = 0;
  }
}

/** Byte thật trên dây cho 1 frame JPEG: header 12 B/mảnh + mảnh parity FEC (1/8). Khớp electron/chunker.ts. */
export function wireBytes(jpegBytes: number, fecGroup = 8): number {
  const n = Math.ceil(jpegBytes / 1200);
  return jpegBytes + n * 12 + Math.ceil(n / fecGroup) * 1212;
}
