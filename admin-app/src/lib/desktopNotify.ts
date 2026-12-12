// FT-07 – thông báo hệ điều hành khi cửa sổ app đang thu nhỏ / bị che (giảng viên đang trình chiếu, dùng app khác).
// Dùng Notification API của Chromium trong Electron → hiện thành thông báo Windows; bấm vào → đưa app lên trước.
import { loadSettings } from './settings';

const lastByTag = new Map<string, number>();
/** Cùng một loại (tag) không báo dồn dập: tối thiểu 20 giây / lần. */
export const NOTIFY_GAP_MS = 20_000;

export function shouldNotify(opts: { enabled: boolean; hidden: boolean; focused: boolean; last?: number; now: number }): boolean {
  if (!opts.enabled) return false;
  if (!opts.hidden && opts.focused) return false;
  return opts.last == null || opts.now - opts.last >= NOTIFY_GAP_MS;
}

export function notifyDesktop(title: string, body: string, tag: string, onClick?: () => void) {
  if (typeof Notification === 'undefined') return;
  const now = Date.now();
  const ok = shouldNotify({
    enabled: loadSettings().desktopNotify,
    hidden: document.hidden,
    focused: document.hasFocus(),
    last: lastByTag.get(tag),
    now,
  });
  if (!ok) return;
  const show = () => {
    lastByTag.set(tag, now);
    const n = new Notification(title, { body, tag, silent: true });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
  };
  if (Notification.permission === 'granted') show();
  else if (Notification.permission !== 'denied') void Notification.requestPermission().then((p) => p === 'granted' && show());
}
