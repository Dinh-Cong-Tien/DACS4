// v1.15 – Ảnh bằng chứng chống gian lận: tải ảnh có token (http → Blob → object URL), ảnh thu nhỏ lazy, trình xem ảnh (lightbox).
import { ChevronLeft, ChevronRight, ImageOff, Maximize2, ShieldCheck, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { fmtDateTime, fmtTime, VIOLATION_LABEL } from '../lib/format';
import { fmtOffset, type EvidenceView } from '../lib/integrity';
import { cx, IconButton, Spinner } from './ui';

/**
 * Bộ nhớ ảnh của 1 ngăn chi tiết: mỗi ảnh tải 1 lần, dùng chung cho ảnh thu nhỏ và trình xem ảnh.
 * `dispose()` (đóng ngăn / đổi người) thu hồi mọi object URL; ảnh về sau khi đã dispose bị thu hồi ngay.
 */
export class EvidenceCache {
  private urls = new Map<number, Promise<string>>();
  private created: string[] = [];
  private disposed = false;
  constructor(private examId: number) {}

  get(id: number): Promise<string> {
    let p = this.urls.get(id);
    if (!p) {
      p = api.evidenceImage(this.examId, id).then((blob) => {
        const url = URL.createObjectURL(blob);
        if (this.disposed) {
          URL.revokeObjectURL(url);
          throw new Error('disposed');
        }
        this.created.push(url);
        return url;
      });
      this.urls.set(id, p);
      // Lỗi → bỏ khỏi bộ nhớ để lần sau thử lại.
      p.catch(() => {
        if (this.urls.get(id) === p) this.urls.delete(id);
      });
    }
    return p;
  }

  dispose() {
    this.disposed = true;
    for (const u of this.created) URL.revokeObjectURL(u);
    this.created = [];
    this.urls.clear();
  }
}

/** Tải object URL của 1 ảnh khi `active` (vd. đã cuộn tới). */
function useEvidenceUrl(cache: EvidenceCache | null, id: number, active: boolean) {
  const [state, setState] = useState<{ url: string | null; error: string | null }>({ url: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setState({ url: null, error: null });
  }, [cache, id]);
  useEffect(() => {
    if (!cache || !active) return;
    let live = true;
    cache
      .get(id)
      .then((url) => {
        if (live) setState({ url, error: null });
      })
      .catch((e) => {
        if (!live || (e instanceof Error && e.message === 'disposed')) return;
        setState({ url: null, error: apiError(e).status === 404 ? 'Ảnh không còn trên máy chủ' : 'Không tải được ảnh' });
      });
    return () => {
      live = false;
    };
  }, [cache, id, active, attempt]);
  return { ...state, retry: () => setAttempt((a) => a + 1) };
}

/** Ảnh thu nhỏ – chỉ tải khi xuất hiện trong khung nhìn (IntersectionObserver). */
export function EvidenceThumb({ cache, item, onOpen }: { cache: EvidenceCache | null; item: EvidenceView; onOpen: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible(true);
      },
      { rootMargin: '120px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  const { url, error } = useEvidenceUrl(cache, item.id, visible);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onOpen}
      title={`Xem ảnh – ${item.foregroundProcess ?? 'không rõ cửa sổ'}${item.capturedAt ? ` lúc ${fmtTime(item.capturedAt)}` : ''}`}
      className="group relative grid h-[68px] w-[120px] shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-surface2 transition hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      {url ? (
        <img src={url} alt="Ảnh bằng chứng" className="h-full w-full object-cover" draggable={false} />
      ) : error ? (
        <span className="flex flex-col items-center gap-0.5 px-1 text-center text-2xs text-muted">
          <ImageOff className="h-4 w-4" />
          {error}
        </span>
      ) : (
        <Spinner className="h-4 w-4 text-muted" />
      )}
      <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/40 text-white opacity-0 transition group-hover:opacity-100">
        <Maximize2 className="h-4 w-4" />
      </span>
    </button>
  );
}

const ZOOMS = [1, 1.5, 2, 3];

/**
 * Trình xem ảnh: phóng to / thu nhỏ, trước / sau trong cùng người, thông tin ảnh.
 * Esc chỉ đóng trình xem (bắt ở pha capture + preventDefault → ngăn chi tiết bỏ qua phím này).
 */
