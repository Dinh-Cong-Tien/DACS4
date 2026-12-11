/**
 * v1.19 – quy đổi sự kiện wheel của trình duyệt → "nấc" chuột Windows (WHEEL_DELTA = 120).
 * Trước đây mỗi sự kiện DOM = 1 nấc bất kể độ lớn: touchpad chính xác / chuột cuộn mượt bắn hàng chục sự kiện nhỏ
 * (deltaY 2–10 px) cho 1 lần vuốt → hàng chục nấc → trang trên máy trạm nhảy rất xa. Giờ cộng dồn theo pixel, đủ
 * {@link PX_PER_NOTCH} px = 1 nấc, phần dư giữ lại cho lần sau (giống wheelSteps của app điện thoại).
 *
 * deltaMode: 0 = pixel, 1 = dòng (≈ 40 px), 2 = trang (≈ chiều cao khung). Chromium trên Windows: 1 nấc chuột thường = 100 px.
 */
export const PX_PER_NOTCH = 100;
export const PX_PER_LINE = 40;

export interface WheelResult {
  /** Số nấc gửi đi (âm = cuộn xuống, theo quy ước Windows: dương = cuộn lên). */
  notches: number;
  /** Phần pixel dư giữ lại. */
  rest: number;
}

export function wheelNotches(accPx: number, deltaY: number, deltaMode: number, pageH: number): WheelResult {
  const px = deltaMode === 1 ? deltaY * PX_PER_LINE : deltaMode === 2 ? deltaY * Math.max(1, pageH) : deltaY;
  const total = accPx + px;
  const steps = Math.trunc(total / PX_PER_NOTCH); // về phía 0, dư mang sang
  return { notches: steps === 0 ? 0 : -steps, rest: total - steps * PX_PER_NOTCH };
}
