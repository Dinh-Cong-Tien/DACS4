// FT-11 – thẻ máy nằm ngoài vùng nhìn thấy → ngừng vẽ ảnh mới (phòng 50+ máy, cuộn xa).
import { useEffect, useState, type RefObject } from 'react';

/** true khi phần tử nằm trong (hoặc cách mép ≤ `margin`) khung cuộn. Không có IntersectionObserver → luôn true. */
export function useInView(ref: RefObject<Element>, margin = '200px'): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const root = document.getElementById('main-scroll');
    const io = new IntersectionObserver((entries) => setInView(entries.some((e) => e.isIntersecting)), { root, rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin]);
  return inView;
}
