// FT-05 – phím tắt một phím (L, U, /, 1–6...) cho trang đang mở.
import { useEffect, useRef } from 'react';

/** Đang gõ chữ hoặc có hộp thoại / menu mở → phím tắt một phím không được chạy. */
export function hotkeyBlocked(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return true;
  const t = e.target instanceof HTMLElement ? e.target : null;
  if (t && (t.isContentEditable || t.closest('input,textarea,select,[contenteditable=true]'))) return true;
  return !!document.querySelector('[role=dialog],[role=menu]');
}

/** `map`: phím (theo `KeyboardEvent.key`, chữ thường) → hành động. */
export function useHotkeys(map: Record<string, () => void>, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || hotkeyBlocked(e)) return;
      const fn = ref.current[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!fn) return;
      e.preventDefault();
      fn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
