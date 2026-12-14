import { useEffect, useRef, useState } from 'react';

/**
 * UX-10: tooltip thống nhất cho toàn app, thay tooltip gốc của Windows (hiện chậm ~1 s, không hiện khi dùng bàn phím,
 * không có trên màn hình cảm ứng, kiểu chữ hệ thống lệch với giao diện).
 *
 * Không phải sửa 340 chỗ `title=`: khi chuột / tiêu điểm bàn phím vào phần tử có `title`, chuyển nội dung sang
 * `data-tip` (bỏ `title` để Windows không hiện thêm tooltip thứ 2) rồi hiện bong bóng riêng sau 300 ms. Nội dung vẫn
 * được đọc bởi trình đọc màn hình qua `aria-describedby` khi đang hiện; phần tử chỉ có biểu tượng mà không có nhãn thì được
 * gán `aria-label` từ nội dung tooltip.
 */
const DELAY_MS = 300;
const TIP_ID = 'lm-tooltip';

function tipTarget(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  const el = node.closest<HTMLElement>('[title],[data-tip]');
  if (!el) return null;
  const t = el.getAttribute('title');
  if (t != null) {
    el.removeAttribute('title');
    if (t.trim()) {
      el.setAttribute('data-tip', t);
      if (!el.getAttribute('aria-label') && !el.textContent?.trim()) {
        el.setAttribute('aria-label', t);
        el.setAttribute('data-tip-label', '1'); // đánh dấu: nhãn do TooltipHost gán, không phải của React
      }
    } else el.removeAttribute('data-tip');
  }
  return el.getAttribute('data-tip') ? el : null;
}

/**
 * React gỡ tooltip (prop `title` → undefined) bằng `removeAttribute('title')`. Lúc đó `title` đã được chuyển sang
 * `data-tip` nên lệnh gỡ không có tác dụng và bong bóng cũ cứ hiện mãi (vd. nút hết bị khóa vẫn báo "Chọn … trước").
 * Bắt lệnh gỡ đó để xóa luôn `data-tip`. (Đổi sang nội dung khác thì React gọi setAttribute('title') → lần rê sau tự cập nhật.)
 */
let patched = false;
export function installTitleRemovalSync() {
  if (patched || typeof Element === 'undefined') return;
  patched = true;
  const orig = Element.prototype.removeAttribute;
  Element.prototype.removeAttribute = function (this: Element, name: string) {
    if (name === 'title' && this.hasAttribute('data-tip')) {
      // Chỉ gỡ aria-label do chính TooltipHost gán (có dấu data-tip-label); nhãn do React đặt giữ nguyên
      if (this.hasAttribute('data-tip-label')) {
        orig.call(this, 'aria-label');
        orig.call(this, 'data-tip-label');
      }
      orig.call(this, 'data-tip');
      if (this.getAttribute('aria-describedby') === TIP_ID) orig.call(this, 'aria-describedby');
    }
    return orig.call(this, name);
  };
}

type Tip = { text: string; x: number; y: number; above: boolean };

export function TooltipHost() {
  const [tip, setTip] = useState<Tip | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const current = useRef<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    installTitleRemovalSync();
    const hide = () => {
      window.clearTimeout(timer.current);
      if (current.current?.getAttribute('aria-describedby') === TIP_ID) current.current.removeAttribute('aria-describedby');
      current.current = null;
      setTip(null);
    };
    const show = (el: HTMLElement, delay: number) => {
      if (current.current === el) return;
      hide();
      current.current = el;
      timer.current = window.setTimeout(() => {
        if (current.current !== el || !el.isConnected) return;
        const text = el.getAttribute('data-tip');
        if (!text) return;
        const r = el.getBoundingClientRect();
        const above = r.bottom + 48 > window.innerHeight;
        if (!el.getAttribute('aria-describedby')) el.setAttribute('aria-describedby', TIP_ID);
        setTip({ text, x: r.left + r.width / 2, y: above ? r.top - 6 : r.bottom + 6, above });
      }, delay);
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = tipTarget(e.target);
      if (el) show(el, DELAY_MS);
      else if (current.current && !(e.target instanceof Node && current.current.contains(e.target))) hide();
    };
    const onFocus = (e: FocusEvent) => {
      // Chỉ khi điều hướng bằng bàn phím (không hiện khi bấm chuột vào ô nhập).
      const el = tipTarget(e.target);
      if (el && el.matches(':focus-visible')) show(el, DELAY_MS);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    document.addEventListener('pointerover', onOver, true);
    document.addEventListener('focusin', onFocus, true);
    document.addEventListener('focusout', hide, true);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', onOver, true);
      document.removeEventListener('focusin', onFocus, true);
      document.removeEventListener('focusout', hide, true);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  // Giữ bong bóng trong màn hình theo chiều ngang (đo sau khi vẽ).
  const [dx, setDx] = useState(0);
  useEffect(() => {
    const b = box.current;
    if (!b || !tip) return setDx(0);
    const r = b.getBoundingClientRect();
    const half = r.width / 2;
    const left = tip.x - half;
    const right = tip.x + half;
    setDx(left < 8 ? 8 - left : right > window.innerWidth - 8 ? window.innerWidth - 8 - right : 0);
  }, [tip]);

  if (!tip) return null;
  return (
    <div
      ref={box}
      id={TIP_ID}
      role="tooltip"
      className="pointer-events-none fixed z-[1000] max-w-[320px] animate-fadeIn whitespace-pre-line rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-xs leading-snug text-ink shadow-pop"
      style={{
        left: tip.x + dx,
        top: tip.y,
        transform: `translate(-50%, ${tip.above ? '-100%' : '0'})`,
      }}
    >
      {tip.text}
    </div>
  );
}
