import { useEffect, useState } from 'react';

/**
 * v1.7: false khi cửa sổ ứng dụng bị ẩn / thu nhỏ liên tục quá `graceMs` (document.visibilityState = 'hidden'),
 * true ngay khi hiện lại. Dùng để tạm dừng luồng ảnh nặng (lưới màn hình) lúc không ai nhìn, tiết kiệm băng thông
 * LAN và CPU của 40 máy trạm; khoảng chờ tránh bật/tắt liên tục khi chỉ chuyển cửa sổ nhanh.
 */
export function usePageVisible(graceMs = 10_000): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'hidden') timer = setTimeout(() => setVisible(false), graceMs);
      else setVisible(true);
    };
    document.addEventListener('visibilitychange', onChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onChange);
    };
  }, [graceMs]);
  return visible;
}
