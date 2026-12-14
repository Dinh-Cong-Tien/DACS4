// FT-05 – bảng lệnh nhanh (Ctrl+K): gõ vài chữ để chuyển trang hoặc chạy lệnh của trang đang mở, không cần chuột.
import { CornerDownLeft, LogOut, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { matchesText } from '../lib/textSearch';
import { isAdmin, useAuth } from '../store/authStore';
import { usePaletteCommands, type PaletteCommand } from '../store/commandRegistry';
import { useQbank } from '../store/qbankStore';
import { navFor } from './layout/nav';
import { cx } from './ui';

export const PALETTE_SHORTCUT = 'Ctrl+K';

/** Lọc + giữ thứ tự: lệnh của trang trước, rồi chuyển trang, rồi lệnh chung. Lệnh bị vô hiệu ẩn đi khi đang tìm. */
export function filterCommands(all: PaletteCommand[], query: string): PaletteCommand[] {
  const q = query.trim();
  return all.filter((c) => (q ? !c.disabled && matchesText(q, [c.label, c.group, c.keywords]) : true));
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const navigate = useNavigate();
  const admin = isAdmin(useAuth((s) => s.user));
  const qbank = useQbank((s) => s.supported);
  const owners = usePaletteCommands((s) => s.owners);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        // Đang có hộp thoại khác (vd. Điều khiển từ xa – Ctrl+K phải tới máy trạm) → không chiếm phím
        const other = document.querySelector('[role=dialog][aria-modal=true]:not([aria-label="Bảng lệnh nhanh"])');
        if (other) return;
        e.preventDefault();
        setOpen((v) => {
          if (!v) restore.current = document.activeElement as HTMLElement | null;
          return !v;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  const all = useMemo<PaletteCommand[]>(() => {
    // Lệnh của trang đang mở trước, "Trợ giúp" xuống cuối
    const all = Object.values(owners).flat();
    const page = [...all.filter((c) => c.group !== 'Trợ giúp')];
    const help = all.filter((c) => c.group === 'Trợ giúp');
    const nav = navFor(admin, qbank).map<PaletteCommand>((n) => ({
      id: `nav:${n.to}`,
      label: `Mở ${n.label}`,
      group: 'Chuyển trang',
      keywords: n.group,
      run: () => navigate(n.to),
    }));
    const global: PaletteCommand[] = [{ id: 'logout', label: 'Đăng xuất', group: 'Tài khoản', run: () => useAuth.getState().logout('manual') }];
    return [...page, ...nav, ...global, ...help];
  }, [owners, admin, qbank, navigate]);

  const items = useMemo(() => filterCommands(all, query), [all, query]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const close = () => {
    setOpen(false);
    setTimeout(() => restore.current?.focus?.(), 0);
  };
  const run = (c: PaletteCommand | undefined) => {
    if (!c || c.disabled) return;
    setOpen(false);
    // Chạy sau khi bảng đóng – lệnh mở hộp thoại không bị bảng lệnh chặn focus.
    setTimeout(() => c.run(), 0);
  };

  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Bảng lệnh nhanh">
      <div className="fixed inset-0 animate-fadeIn bg-[#01060b]/60" onMouseDown={close} />
      <div className="card relative w-full max-w-xl overflow-hidden shadow-pop">
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search className="h-4 w-4 text-muted" />
          <input
            ref={input}
            className="h-12 flex-1 bg-transparent text-sm placeholder:text-muted"
            style={{ outline: 'none' }}
            placeholder="Gõ lệnh hoặc tên trang… (vd. khóa, cảnh báo, bài tập)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `palette-${items[active].id}` : undefined}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(items[active]);
              }
            }}
          />
          <kbd className="rounded border border-line px-1.5 py-0.5 text-xs text-muted">Esc</kbd>
        </div>
        <ul ref={list} id="palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto py-1.5">
          {!items.length && <li className="px-4 py-6 text-center text-sm text-muted">Không có lệnh nào khớp “{query.trim()}”.</li>}
          {items.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <li key={c.id} role="presentation">
                {header && <div className="px-4 pb-1 pt-2.5 text-xs font-semibold uppercase tracking-wide text-muted">{header}</div>}
                <div
                  id={`palette-${c.id}`}
                  data-idx={i}
                  role="option"
                  aria-selected={i === active}
                  aria-disabled={c.disabled || undefined}
                  onMouseMove={() => setActive(i)}
                  onClick={() => run(c)}
                  className={cx(
                    'mx-1.5 flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm',
                    i === active ? 'bg-accent/[0.12] text-ink' : 'text-ink/90',
                    c.disabled && 'cursor-not-allowed opacity-45',
                  )}
                >
                  {c.id === 'logout' && <LogOut className="h-4 w-4 text-muted" />}
                  <span className="flex-1 truncate">{c.label}</span>
                  {c.keys && <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-xs text-muted">{c.keys}</kbd>}
                  {i === active && <CornerDownLeft className="h-3.5 w-3.5 text-muted" />}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-xs text-muted">
          <span>↑↓ chọn</span>
          <span>Enter chạy</span>
          <span className="ml-auto">{PALETTE_SHORTCUT} mở / đóng</span>
        </div>
      </div>
    </div>
  );
}
