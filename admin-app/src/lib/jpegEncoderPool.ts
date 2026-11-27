// v1.8.3 – nén JPEG song song cho Trình chiếu 1080p. Nén 1 khung 1920×1080 tốn ~70 ms trên luồng giao diện → nén lần
// lượt chỉ được ~10–13 fps. Pool gồm vài Web Worker (OffscreenCanvas.convertToBlob), mỗi worker nén 1 khung → 20 fps.
// Worker dựng từ Blob URL (không cần file riêng → chạy cả bản dev lẫn bản đóng gói file://; CSP có worker-src blob:).
// Không tạo được worker (môi trường cũ) → create() trả null, broadcastStore nén trên luồng chính như trước.

const WORKER_SRC = `
let canvas = null, ctx = null;
self.onmessage = async (e) => {
  const { id, bitmap, w, h, q } = e.data;
  try {
    if (!canvas || canvas.width !== w || canvas.height !== h) { canvas = new OffscreenCanvas(w, h); ctx = canvas.getContext('2d'); }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: q });
    const buf = await blob.arrayBuffer();
    self.postMessage({ id, buf }, [buf]);
  } catch (err) {
    try { bitmap.close(); } catch (_) {}
    self.postMessage({ id, error: String(err) });
  }
};`;

type Slot = { worker: Worker; busy: boolean };
type Pending = { resolve: (b: ArrayBuffer) => void; reject: (e: Error) => void; slot: Slot };

export class JpegEncoderPool {
  private readonly slots: Slot[];
  private readonly pending = new Map<number, Pending>();
  private nextId = 0;
  private closed = false;

  private constructor(slots: Slot[], private readonly url: string) {
    this.slots = slots;
    for (const s of slots) {
      s.worker.onmessage = (e: MessageEvent<{ id: number; buf?: ArrayBuffer; error?: string }>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        p.slot.busy = false;
        if (e.data.buf) p.resolve(e.data.buf);
        else p.reject(new Error(e.data.error || 'encode failed'));
      };
      s.worker.onerror = () => {
        // worker hỏng → trả lỗi cho khung đang nén ở worker đó, ô vẫn dùng lại được lần sau
        for (const [id, p] of this.pending) {
          if (p.slot === s) {
            this.pending.delete(id);
            p.reject(new Error('worker error'));
          }
        }
        s.busy = false;
      };
    }
  }

  /** Số worker hợp lý: 2–3 (chừa lõi cho giao diện + chụp màn hình). null = không dùng được worker. */
  static create(size = Math.min(3, Math.max(2, (globalThis.navigator?.hardwareConcurrency ?? 4) - 1))): JpegEncoderPool | null {
    try {
      if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null;
      const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
      const slots: Slot[] = [];
      for (let i = 0; i < size; i++) slots.push({ worker: new Worker(url), busy: false });
      return new JpegEncoderPool(slots, url);
    } catch {
      return null;
    }
  }

  get size() {
    return this.slots.length;
  }

  /** Số khung đang nén. */
  get inFlight() {
    return this.pending.size;
  }

  get hasIdle() {
    return !this.closed && this.slots.some((s) => !s.busy);
  }

  /**
   * Nén `bitmap` (worker nhận quyền sở hữu, tự close). Không còn worker rảnh → null (bitmap được close ngay).
   */
  encode(bitmap: ImageBitmap, w: number, h: number, quality: number): Promise<ArrayBuffer> | null {
    const slot = this.closed ? undefined : this.slots.find((s) => !s.busy);
    if (!slot) {
      bitmap.close();
      return null;
    }
    slot.busy = true;
    const id = ++this.nextId;
    return new Promise<ArrayBuffer>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, slot });
      slot.worker.postMessage({ id, bitmap, w, h, q: quality }, [bitmap]);
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const s of this.slots) s.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error('closed'));
    this.pending.clear();
    URL.revokeObjectURL(this.url);
  }
}
