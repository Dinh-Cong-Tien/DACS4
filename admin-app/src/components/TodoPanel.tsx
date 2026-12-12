import { ChevronRight, CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { TONE_BG, cx, type Tone } from './ui';

/** Một việc cần xử lý trên trang Tổng quan (chỉ hiện khi `count > 0`). */
export type TodoItem = { key: string; tone: Tone; count: number; text: ReactNode; to: string; action: string };

const RANK: Partial<Record<Tone, number>> = { crit: 0, warn: 1, info: 2, accent: 3 };

/**
 * "Cần xử lý trước" – đặt đầu trang Tổng quan (mẫu đọc F: mắt đi từ trên-trái). Gom các việc đang chờ giảng viên, xếp đỏ →
 * vàng → xanh; không có việc gì → 1 dòng xanh gọn thay vì để trống. Trước đây giảng viên phải dò 8 thẻ số liệu để tự suy ra.
 */
export function TodoPanel({ items }: { items: TodoItem[] }) {
  const list = items.filter((i) => i.count > 0).sort((a, b) => (RANK[a.tone] ?? 9) - (RANK[b.tone] ?? 9));
  if (!list.length)
    return (
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-ok/30 bg-ok/[0.06] px-4 py-2.5 text-sm text-ok" role="status">
        <CircleCheck className="h-4 w-4 shrink-0" />
        Không có việc nào cần xử lý ngay.
      </div>
    );
  return (
    <section className="card mb-4 overflow-hidden" aria-label="Cần xử lý trước">
      <h2 className="border-b border-line px-4 py-2.5 text-sm font-semibold">
        Cần xử lý trước <span className="num ml-1 text-muted">· {list.length}</span>
      </h2>
      <ul className="divide-y divide-line">
        {list.map((i) => (
          <li key={i.key}>
            <Link to={i.to} className="group flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-surface3/60">
              <span className={cx('h-2 w-2 shrink-0 rounded-full', TONE_BG[i.tone])} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{i.text}</span>
              <span className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-accent group-hover:underline">
                {i.action} <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
