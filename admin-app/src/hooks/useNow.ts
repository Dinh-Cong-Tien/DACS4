import { useEffect, useState } from 'react';

/** Đồng hồ cho nhãn tương đối (badge "vừa bị chặn 10 phút", thời lượng buổi học…). */
export function useNow(intervalMs = 1000, enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs, enabled]);
  return now;
}
