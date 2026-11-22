// Sơ đồ phòng máy (v1.6 F2, docs/06 Mục 3.2): lưới hàng × cột theo chỗ ngồi thật, lớp phủ Trạng thái / CPU / Cảnh báo,
// bấm máy → cùng menu hành động như thẻ; chế độ "Sắp xếp chỗ" kéo thả (HTML5 DnD) rồi PUT /rooms/{id}/layout.
import { AlertTriangle, ArrowDownAZ, Ban, Eraser, GripVertical, LayoutTemplate, Loader2, Monitor, Pencil, Save, X } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { realtime } from '../api/realtime';
import type { Computer, Room, RoomLayout } from '../api/types';
import { isRecentBlock } from '../lib/appPolicy';
import {
  LAYOUT_MAX,
  LAYOUT_MIN,
  alertOverlayKey,
  cpuColor,
  isWatchingBroadcast,
  layoutChanged,
  layoutFromComputers,
  layoutReducer,
  rowLabel,
  seatIndex,
  seatLabel,
  shortName,
  statusOverlayKey,
  suggestRows,
  validateLayout,
  type Overlay,
  type StatusOverlayKey,
} from '../lib/seatLayout';
import { loadSettings, saveSettings } from '../lib/settings';
import { useNow } from '../hooks/useNow';
import { useAlerts } from '../store/alertStore';
import { useBroadcast } from '../store/broadcastStore';
import { usePersonAt, useRoomExtras } from '../store/roomExtrasStore';
import { useTerms } from '../store/termsStore';
import { useThumbs } from '../store/thumbnailStore';
import { ComputerMenuItems, type ComputerHandlers } from './ComputerCard';
import { Badge, Button, Callout, Segmented, cx, toast } from './ui';

const STATUS_STYLE: Record<StatusOverlayKey, { cell: string; dot: string; label: string }> = {
  ONLINE: { cell: 'border-line-strong/60 bg-surface2', dot: 'bg-ok', label: 'Trực tuyến' },
  OFFLINE: { cell: 'border-dashed border-line bg-transparent', dot: 'bg-muted/60', label: 'Ngoại tuyến' },
  LOCKED: { cell: 'border-warn/50 bg-warn/[0.08]', dot: 'bg-warn', label: 'Đang khóa' },
  IN_EXAM: { cell: 'border-info/50 bg-info/[0.08]', dot: 'bg-info', label: 'Đang thi' },
  WATCHING: { cell: 'border-violet-400/55 bg-violet-400/[0.13]', dot: 'bg-violet-400', label: 'Đang nhận trình chiếu' },
};
const ALERT_STYLE = {
  alert: { cell: 'border-fuchsia-500/60 bg-fuchsia-500/[0.15]', dot: 'bg-fuchsia-500', label: 'Cảnh báo tài nguyên / vi phạm thi' },
  blocked: { cell: 'border-warn/60 bg-warn/[0.15]', dot: 'bg-warn', label: 'Vừa bị chặn ứng dụng (10 phút)' },
  none: { cell: 'border-line bg-surface2/70', dot: 'bg-muted/50', label: 'Không có cảnh báo' },
} as const;

interface Props {
  room: Room;
  computers: Record<number, Computer>;
  order: number[];
  admin: boolean;
  selected: Set<number>;
  onToggle: (id: number, shift: boolean) => void;
  handlers: ComputerHandlers;
  showThumbs: boolean;
}

/** GET /layout + /topic/rooms/{id}/layout. Server cũ (404/405) → dựng từ RoomDto/ComputerDto. */
function useRoomLayout(room: Room, computers: Computer[]) {
  const [layout, setLayout] = useState<RoomLayout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remoteVersion, setRemoteVersion] = useState(0);
  const computersRef = useRef(computers);
  computersRef.current = computers;
  useEffect(() => {
    let disposed = false;
    setLayout(null);
    setError(null);
    const load = () =>
      api
        .roomLayout(room.id)
        .then((l) => !disposed && (setLayout({ rows: l.rows, cols: l.cols, seats: l.seats ?? [] }), setError(null)))
        .catch((e) => {
          if (disposed) return;
          const s = apiError(e).status;
          if (s === 404 || s === 405) setLayout(layoutFromComputers(room.layoutRows, room.layoutCols, computersRef.current));
          else setError(apiError(e).message);
        });
    const unsub = realtime.subscribe(`/topic/rooms/${room.id}/layout`, (l: RoomLayout) => {
      if (disposed || (l.roomId != null && l.roomId !== room.id)) return;
      setLayout({ rows: l.rows, cols: l.cols, seats: l.seats ?? [] });
      setRemoteVersion((v) => v + 1);
    });
    const off = realtime.onConnected(load);
    if (!realtime.isConnected) void load();
    return () => {
      disposed = true;
      unsub();
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id]);
  return { layout, setLayout, error, remoteVersion };
}

