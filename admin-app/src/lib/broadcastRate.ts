// v1.8.8 – Trình chiếu tự điều tiết theo phản hồi thật của máy nhận (docs/06 Mục 1).
// Agent báo mỗi ~2 s: số khung/giây nhận được + % mất gói (MetricsEvent.broadcast). Đường truyền không chở kịp (Wi-Fi yếu,
// Tailscale đi vòng máy chủ trung gian) → gói xếp hàng / rơi → hình trễ và giật. Bộ điều khiển kiểu AIMD:
//   • có máy mất gói > 3 % hoặc nhận < 60 % số khung đã gửi → GIẢM ngân sách 40 % (rồi chờ 4 s cho số liệu mới);
//   • mọi máy nhận tốt (mất < 1 %, nhận ≥ 85 %) → TĂNG 25 % tới trần (v1.22; trước 15 % – hồi lại chậm);
//   • ngân sách thấp → hạ khung 1080p xuống 720p (khung nhẹ ~2,5 lần → vẫn ~10 khung/giây thay vì 2–3 khung giật).

export interface RxSample {
  fps: number;
  lossPercent: number;
  /** epoch ms lúc nhận số liệu */
  at: number;
}

export interface RateState {
  /** byte/giây được phép gửi (đã tính header + parity) */
  budget: number;
  /** không tăng trước thời điểm này (ms) – chờ số liệu phản ánh lần giảm gần nhất */
  holdUntil: number;
}

export const RATE_MIN = 150 * 1024;
export const LOSS_BAD = 3;
export const LOSS_GOOD = 1;
export const RATIO_BAD = 0.6;
export const RATIO_GOOD = 0.85;
/** Số liệu cũ hơn → bỏ (máy vừa mất kết nối / chưa báo). */
export const SAMPLE_MAX_AGE_MS = 5000;
/** Dưới ngưỡng này phát 720p (v1.22: 500 KB/s, trước 700 – giữ Full HD lâu hơn cho chữ nét). */
export const HD_MIN_BUDGET = 500 * 1024;

export function initialRate(max: number): RateState {
  return { budget: max, holdUntil: 0 };
}

/**
 * Ngân sách kế tiếp. `sentFps` = số khung/giây vừa gửi (trung bình vài giây). Màn hình đứng yên (gửi < 3 khung/giây,
 * chủ yếu keyframe 1 s) thì tỉ lệ nhận/gửi không có ý nghĩa → chỉ xét mất gói.
 */
export function nextRate(st: RateState, max: number, samples: RxSample[], sentFps: number, now: number): RateState {
  const budget = Math.min(st.budget, max);
  const fresh = samples.filter((s) => now - s.at <= SAMPLE_MAX_AGE_MS);
  if (!fresh.length) return { budget, holdUntil: st.holdUntil };
  const ratioMeaningful = sentFps >= 3;
  const bad = fresh.some((s) => s.lossPercent > LOSS_BAD || (ratioMeaningful && s.fps < sentFps * RATIO_BAD));
  if (bad) {
    if (now < st.holdUntil) return { budget, holdUntil: st.holdUntil }; // vừa giảm – chờ số liệu mới
    return { budget: Math.max(RATE_MIN, Math.round(budget * 0.6)), holdUntil: now + 4000 };
  }
  const good = fresh.every((s) => s.lossPercent < LOSS_GOOD && (!ratioMeaningful || s.fps >= sentFps * RATIO_GOOD));
  if (good && now >= st.holdUntil) return { budget: Math.min(max, Math.round(budget * 1.25)), holdUntil: st.holdUntil };
  return { budget, holdUntil: st.holdUntil };
}

/** Kích thước khung theo ngân sách (giữ 16:9). */
export function frameSizeFor(budget: number): { w: number; h: number } {
  return budget < HD_MIN_BUDGET ? { w: 1280, h: 720 } : { w: 1920, h: 1080 };
}

/**
 * v1.19 – cổng ngân sách 1 s của vòng chụp trình chiếu. Cho đi khi tổng (đã gửi trong 1 s + đang nén + khung dự kiến)
 * ≤ ngân sách; NGOÀI RA luôn cho 1 khung khi cửa sổ 1 s trống và không có khung nào đang nén – trước đây 1 khung lớn hơn
 * cả ngân sách/giây (ảnh/video ở 150 KB/s sau vài lần giảm AIMD) thì không bao giờ được nén/gửi nữa → chất lượng không
 * bao giờ giảm được, máy nhận báo NO_SIGNAL (bị loại khỏi AIMD) → trình chiếu đứng VĨNH VIỄN. Giờ: tối thiểu ~1 khung/s
 * và khung đó vẫn làm giảm chất lượng JPEG → khung sau nhỏ lại.
 */
export function admitFrame(sentBytes: number, inflightBytes: number, expectedBytes: number, budget: number): boolean {
  if (sentBytes <= 0 && inflightBytes <= 0) return true;
  return sentBytes + inflightBytes + expectedBytes <= budget;
}
