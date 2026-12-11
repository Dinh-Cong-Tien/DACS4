import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { realtime } from '../api/realtime';

/** Giữ bản mới nhất của 1 hàm trong ref (cập nhật sau render, không trong lúc render). */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** Đăng ký 1 topic STOMP trong vòng đời màn hình. `dest` null = không đăng ký. Handler luôn là bản mới nhất. */
export function useTopic<T = any>(dest: string | null, handler: (body: T) => void) {
  const ref = useLatest(handler);
  useEffect(() => {
    if (!dest) return;
    return realtime.subscribe(dest, (b) => ref.current(b as T));
  }, [dest, ref]);
}

/**
 * Tải dữ liệu REST khi mở màn hình / khi `load` đổi (tham số đổi), và tải lại mỗi lần STOMP kết nối lại
 * (mất mạng / Server khởi động lại → dữ liệu trên màn hình có thể đã cũ).
 */
export function useAutoLoad(load: () => unknown) {
  const ref = useLatest(load);
  useEffect(() => {
    void ref.current();
  }, [load, ref]);
  useEffect(() => realtime.onReconnected(() => void ref.current()), [ref]);
}

/** Gọi `cb` mỗi lần STOMP (kết nối lại) – kể cả ngay lập tức nếu đang kết nối. */
export function useOnConnected(cb: () => void) {
  const ref = useLatest(cb);
  useEffect(() => realtime.onConnected(() => ref.current()), [ref]);
}

/** Đồng hồ tick mỗi `ms` (đếm ngược trên thẻ máy / ca thi). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
