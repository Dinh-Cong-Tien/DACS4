import { CheckCheck, MessageSquareText, X } from 'lucide-react';
import { closeReceipts, receiptSummary, useMessageReceipts } from '../store/messageReceiptStore';
import { useTerms } from '../store/termsStore';
import { ProgressBar, cx } from './ui';

const LEVEL_TEXT = { INFO: 'Thông báo', WARNING: 'Nhắc nhở', URGENT: 'Khẩn' } as const;

/**
 * v1.7: bảng nhỏ góc dưới trái – tin nhắn vừa gửi đã được bao nhiêu sinh viên bấm "Đã hiểu", máy nào chưa xem.
 * Cập nhật trực tiếp theo sự kiện MESSAGE_READ; đóng được, tin mới gửi sẽ mở lại.
 */
export function MessageReceipts() {
  const t = useTerms();
  const m = useMessageReceipts((s) => s.current);
  const open = useMessageReceipts((s) => s.open);
  if (!m || !open) return null;
  const { read, total, unread } = receiptSummary(m);
  const done = total > 0 && read === total;
  return (
    <div className="card pointer-events-auto w-[320px] animate-slideRight p-3.5 shadow-pop" role="status" aria-live="polite">
      <div className="flex items-start gap-2.5">
        <MessageSquareText className={cx('mt-0.5 h-4 w-4 shrink-0', m.level === 'URGENT' ? 'text-crit' : m.level === 'WARNING' ? 'text-warn' : 'text-info')} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-semibold">
            Tin nhắn {LEVEL_TEXT[m.level].toLowerCase()}
            <span className="num ml-auto text-xs font-medium text-muted">
              Đã xem {read}/{total}
            </span>
          </div>
          <div className="mt-0.5 truncate text-xs text-muted" title={m.text}>
            {m.text}
          </div>
        </div>
        <button className="-mr-1 -mt-1 rounded-md p-1 text-muted hover:bg-surface3 hover:text-ink" onClick={closeReceipts} aria-label="Đóng bảng theo dõi tin nhắn">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <ProgressBar value={total ? (read / total) * 100 : 0} tone={done ? 'ok' : 'info'} thin className="mt-2.5" />
      <div className="mt-2 text-2xs leading-relaxed text-muted">
        {done ? (
          <span className="inline-flex items-center gap-1 text-ok">
            <CheckCheck className="h-3.5 w-3.5" /> Tất cả {t.user} đã bấm “Đã hiểu”.
          </span>
        ) : (
          <>
            Chưa xem: <span className="num text-ink/80">{unread.slice(0, 8).join(', ')}</span>
            {unread.length > 8 && ` và ${unread.length - 8} máy khác`}
          </>
        )}
      </div>
    </div>
  );
}
