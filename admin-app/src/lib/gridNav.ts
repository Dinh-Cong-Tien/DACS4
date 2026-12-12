// FT-10 – di chuyển giữa các thẻ máy bằng phím mũi tên (roving tabindex). Hàm thuần, có test.

/** Số cột của lưới: đếm số thẻ nằm cùng hàng với thẻ đầu tiên (cùng `top`). */
export function columnsOf(tops: number[]): number {
  if (!tops.length) return 1;
  const first = tops[0];
  let n = 0;
  for (const t of tops) {
    if (Math.abs(t - first) > 2) break;
    n++;
  }
  return Math.max(1, n);
}

/** Vị trí mới sau khi bấm phím; null = phím không phải phím di chuyển. */
export function nextIndex(key: string, index: number, count: number, cols: number): number | null {
  if (!count) return null;
  switch (key) {
    case 'ArrowRight':
      return Math.min(count - 1, index + 1);
    case 'ArrowLeft':
      return Math.max(0, index - 1);
    case 'ArrowDown':
      return index + cols < count ? index + cols : index;
    case 'ArrowUp':
      return index - cols >= 0 ? index - cols : index;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
