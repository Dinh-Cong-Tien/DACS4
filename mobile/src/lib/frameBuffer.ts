// Logic thuần của FrameImage (double buffer 2 lớp) – tách ra để test (v1.19).
//
// Lỗi đã sửa: khung mới được nạp vào lớp SAU = lớp đang giữ khung TRƯỚC-ĐÓ-NỮA. Nếu khung mới giống hệt khung đó
// (A → B → A: con trỏ soạn thảo nhấp nháy, màn hình đứng yên), <Image> nhận lại ĐÚNG nguồn cũ → React Native bỏ qua
// (không tải lại) → không bao giờ có onLoad → `loading` kẹt mãi, mọi khung sau chỉ ghi đè `next` → hình ĐỨNG HẲN
// (luồng vẫn chạy nhờ ack dự phòng 400 ms nên không ai biết). Giờ: lớp sau đã có đúng ảnh đó → đổi lớp NGAY, không nạp.

export interface FrameBuf {
  keys: [string | null, string | null]; // base64 đang nằm ở mỗi lớp
  front: number;
  loading: number | null; // lớp đang giải mã
  next: string | null; // khung mới nhất chờ giải mã
  seen: string; // prop b64 gần nhất đã xử lý
  instant: number; // số lần hiện khung NGAY (không cần giải mã) – FrameImage báo onShown theo số này
}

export function initFrameBuf(b64: string): FrameBuf {
  return { keys: [b64, null], front: 0, loading: 0, next: null, seen: b64, instant: 0 };
}

/** Đưa khung `b64` vào khi KHÔNG có lớp nào đang giải mã. */
function show(buf: FrameBuf, b64: string, front: number): FrameBuf {
  if (buf.keys[front] === b64) return { ...buf, front, loading: null, next: null, instant: buf.instant + 1 };
  const back = 1 - front;
  if (buf.keys[back] === b64) return { ...buf, front: back, loading: null, next: null, instant: buf.instant + 1 };
  const keys: FrameBuf['keys'] = [...buf.keys];
  keys[back] = b64;
  return { ...buf, keys, front, loading: back, next: null };
}

/** Prop b64 đổi. */
export function onNewFrame(buf: FrameBuf, b64: string): FrameBuf {
  if (b64 === buf.seen) return buf;
  if (buf.loading === null) return { ...show(buf, b64, buf.front), seen: b64 };
  return { ...buf, next: b64, seen: b64 };
}

/** Lớp `slot` giải mã xong (ok) / lỗi. */
export function onDecoded(buf: FrameBuf, slot: number, ok: boolean): FrameBuf {
  if (buf.loading !== slot) return buf;
  const front = ok ? slot : buf.front;
  if (buf.next) return show({ ...buf, loading: null }, buf.next, front);
  return { ...buf, front, loading: null };
}
