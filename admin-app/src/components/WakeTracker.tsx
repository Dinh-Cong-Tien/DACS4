import { CheckCircle2, Loader2, X, Zap } from 'lucide-react';
import { closeWakeTracker, useWakeTracker, wakeSummary } from '../store/wakeTrackerStore';
import { ProgressBar } from './ui';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * v1.7: theo dõi kết quả Wake-on-LAN – "Đang chờ máy khởi động 2/5 · 1:12"; hết 4 phút (hoặc đủ máy) → kết quả cuối
 * và các máy chưa lên kèm gợi ý nguyên nhân thường gặp.
 */
export function WakeTracker() {
  const w = useWakeTracker((s) => s.watch);
  const open = useWakeTracker((s) => s.open);
  const now = useWakeTracker((s) => s.now);
  if (!w || !open) return null;
  const { up, total, pending, elapsedSec, finished } = wakeSummary(w, now);
  const allUp = pending.length === 0;
  return (
    <div className="card pointer-events-auto w-[320px] animate-slideRight p-3.5 shadow-pop" role="status" aria-live="polite">
      <div className="flex items-start gap-2.5">
        {allUp ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
        ) : finished ? (
          <Zap className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
        ) : (
          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-accent" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-semibold">
            {allUp ? 'Đã bật đủ máy' : finished ? 'Kết quả bật máy' : 'Đang chờ máy khởi động'}
            <span className="num ml-auto text-xs font-medium text-muted">
              {up}/{total} · {mmss(elapsedSec)}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-muted">Wake-on-LAN – máy trực tuyến lại khi Agent kết nối.</div>
        </div>
        <button className="-mr-1 -mt-1 rounded-md p-1 text-muted hover:bg-surface3 hover:text-ink" onClick={closeWakeTracker} aria-label="Đóng bảng theo dõi bật máy">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <ProgressBar value={total ? (up / total) * 100 : 0} tone={allUp ? 'ok' : finished ? 'warn' : 'accent'} thin className="mt-2.5" />
      {pending.length > 0 && (
        <div className="mt-2 text-2xs leading-relaxed text-muted">
          {finished ? 'Chưa lên sau 4 phút' : 'Đang chờ'}: <span className="num text-ink/80">{pending.slice(0, 8).join(', ')}</span>
          {pending.length > 8 && ` và ${pending.length - 8} máy khác`}
          {finished && <div className="mt-1">Kiểm tra: Wake-on-LAN trong BIOS, máy còn cắm điện / dây mạng, máy đã tắt bằng Shut down (không rút nguồn).</div>}
        </div>
      )}
    </div>
  );
}
