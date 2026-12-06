// Nguồn hình cho pipeline chiếu màn hình (docs/06 Mục 1, v1.6 F1).
// Pipeline (frame diff, ngân sách 560 KB/s, JPEG thích ứng, keyframe 1 s) không cần biết hình đến từ đâu:
// mỗi tick nó gọi `source.draw(ctx, w, h)`; false = chưa có hình → bỏ tick.
//  - ScreenFrameSource: màn hình giáo viên (getUserMedia → <video>).
//  - RemoteJpegFrameSource: màn hình 1 máy sinh viên (JPEG của luồng Remote /topic/remote/{id}) – "Student Showcase".
// Phần tính toán (letterbox, phát hiện mất hình) là hàm thuần để kiểm thử.

export interface FrameSource {
  /** Vẽ frame hiện tại vào ctx kích thước w×h. false = chưa có frame nào (bỏ tick). */
  draw(ctx: CanvasDrawCtx, w: number, h: number): boolean;
  stop(): void;
}

/** Tập con của CanvasRenderingContext2D / OffscreenCanvasRenderingContext2D mà pipeline dùng. */
export interface CanvasDrawCtx {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, w: number, h: number): void;
  drawImage(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Đặt ảnh srcW×srcH vào khung dstW×dstH giữ nguyên tỉ lệ (letterbox / pillarbox), căn giữa, làm tròn pixel.
 * Màn hình sinh viên 1366×768, 1920×1200, 4:3… vẫn hiện đúng tỉ lệ trên khung 1920×1080 của bài giảng (v1.8.3).
 */
export function letterbox(srcW: number, srcH: number, dstW: number, dstH: number): Rect {
  if (!(srcW > 0 && srcH > 0 && dstW > 0 && dstH > 0)) return { x: 0, y: 0, w: Math.max(0, dstW), h: Math.max(0, dstH) };
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  return { x: Math.floor((dstW - w) / 2), y: Math.floor((dstH - h) / 2), w, h };
}

/**
 * v1.11 (docs/06 Mục 9.2): trình chiếu 1 CỬA SỔ – khung hình co giữ tỉ lệ vào khung phát với viền đen, KHÔNG phóng to quá
 * kích thước thật của cửa sổ (cửa sổ nhỏ 800×600 nằm giữa khung 1920×1080 thay vì bị kéo mờ).
 * `refW`×`refH` = kích thước khung phát thật (1920×1080 / 1280×720); `dstW`×`dstH` = canvas đang vẽ – có thể là canvas
 * nhỏ của bộ phát hiện thay đổi, khi đó hình học được thu nhỏ đúng tỉ lệ để 2 canvas luôn giống nhau.
 */
export function fitWindow(srcW: number, srcH: number, dstW: number, dstH: number, refW = dstW, refH = dstH): Rect {
  if (!(srcW > 0 && srcH > 0 && dstW > 0 && dstH > 0 && refW > 0 && refH > 0)) return { x: 0, y: 0, w: Math.max(0, dstW), h: Math.max(0, dstH) };
  const scaleRef = Math.min(refW / srcW, refH / srcH, 1); // không phóng to quá kích thước thật
  const k = Math.min(dstW / refW, dstH / refH);
  const w = Math.max(1, Math.round(srcW * scaleRef * k));
  const h = Math.max(1, Math.round(srcH * scaleRef * k));
  return { x: Math.floor((dstW - w) / 2), y: Math.floor((dstH - h) / 2), w, h };
}

/** Không có frame mới quá ngưỡng này → giữ frame cuối và báo "Đang chờ hình từ PC05…". */
export const SOURCE_STALL_MS = 3000;

/**
 * Theo dõi frame đến của nguồn hình. `stalled` = đã quá `stallMs` kể từ frame cuối
 * (hoặc kể từ lúc bắt đầu nếu chưa từng có frame).
 */
export class StallDetector {
  private last: number | null = null;
  private started: number;
  constructor(
    now: number,
    private readonly stallMs = SOURCE_STALL_MS,
  ) {
    this.started = now;
  }
  frame(now: number) {
    this.last = now;
  }
  get hasFrame() {
    return this.last != null;
  }
  stalled(now: number): boolean {
    return now - (this.last ?? this.started) > this.stallMs;
  }
  reset(now: number) {
    this.last = null;
    this.started = now;
  }
}

// ---------------- Cài đặt dùng DOM (chỉ chạy trong renderer) ----------------

/**
 * Màn hình giáo viên: vẽ từ <video> gắn MediaStream của getUserMedia.
 * v1.11: `windowRef` ≠ undefined = nguồn là 1 cửa sổ → vẽ giữ tỉ lệ, viền đen, không phóng to (fitWindow); hàm trả kích
 * thước khung phát hiện tại.
 */
export class ScreenFrameSource implements FrameSource {
  private video: HTMLVideoElement;
  constructor(
    private readonly stream: MediaStream,
    private readonly windowRef?: () => { w: number; h: number },
  ) {
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.srcObject = stream;
    void this.video.play();
  }
  draw(ctx: CanvasDrawCtx, w: number, h: number): boolean {
    if (this.video.readyState < 2) return false;
    if (this.windowRef) {
      const ref = this.windowRef();
      const r = fitWindow(this.video.videoWidth, this.video.videoHeight, w, h, ref.w, ref.h);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(this.video, r.x, r.y, r.w, r.h);
      return true;
    }
    ctx.drawImage(this.video, 0, 0, w, h);
    return true;
  }
  stop() {
    this.stream.getTracks().forEach((t) => t.stop());
    this.video.srcObject = null;
  }
}

/**
 * Màn hình máy sinh viên: nhận JPEG Base64 (luồng Remote), giải mã bằng createImageBitmap (chỉ giữ frame mới nhất,
 * đang giải mã thì bỏ frame đến), vẽ letterbox lên canvas riêng (1920×1080 từ v1.8.3). `draw` sao chép canvas đó → mất hình thì
 * vẫn giữ frame cuối (keyframe 1 s của pipeline vẫn gửi frame cuối cho máy nhận).
 */
export class RemoteJpegFrameSource implements FrameSource {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private latest: string | null = null;
  private decoding = false;
  private stopped = false;
  readonly stall: StallDetector;

  constructor(width = 1280, height = 720) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.fillStyle = '#000';
    this.ctx.fillRect(0, 0, width, height);
    this.stall = new StallDetector(performance.now());
  }

  /** Gọi với mỗi frame `/topic/remote/{id}`. */
  push(jpegBase64: string) {
    if (this.stopped) return;
    this.latest = jpegBase64;
    void this.pump();
  }

  private async pump() {
    if (this.decoding || !this.latest || this.stopped) return;
    this.decoding = true;
    const b64 = this.latest;
    this.latest = null;
    try {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      if (!this.stopped) {
        const { width: W, height: H } = this.canvas;
        const r = letterbox(bmp.width, bmp.height, W, H);
        this.ctx.fillStyle = '#000';
        this.ctx.fillRect(0, 0, W, H);
        this.ctx.drawImage(bmp, r.x, r.y, r.w, r.h);
        this.stall.frame(performance.now());
      }
      bmp.close();
    } catch {
      /* frame hỏng → bỏ */
    } finally {
      this.decoding = false;
      if (this.latest) void this.pump();
    }
  }

  draw(ctx: CanvasDrawCtx, w: number, h: number): boolean {
    if (!this.stall.hasFrame) return false;
    ctx.drawImage(this.canvas, 0, 0, w, h);
    return true;
  }

  stop() {
    this.stopped = true;
    this.latest = null;
  }
}
