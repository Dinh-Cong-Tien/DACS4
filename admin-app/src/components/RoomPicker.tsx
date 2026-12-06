// v1.18 – ô chọn phòng máy có tìm kiếm (thay <select> khi nhiều phòng). Từ ROOM_SEARCH_MIN phòng trở lên mới hiện ô tìm;
// bàn phím: ↑ ↓ chọn, Enter xác nhận, Esc đóng. allLabel → thêm dòng "Tất cả phòng" (value = null) cho bộ lọc.
import { Building2, Check, ChevronsUpDown, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Room } from '../api/types';
import { ROOM_SEARCH_MIN, searchRooms } from '../lib/roomSearch';
import { cx } from './ui';

type PickRoom = Pick<Room, 'id' | 'roomName'> & Partial<Pick<Room, 'ipSubnet' | 'description' | 'teacherUsernames' | 'computerCount' | 'onlineCount'>>;

interface Option {
  id: number | null;
  room: PickRoom | null;
}

export function RoomPicker({
  rooms,
  value,
  onChange,
  allLabel,
  id,
  ariaLabel,
  className,
  showIcon = true,
  showMeta = true,
}: {
  rooms: readonly PickRoom[];
  value: number | null;
  onChange: (id: number | null) => void;
  /** Có → thêm lựa chọn "tất cả" (value = null) ở đầu danh sách. */
  allLabel?: string;
  id?: string;
  ariaLabel?: string;
  className?: string;
  showIcon?: boolean;
  /** Hiện số máy trực tuyến / tổng ở mỗi dòng. */
  showMeta?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const searchable = rooms.length >= ROOM_SEARCH_MIN;

  const options: Option[] = useMemo(() => {
    const found = searchRooms(rooms, searchable ? query : '').map((r) => ({ id: r.id, room: r }));
    return allLabel != null && !query.trim() ? [{ id: null, room: null }, ...found] : found;
  }, [rooms, query, searchable, allLabel]);

  const current = rooms.find((r) => r.id === value) ?? null;
  const label = current ? current.roomName : allLabel ?? 'Chọn phòng máy';

  const openList = () => {
    setQuery('');
    setOpen(true);
  };
  const close = (focusButton = true) => {
    setOpen(false);
    setQuery('');
    if (focusButton) buttonRef.current?.focus();
  };
  const pick = (o: Option | undefined) => {
    if (!o) return;
    if (o.id !== value) onChange(o.id);
    close();
  };

  // Mở → đánh dấu dòng đang chọn; đổi truy vấn → về dòng đầu.
  useEffect(() => {
    if (!open) return;
    const i = options.findIndex((o) => o.id === value);
    setActive(query.trim() || i < 0 ? 0 : i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query]);
  useEffect(() => {
    if (open && searchable) inputRef.current?.focus();
  }, [open, searchable]);
  // Giữ dòng đang đánh dấu trong tầm nhìn.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);
  // Bấm ra ngoài → đóng.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onKey = (e: KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Home' && !searchable) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End' && !searchable) {
      e.preventDefault();
      setActive(options.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(options[active]);
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  return (
    <div ref={rootRef} className={cx('relative', className)} onKeyDown={onKey}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        className={cx('field flex items-center gap-2 text-left font-medium', showIcon ? 'pl-2.5' : '')}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel ? `${ariaLabel}: ${label}` : undefined}
        title={current ? `${current.roomName}${current.ipSubnet ? ` · ${current.ipSubnet}` : ''}` : label}
        onClick={() => (open ? close() : openList())}
      >
        {showIcon && <Building2 className="h-3.5 w-3.5 shrink-0 text-muted" />}
        <span className={cx('min-w-0 flex-1 truncate', !current && allLabel == null && 'text-muted')}>{label}</span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted" />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-full min-w-[260px] overflow-hidden rounded-lg border border-line-strong bg-surface shadow-xl">
          {searchable && (
            <div className="relative border-b border-line">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                ref={inputRef}
                className="h-9 w-full bg-transparent pl-8 pr-2 text-sm outline-none placeholder:text-muted"
                placeholder={`Tìm trong ${rooms.length} phòng…`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                role="combobox"
                aria-expanded
                aria-controls={listId}
                aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
                aria-label="Tìm phòng máy"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          )}
          <ul ref={listRef} id={listId} role="listbox" aria-label={ariaLabel ?? 'Phòng máy'} className="max-h-72 overflow-y-auto py-1">
            {options.length === 0 ? (
              <li className="px-3 py-3 text-center text-xs text-muted" role="status">
                Không có phòng nào khớp “{query.trim()}”
              </li>
            ) : (
              options.map((o, i) => {
                const selected = o.id === value;
                return (
                  <li
                    key={o.id ?? 'all'}
                    id={`${listId}-${i}`}
                    data-index={i}
                    data-room-id={o.id ?? ''}
                    role="option"
                    aria-selected={selected}
                    title={o.room ? o.room.roomName : allLabel}
                    className={cx(
                      'flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-sm',
                      i === active ? 'bg-accent/[0.12] text-ink' : 'text-ink/90',
                    )}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(o)}
                  >
                    <Check className={cx('h-3.5 w-3.5 shrink-0 text-accent', !selected && 'invisible')} />
                    <span className="min-w-0 flex-1">
                      <span className={cx('block truncate', selected && 'font-semibold')}>{o.room ? o.room.roomName : allLabel}</span>
                      {o.room?.ipSubnet && <span className="num block truncate text-2xs text-muted">{o.room.ipSubnet}</span>}
                    </span>
                    {showMeta && o.room && o.room.computerCount != null && (
                      <span className="num shrink-0 text-2xs text-muted" title={`${o.room.onlineCount ?? 0} máy trực tuyến / ${o.room.computerCount} máy`}>
                        {o.room.onlineCount ?? 0}/{o.room.computerCount}
                      </span>
                    )}
                  </li>
                );
              })
            )}
          </ul>
          {searchable && query.trim() && options.length > 0 && (
            <div className="border-t border-line px-3 py-1 text-2xs text-muted">
              {options.length}/{rooms.length} phòng
            </div>
          )}
        </div>
      )}
    </div>
  );
}
