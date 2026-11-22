// Nút sao chép nhỏ (mã phòng, mã kích hoạt, hướng dẫn): đổi sang dấu tích 1,5 giây sau khi chép.
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { cx, toast } from './ui';

export function copyText(text: string): Promise<boolean> {
  if (!navigator.clipboard) {
    toast('error', 'Không sao chép được', 'Hãy bôi đen nội dung rồi nhấn Ctrl+C.');
    return Promise.resolve(false);
  }
  return navigator.clipboard
    .writeText(text)
    .then(() => true)
    .catch(() => {
      toast('error', 'Không sao chép được', 'Hãy bôi đen nội dung rồi nhấn Ctrl+C.');
      return false;
    });
}

export function CopyButton({ text, label, className, size = 'md' }: { text: string; label: string; className?: string; size?: 'sm' | 'md' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void copyText(text).then((ok) => {
          if (!ok) return;
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className={cx(
        'grid shrink-0 place-items-center rounded-md transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
        size === 'sm' ? 'h-6 w-6' : 'h-7 w-7',
        done ? 'text-ok' : 'text-muted hover:bg-surface3 hover:text-ink',
        className,
      )}
      title={done ? 'Đã sao chép' : label}
      aria-label={done ? 'Đã sao chép' : label}
    >
      {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}