function SmallThumb({ id }: { id: number }) {
  const t = useThumbs((s) => s.items[id]);
  if (!t) return <div className="surface-grid aspect-video w-full rounded-md bg-[#05080f] opacity-60" />;
  return <img src={t.src} alt="" draggable={false} className="aspect-video w-full rounded-md bg-black object-cover" />;
}

const SeatCell = memo(function SeatCell({
  c,
  label,
  overlay,
  watching,
  hasAlert,
  blocked,
  violation,
  selected,
  showThumbs,
  menuOpen,
  admin,
  handlers,
  onToggle,
  onOpenMenu,
  onCloseMenu,
}: {
  c: Computer;
  label: string;
  overlay: Overlay;
  watching: boolean;
  hasAlert: boolean;
  blocked: boolean;
  violation: boolean;
  selected: boolean;
  showThumbs: boolean;
  menuOpen: boolean;
  admin: boolean;
  handlers: ComputerHandlers;
  onToggle: (id: number, shift: boolean) => void;
  onOpenMenu: (id: number | null) => void;
  onCloseMenu: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  // Menu nổi (portal, position: fixed) để không bị khung cuộn ngang của sơ đồ cắt mất; thiếu chỗ phía dưới → mở lên trên.
  useLayoutEffect(() => {
    if (!menuOpen || !ref.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 256));
    setPos(window.innerHeight - r.bottom < 380 && r.top > 380 ? { left, bottom: window.innerHeight - r.top + 4 } : { left, top: r.bottom + 4 });
  }, [menuOpen]);
  useEffect(() => {
    if (!menuOpen) return;
    const inside = (t: EventTarget | null) => !!t && (ref.current?.contains(t as Node) || menuRef.current?.contains(t as Node));
    const onDown = (e: MouseEvent) => !inside(e.target) && onCloseMenu();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseMenu();
    const onScroll = (e: Event) => !inside(e.target) && onCloseMenu();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onCloseMenu);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onCloseMenu);
    };
  }, [menuOpen, onCloseMenu]);
  const offline = c.status === 'OFFLINE';
  const cpu = c.latestMetrics?.cpuPercent ?? null;
  // v1.8: người đang ngồi máy (đã vào buổi) → hiện tên gọi ở góc dưới thay cho nhãn chỗ, họ tên + mã trong tooltip.
  const person = usePersonAt(c.id);
  const tm = useTerms();
  // Ô của máy chưa xếp chỗ nhận label "—" → mô tả bằng chữ thay vì gạch ngang trơ trọi.
  const where = label === '—' ? 'chưa xếp chỗ' : `chỗ ${label}`;
  let cellCls: string;
  let style: React.CSSProperties | undefined;
  let dot: string;
  if (overlay === 'cpu') {
    const col = offline ? null : cpuColor(cpu);
    cellCls = col ? 'border-transparent' : 'border-line bg-surface2/70';
    style = col ? { background: `color-mix(in srgb, ${col} 24%, transparent)`, borderColor: `color-mix(in srgb, ${col} 65%, transparent)` } : undefined;
    dot = STATUS_STYLE[c.status].dot;
  } else if (overlay === 'alerts') {
    const k = alertOverlayKey(hasAlert || violation, blocked);
    cellCls = ALERT_STYLE[k].cell;
    dot = ALERT_STYLE[k].dot;
  } else {
    const k = statusOverlayKey(c.status, watching);
    cellCls = STATUS_STYLE[k].cell;
    dot = STATUS_STYLE[k].dot;
  }
  return (
    <div ref={ref} className={cx('relative', menuOpen && 'z-30')}>
      <button
        type="button"
        onClick={() => onOpenMenu(menuOpen ? null : c.id)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={`${c.computerName} · ${where} · ${STATUS_STYLE[c.status].label}${person ? `
${person.fullName} · ${tm.userCode} ${person.studentCode}` : ''} – bấm để mở thao tác`}
        className={cx(
          'group flex w-full flex-col gap-1 rounded-lg border p-1.5 text-left transition-colors hover:border-line-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
          cellCls,
          violation && 'animate-alarm',
          selected && 'ring-2 ring-accent ring-offset-1 ring-offset-surface',
        )}
        style={style}
      >
        <div className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => {}}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(c.id, e.shiftKey);
            }}
            className={cx('h-3.5 w-3.5 shrink-0', !selected && 'opacity-50 group-hover:opacity-100')}
            aria-label={`Chọn ${c.computerName}`}
          />
          <span className={cx('h-2 w-2 shrink-0 rounded-full', dot)} />
          <span className={cx('min-w-0 flex-1 truncate text-xs font-semibold', offline && 'text-muted')}>{shortName(c.computerName)}</span>
          {blocked && <Ban className="h-3 w-3 shrink-0 text-warn" aria-label="Vừa bị chặn ứng dụng" />}
        </div>
        {showThumbs && !offline && <SmallThumb id={c.id} />}
        <div className="flex items-center justify-between gap-1 text-2xs text-muted">
          {person ? <span className="min-w-0 truncate font-medium text-ink/85">{person.fullName.split(' ').pop()}</span> : <span className="num">{label}</span>}
          {/* Cùng ngưỡng màu với thanh CPU trên thẻ máy: > 85% đỏ, > 70% vàng. */}
          <span
            className={cx('num', offline || cpu == null ? 'text-muted/60' : cpu > 85 ? 'font-semibold text-crit' : cpu > 70 ? 'text-warn' : 'text-ink/80')}
            title={offline ? 'Máy ngoại tuyến – không có số liệu CPU' : cpu == null ? 'Chưa nhận số liệu CPU' : `CPU ${Math.round(cpu)}%`}
          >
            {offline || cpu == null ? '–' : `${Math.round(cpu)}%`}
          </span>
        </div>
      </button>
      {menuOpen &&
        pos &&
        createPortal(
          <div ref={menuRef} className="card fixed z-40 w-60 animate-scaleIn p-1 shadow-pop" style={pos} role="menu">
            <div className="px-2.5 pb-1 pt-1.5 text-2xs font-medium text-muted">
              <span className="font-mono">{c.computerName}</span> · {where}
            </div>
            <ComputerMenuItems c={c} admin={admin} handlers={handlers} close={onCloseMenu} full />
          </div>,
          document.body,
        )}
    </div>
  );
});

