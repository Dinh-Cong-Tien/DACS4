// FT-15 – hướng dẫn lần đầu (4 bước) cho giảng viên mới: chọn phòng → xem máy → khóa / mở → bắt đầu buổi.
// Hiện một lần cho mỗi tài khoản trên máy này; mở lại được từ bảng lệnh (Ctrl+K → "Xem lại hướng dẫn").
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import { useAuth } from '../store/authStore';
import { useRegisterCommands } from '../store/commandRegistry';
import { Button } from './ui';

export interface TourStep {
  /** Giá trị `data-tour` của phần tử cần chỉ vào; không thấy phần tử → hộp hiện giữa màn hình. */
  target: string;
  title: string;
  body: string;
}

export const TOUR_STEPS: TourStep[] = [
  { target: 'room', title: 'Chọn phòng máy', body: 'Danh sách máy, cảnh báo và tin nhắn đều theo phòng đang chọn ở đây. App nhớ phòng cho lần mở sau.' },
  { target: 'grid', title: 'Xem các máy', body: 'Mỗi thẻ là một máy: màn hình thu nhỏ, CPU/RAM, trạng thái. Bấm vào ảnh để điều khiển máy đó.' },
  { target: 'select', title: 'Khóa / mở khóa', body: 'Tích chọn máy (hoặc phím A chọn tất cả), rồi bấm Khóa / Mở khóa ở thanh dưới, hoặc phím L / U. Có 10 giây để Hoàn tác.' },
  { target: 'session', title: 'Bắt đầu buổi học', body: 'Mở buổi để tự điểm danh; kết thúc buổi để thu bài, khóa máy và xem báo cáo. Ctrl+K mở bảng lệnh nhanh bất cứ lúc nào.' },
];

const key = (uid: number | undefined) => `labmaster.tourDone.${uid ?? 'anon'}`;
export const tourDone = (uid: number | undefined) => {
  try {
    return localStorage.getItem(key(uid)) === '1';
  } catch {
    return true;
  }
};
const markDone = (uid: number | undefined) => {
  try {
    localStorage.setItem(key(uid), '1');
  } catch {
    /* bỏ qua */
  }
};

/** Vị trí hộp hướng dẫn: dưới phần tử nếu còn chỗ, không thì phía trên; luôn nằm trong cửa sổ. */
export function placeCard(r: { top: number; bottom: number; left: number }, vw: number, vh: number, w = 340, h = 190): { top: number; left: number } {
  const below = r.bottom + 12;
  const top = below + h <= vh ? below : Math.max(12, r.top - h - 12);
  const left = Math.min(Math.max(12, r.left), vw - w - 12);
  return { top, left };
}

export function OnboardingTour({ ready }: { ready: boolean }) {
  const uid = useAuth((s) => s.user?.id);
  const [step, setStep] = useState<number | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (ready && !tourDone(uid)) setStep(0);
  }, [ready, uid]);
  useRegisterCommands('tour', [{ id: 'tour', label: 'Xem lại hướng dẫn sử dụng', group: 'Trợ giúp', run: () => setStep(0) }]);

  const cur = step != null ? TOUR_STEPS[step] : null;
  useLayoutEffect(() => {
    if (!cur) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${cur.target}"]`);
    if (!el) return setRect(null);
    el.scrollIntoView({ block: 'nearest' });
    const update = () => setRect(el.getBoundingClientRect());
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [cur]);

  if (step == null || !cur) return null;
  const close = () => {
    markDone(uid);
    setStep(null);
  };
  const last = step === TOUR_STEPS.length - 1;
  const pos = rect ? placeCard(rect, window.innerWidth, window.innerHeight) : null;

  return (
    <div className="fixed inset-0 z-[65]" role="dialog" aria-modal="true" aria-label={`Hướng dẫn: ${cur.title}`}>
      <div className="absolute inset-0 bg-[#01060b]/45" onMouseDown={close} />
      {rect && (
        <div
          className="pointer-events-none absolute rounded-xl ring-2 ring-accent"
          style={{ top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8, boxShadow: '0 0 0 9999px rgba(1,6,11,0.25)' }}
        />
      )}
      <div
        className="card absolute w-[340px] p-4 shadow-pop"
        style={pos ? { top: pos.top, left: pos.left } : { top: '30%', left: '50%', transform: 'translateX(-50%)' }}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      >
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-accent">
            Bước {step + 1}/{TOUR_STEPS.length}
          </span>
          <button type="button" className="ml-auto grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-surface3 hover:text-ink" onClick={close} aria-label="Đóng hướng dẫn">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <h2 className="text-sm font-semibold">{cur.title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink/85">{cur.body}</p>
        <div className="mt-3 flex items-center gap-2">
          <button type="button" className="text-xs text-muted hover:text-ink" onClick={close}>
            Bỏ qua
          </button>
          <span className="ml-auto" />
          {step > 0 && (
            <Button size="sm" onClick={() => setStep(step - 1)}>
              Trước
            </Button>
          )}
          <Button size="sm" variant="primary" data-autofocus autoFocus onClick={() => (last ? close() : setStep(step + 1))}>
            {last ? 'Bắt đầu dùng' : 'Tiếp'}
          </Button>
        </div>
      </div>
    </div>
  );
}