export function EvidenceLightbox({
  items,
  index,
  cache,
  onIndex,
  onClose,
  title,
}: {
  items: EvidenceView[];
  index: number | null;
  cache: EvidenceCache | null;
  onIndex: (i: number) => void;
  onClose: () => void;
  title?: string;
}) {
  const open = index != null && index >= 0 && index < items.length;
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    setZoom(0);
  }, [index]);
  const stateRef = useRef({ index, len: items.length, onIndex, onClose });
  stateRef.current = { index, len: items.length, onIndex, onClose };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      if (s.index == null) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        s.onClose();
      } else if (e.key === 'ArrowLeft' && s.index > 0) {
        e.preventDefault();
        s.onIndex(s.index - 1);
      } else if (e.key === 'ArrowRight' && s.index < s.len - 1) {
        e.preventDefault();
        s.onIndex(s.index + 1);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(ZOOMS.length - 1, z + 1));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0, z - 1));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
  const item = open ? items[index] : null;
  const { url, error, retry } = useEvidenceUrl(cache, item?.id ?? -1, open);
  if (!open || !item) return null;
  const scale = ZOOMS[zoom];
  const kindLabel = item.kind === 'MANUAL' ? `Chụp theo yêu cầu${item.requestedBy ? ` (${item.requestedBy})` : ''}` : item.type ? VIOLATION_LABEL[item.type] ?? item.type : 'Vi phạm';
  return createPortal(
    <div className="fixed inset-0 z-[60] flex flex-col bg-black/95 text-white backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Xem ảnh bằng chứng">
      <header className="flex items-center gap-3 border-b border-white/10 px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{title ?? 'Ảnh bằng chứng'}</div>
          <div className="num text-xs text-white/70">
            Ảnh {index + 1}/{items.length} · {kindLabel}
          </div>
        </div>
        <IconButton onClick={() => setZoom((z) => Math.max(0, z - 1))} disabled={zoom === 0} aria-label="Thu nhỏ" title="Thu nhỏ (-)" className="!text-white hover:!bg-white/10">
          <ZoomOut className="h-4 w-4" />
        </IconButton>
        <span className="num w-12 text-center text-xs text-white/80">{Math.round(scale * 100)}%</span>
        <IconButton onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))} disabled={zoom === ZOOMS.length - 1} aria-label="Phóng to" title="Phóng to (+)" className="!text-white hover:!bg-white/10">
          <ZoomIn className="h-4 w-4" />
        </IconButton>
        <IconButton onClick={onClose} aria-label="Đóng trình xem ảnh" title="Đóng (Esc)" className="!text-white hover:!bg-white/10">
          <X className="h-5 w-5" />
        </IconButton>
      </header>
      <div className="relative flex min-h-0 flex-1">
        <button
          type="button"
          onClick={() => onIndex(index - 1)}
          disabled={index === 0}
          aria-label="Ảnh trước"
          title="Ảnh trước (←)"
          className="absolute left-3 top-1/2 z-10 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/50 transition hover:bg-black/70 disabled:opacity-30"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className={cx('min-h-0 flex-1 overflow-auto p-4', zoom === 0 && 'grid place-items-center')}>
          {url ? (
            <img
              src={url}
              alt="Ảnh bằng chứng"
              draggable={false}
              onClick={() => setZoom((z) => (z === 0 ? 1 : 0))}
              className={cx('select-none', zoom === 0 ? 'max-h-full max-w-full cursor-zoom-in object-contain' : 'max-w-none cursor-zoom-out')}
              style={zoom === 0 ? undefined : { width: `${scale * 100}%` }}
            />
          ) : error ? (
            <div className="flex flex-col items-center gap-2 text-sm text-white/80">
              <ImageOff className="h-8 w-8" />
              {error}
              <button className="text-xs underline" onClick={retry}>
                Thử lại
              </button>
            </div>
          ) : (
            <Spinner className="h-6 w-6 text-white/70" />
          )}
        </div>
        <button
          type="button"
          onClick={() => onIndex(index + 1)}
          disabled={index >= items.length - 1}
          aria-label="Ảnh sau"
          title="Ảnh sau (→)"
          className="absolute right-[296px] top-1/2 z-10 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/50 transition hover:bg-black/70 disabled:opacity-30"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
        <aside className="w-[280px] shrink-0 space-y-3 overflow-y-auto border-l border-white/10 px-4 py-4 text-sm">
          <Meta label="Thời điểm">
            {item.capturedAt ? `${fmtDateTime(item.capturedAt)}:${item.capturedAt.slice(17, 19) || '00'}` : '—'}
            {item.offsetSeconds != null && <span className="text-white/60"> · {fmtOffset(item.offsetSeconds)}</span>}
          </Meta>
          <Meta label="Loại">{kindLabel}</Meta>
          <Meta label="Tiến trình đang mở">
            <span className="font-mono text-xs">{item.foregroundProcess || '—'}</span>
          </Meta>
          <Meta label="Tiêu đề cửa sổ">{item.foregroundTitle || '—'}</Meta>
          <Meta label="Số màn hình">
            <span className={cx('num', (item.screens ?? 1) > 1 && 'font-semibold text-orange-400')}>{item.screens ?? '—'}</span>
          </Meta>
          <Meta label="Dung lượng">
            <span className="num">{item.sizeBytes ? `${Math.round(item.sizeBytes / 1024)} KB` : '—'}</span>
          </Meta>
          <p className="flex gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-xs text-white/75">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Vùng bài thi bị che đen để bảo vệ đề.
          </p>
        </aside>
      </div>
    </div>,
    document.body,
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-2xs uppercase tracking-wide text-white/50">{label}</div>
      <div className="mt-0.5 break-words text-white/90">{children}</div>
    </div>
  );
}