/** Ô trong chế độ sửa: kéo được, thả được. */
function EditChip({ c, label }: { c: Computer; label?: string }) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', String(c.id));
        e.dataTransfer.effectAllowed = 'move';
      }}
      className="flex cursor-grab items-center gap-1 rounded-lg border border-accent/40 bg-accent/[0.10] px-1.5 py-1.5 text-xs font-semibold active:cursor-grabbing"
      title={`Kéo để đổi chỗ ${c.computerName}`}
    >
      <GripVertical className="h-3.5 w-3.5 shrink-0 text-muted" />
      <span className="min-w-0 flex-1 truncate font-mono">{shortName(c.computerName)}</span>
      {label && <span className="num text-2xs font-normal text-muted">{label}</span>}
    </div>
  );
}

function DropZone({ onDropId, children, className, label }: { onDropId: (id: number) => void; children?: React.ReactNode; className?: string; label?: string }) {
  const [over, setOver] = useState(false);
  return (
    <div
      aria-label={label}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = Number(e.dataTransfer.getData('text/plain'));
        if (Number.isFinite(id) && id > 0) onDropId(id);
      }}
      className={cx(className, over && 'border-accent bg-accent/[0.08]')}
    >
      {children}
    </div>
  );
}

function Legend({ overlay }: { overlay: Overlay }) {
  const items: { cls?: string; style?: React.CSSProperties; label: string }[] =
    overlay === 'status'
      ? (['ONLINE', 'OFFLINE', 'LOCKED', 'IN_EXAM', 'WATCHING'] as StatusOverlayKey[]).map((k) => ({ cls: STATUS_STYLE[k].dot, label: STATUS_STYLE[k].label }))
      : overlay === 'alerts'
        ? (['alert', 'blocked', 'none'] as const).map((k) => ({ cls: ALERT_STYLE[k].dot, label: ALERT_STYLE[k].label }))
        : [0, 30, 60, 80, 90].map((v) => ({ style: { background: cpuColor(v)! }, label: v === 90 ? '≥ 90%' : `${v}%` }));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted" aria-label="Chú thích màu">
      {overlay === 'cpu' && <span className="font-semibold">CPU:</span>}
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <span className={cx('h-2.5 w-2.5 rounded-sm', it.cls)} style={it.style} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

export function SeatMap({ room, computers, order, admin, selected, onToggle, handlers, showThumbs }: Props) {
  const tm = useTerms();
  const list = useMemo(() => order.map((id) => computers[id]).filter(Boolean), [order, computers]);
  const { layout, setLayout, error, remoteVersion } = useRoomLayout(room, list);
  const [overlay, setOverlayState] = useState<Overlay>(() => loadSettings().seatOverlay);
  const setOverlay = (o: Overlay) => {
    setOverlayState(o);
    saveSettings({ seatOverlay: o });
  };
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const closeMenu = useCallback(() => setMenuFor(null), []);

  // ---- dữ liệu lớp phủ ----
  const serverActive = useBroadcast((s) => s.serverActive);
  const resource = useAlerts((s) => s.resource);
  const history = useAlerts((s) => s.history);
  const flashing = useAlerts((s) => s.flashing);
  const lastBlockAt = useRoomExtras((s) => s.lastBlockAt);
  const now = useNow(30_000);
  const alertIds = useMemo(() => {
    const ids = new Set<number>();
    for (const r of resource) if (r.alert.status === 'OPEN') ids.add(r.alert.computerId);
    for (const h of history) if (now - h.receivedAt < 10 * 60_000) ids.add(h.computerId);
    return ids;
  }, [resource, history, now]);

  // ---- chế độ sửa ----
  const [editing, setEditing] = useState(false);
  const [draft, dispatch] = useReducer(layoutReducer, { rows: 5, cols: 8, seats: [] });
  const [saving, setSaving] = useState(false);
  const [staleDraft, setStaleDraft] = useState(false);
  const editVersion = useRef(0);
  const startEdit = () => {
    if (!layout) return;
    dispatch({ type: 'reset', layout });
    editVersion.current = remoteVersion;
    setStaleDraft(false);
    setMenuFor(null);
    setEditing(true);
  };
  useEffect(() => {
    if (editing && remoteVersion !== editVersion.current) setStaleDraft(true);
  }, [remoteVersion, editing]);

  const view = editing ? draft : layout;
  const idx = useMemo(() => seatIndex(view?.seats ?? []), [view]);
  const placed = useMemo(() => new Set((view?.seats ?? []).map((s) => s.computerId)), [view]);
  // Bỏ chỗ ngồi của máy không còn ở phòng (vừa chuyển phòng) khỏi lượt hiển thị.
  const unplaced = list.filter((c) => !placed.has(c.id));
  const errors = editing ? validateLayout(draft, list.map((c) => c.id)) : [];
  const dirty = editing && layout ? layoutChanged(draft, layout) : false;

  const save = async () => {
    if (errors.length) return;
    setSaving(true);
    try {
      const r = await api.saveRoomLayout(room.id, draft);
      setLayout({ rows: r?.rows ?? draft.rows, cols: r?.cols ?? draft.cols, seats: r?.seats ?? draft.seats });
      editVersion.current = remoteVersion + 1;
      setEditing(false);
      toast('success', 'Đã lưu sơ đồ phòng', `${room.roomName}: ${draft.rows} hàng × ${draft.cols} cột, ${draft.seats.length} máy đã xếp chỗ.`);
    } catch (e) {
      toast('error', 'Không lưu được sơ đồ phòng', apiError(e).message);
    } finally {
      setSaving(false);
    }
  };

  if (error && !layout) {
    return (
      <Callout tone="warn" icon={<AlertTriangle />} title="Không tải được sơ đồ phòng">
        {error}
      </Callout>
    );
  }
  if (!view) {
    return (
      <div className="card flex h-64 items-center justify-center gap-2 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" /> Đang tải sơ đồ phòng...
      </div>
    );
  }

  const cols = view.cols;
  const gridStyle = { gridTemplateColumns: `24px repeat(${cols}, minmax(${showThumbs && !editing ? 96 : 84}px, 1fr))` };

  return (
    <div className="card mb-6 p-4">
      {/* Thanh công cụ */}
      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        {!editing ? (
          <>
            <Segmented
              label="Lớp phủ sơ đồ"
              value={overlay}
              onChange={setOverlay}
              items={[
                { key: 'status', label: 'Trạng thái', title: 'Tô màu ô theo trạng thái máy' },
                { key: 'cpu', label: 'CPU', title: 'Tô màu ô theo mức sử dụng CPU' },
                { key: 'alerts', label: 'Cảnh báo', title: 'Làm nổi máy có cảnh báo hoặc vừa bị chặn ứng dụng' },
              ]}
            />
            <Legend overlay={overlay} />
            <span className="ml-auto" />
            <span className="text-2xs text-muted" title="Kích thước sơ đồ và số máy đã được xếp chỗ ngồi">
              <span className="num text-ink/85">{view.rows}</span> hàng × <span className="num text-ink/85">{view.cols}</span> cột ·{' '}
              <span className="num text-ink/85">
                {list.length - unplaced.length}/{list.length}
              </span>{' '}
              máy đã xếp chỗ
            </span>
            <Button size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={startEdit} title="Kéo thả máy vào đúng vị trí ngồi trong phòng">
              Sắp xếp chỗ
            </Button>
          </>
        ) : (
          <>
            <span className="flex items-center gap-2 text-sm font-semibold text-accent">
              <LayoutTemplate className="h-4 w-4" /> Đang sắp xếp chỗ
            </span>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              Hàng
              <input
                type="number"
                min={LAYOUT_MIN}
                max={LAYOUT_MAX}
                value={draft.rows}
                onChange={(e) => dispatch({ type: 'resize', rows: Number(e.target.value), cols: draft.cols })}
                className="field h-8 w-16 text-center"
                aria-label="Số hàng"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              Cột
              <input
                type="number"
                min={LAYOUT_MIN}
                max={LAYOUT_MAX}
                value={draft.cols}
                onChange={(e) => dispatch({ type: 'resize', rows: draft.rows, cols: Number(e.target.value) })}
                className="field h-8 w-16 text-center"
                aria-label="Số cột"
              />
            </label>
            <Button
              size="sm"
              variant="soft"
              icon={<ArrowDownAZ className="h-3.5 w-3.5" />}
              onClick={() => {
                if (draft.rows * draft.cols < list.length) dispatch({ type: 'resize', rows: suggestRows(list.length, draft.cols), cols: draft.cols });
                dispatch({ type: 'auto', computers: list });
              }}
              title="Xếp máy theo tên (PC01, PC02…) lần lượt từng hàng, trái sang phải"
            >
              Tự xếp theo tên
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<Eraser className="h-3.5 w-3.5" />}
              onClick={() => dispatch({ type: 'clear' })}
              disabled={!draft.seats.length}
              title={draft.seats.length ? 'Đưa mọi máy về khay “Chưa xếp chỗ”' : 'Chưa có máy nào được xếp chỗ'}
            >
              Bỏ xếp tất cả
            </Button>
            <span className="ml-auto" />
            <Button size="sm" icon={<X className="h-3.5 w-3.5" />} onClick={() => setEditing(false)} disabled={saving}>
              Hủy
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={<Save className="h-3.5 w-3.5" />}
              loading={saving}
              disabled={!dirty || errors.length > 0}
              title={errors.length ? 'Sửa các lỗi bên dưới trước khi lưu' : !dirty ? 'Chưa có thay đổi nào để lưu' : 'Lưu sơ đồ cho mọi người dùng'}
              onClick={() => void save()}
            >
              Lưu sơ đồ
            </Button>
          </>
        )}
      </div>

      {editing && staleDraft && (
        <Callout
          tone="warn"
          icon={<AlertTriangle />}
          className="mb-3"
          action={
            <Button size="xs" onClick={() => layout && (dispatch({ type: 'reset', layout }), (editVersion.current = remoteVersion), setStaleDraft(false))}>
              Tải bản mới
            </Button>
          }
        >
          Người khác vừa lưu sơ đồ của phòng này. Lưu bản của bạn sẽ ghi đè lên bản đó.
        </Callout>
      )}
      {editing && errors.length > 0 && (
        <Callout tone="crit" icon={<AlertTriangle />} className="mb-3">
          {errors.slice(0, 3).join(' ')}
        </Callout>
      )}

      {/* Bảng / bàn giảng viên */}
      <div className="overflow-x-auto pb-1">
        <div className="min-w-fit">
          <div className="mb-2 grid gap-1.5" style={gridStyle}>
            <span />
            <div
              className="flex h-8 items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface2 text-2xs font-medium text-muted"
              style={{ gridColumn: `2 / span ${cols}` }}
            >
              <Monitor className="h-3.5 w-3.5" /> Bảng · Bàn {tm.manager}
            </div>
          </div>
          {/* Nhãn cột */}
          <div className="mb-1 grid gap-1.5" style={gridStyle}>
            <span />
            {Array.from({ length: cols }, (_, c) => (
              <span key={c} className="num text-center text-2xs font-semibold text-muted">
                {c + 1}
              </span>
            ))}
          </div>
          {Array.from({ length: view.rows }, (_, r) => (
            <div key={r} className="mb-1.5 grid gap-1.5" style={gridStyle}>
              <span className="num flex items-center justify-center text-xs font-semibold text-muted">{rowLabel(r)}</span>
              {Array.from({ length: cols }, (_, col) => {
                const id = idx.get(`${r}:${col}`);
                const c = id != null ? computers[id] : undefined;
                const label = seatLabel(r, col);
                if (editing) {
                  return (
                    <DropZone
                      key={col}
                      label={`Ô ${label}`}
                      onDropId={(cid) => dispatch({ type: 'place', computerId: cid, row: r, col })}
                      className={cx('flex min-h-[44px] flex-col justify-center rounded-xl border p-1', c ? 'border-transparent' : 'border-dashed border-line-strong/70')}
                    >
                      {c ? <EditChip c={c} label={label} /> : <span className="num text-center text-2xs text-muted/60">{label}</span>}
                    </DropZone>
                  );
                }
                if (!c) {
                  return (
                    <div
                      key={col}
                      className="flex min-h-[52px] items-center justify-center rounded-xl border border-dashed border-line/80 text-2xs text-muted/50"
                      aria-label={`Ô ${label} trống`}
                    >
                      <span className="num">{label}</span>
                    </div>
                  );
                }
                return (
                  <SeatCell
                    key={col}
                    c={c}
                    label={label}
                    overlay={overlay}
                    watching={isWatchingBroadcast(serverActive, room.id, c.id)}
                    hasAlert={alertIds.has(c.id)}
                    blocked={isRecentBlock(lastBlockAt[c.id], now)}
                    violation={!!flashing[c.id]}
                    selected={selected.has(c.id)}
                    showThumbs={showThumbs}
                    menuOpen={menuFor === c.id}
                    admin={admin}
                    handlers={handlers}
                    onToggle={onToggle}
                    onOpenMenu={setMenuFor}
                    onCloseMenu={closeMenu}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Khay chưa xếp chỗ */}
      {(editing || unplaced.length > 0) && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="mb-2 flex items-center gap-2">
            <span className="eyebrow">Chưa xếp chỗ</span>
            <Badge tone={unplaced.length ? 'warn' : 'muted'} size="sm">
              <span className="num">{unplaced.length}</span> máy
            </Badge>
            {!editing && <span className="text-2xs text-muted">Bấm “Sắp xếp chỗ” để kéo các máy này vào sơ đồ.</span>}
            {editing && <span className="text-2xs text-muted">Kéo máy vào ô trên lưới; kéo máy từ lưới thả vào đây để bỏ chỗ ngồi.</span>}
          </div>
          {editing ? (
            <DropZone
              label="Khay chưa xếp chỗ"
              onDropId={(cid) => dispatch({ type: 'unplace', computerId: cid })}
              className="grid min-h-[52px] grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-1.5 rounded-xl border border-dashed border-line-strong p-2"
            >
              {unplaced.map((c) => (
                <EditChip key={c.id} c={c} />
              ))}
              {!unplaced.length && <span className="col-span-full self-center text-center text-2xs text-muted">Mọi máy đã có chỗ ngồi.</span>}
            </DropZone>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-1.5">
              {unplaced.map((c) => (
                <SeatCell
                  key={c.id}
                  c={c}
                  label="—"
                  overlay={overlay}
                  watching={isWatchingBroadcast(serverActive, room.id, c.id)}
                  hasAlert={alertIds.has(c.id)}
                  blocked={isRecentBlock(lastBlockAt[c.id], now)}
                  violation={!!flashing[c.id]}
                  selected={selected.has(c.id)}
                  showThumbs={false}
                  menuOpen={menuFor === c.id}
                  admin={admin}
                  handlers={handlers}
                  onToggle={onToggle}
                  onOpenMenu={setMenuFor}
                  onCloseMenu={closeMenu}
                />
              ))}
            </div>
          )}
        </div>
      )}
      {!editing && <p className="mt-3 text-2xs text-muted">Bấm vào máy để mở thao tác; tích ô vuông để chọn nhiều máy (giữ Shift để chọn một dải, dùng chung với chế độ Lưới).</p>}
    </div>
  );
}
