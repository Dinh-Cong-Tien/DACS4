// v1.11 (docs/06 Mục 9.3): LỚP VẼ – cửa sổ trong suốt phủ màn hình đang trình chiếu (route #/overlay).
// Nét vẽ nằm trên màn hình thật nên tự có trong hình gửi sinh viên. Logic nét: lib/strokes.ts (thuần, có test).
import { useEffect, useRef } from 'react';
import {
  DEFAULT_STYLE,
  EMPTY_ANNOT,
  beginStroke,
  canvasPixelSize,
  clearStrokes,
  endStroke,
  moveStroke,
  parseOverlayCmd,
  renderStrokes,
  undoStroke,
  type AnnotState,
  type OverlayCmd,
  type OverlayMode,
  type ToolStyle,
} from '../lib/strokes';

/**
 * Chế độ vẽ: nền gần như trong suốt (alpha 1/255 – mắt và hình chụp không thấy) để Windows chắc chắn giao sự kiện chuột
 * cho lớp vẽ ở cả vùng chưa có nét; chế độ Chuột: trong suốt hẳn + main setIgnoreMouseEvents(true).
 */
const CATCH_BG = 'rgba(0, 0, 0, 0.004)';

const send = (cmd: OverlayCmd) => window.labmaster?.overlaySend?.(cmd);

export default function OverlayApp() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const st = useRef<AnnotState>(EMPTY_ANNOT);
  const style = useRef<ToolStyle>(DEFAULT_STYLE);
  const mode = useRef<OverlayMode>('draw');
  const drawing = useRef<number | null>(null);
  const frame = useRef(0);

  useEffect(() => {
    // Nền trong suốt (index.css tô nền app chính cho body)
    for (const el of [document.documentElement, document.body]) {
      el.style.background = 'transparent';
      el.style.overflow = 'hidden';
    }
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;

    const paint = () => {
      frame.current = 0;
      renderStrokes(ctx, st.current, window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    };
    const schedule = () => {
      if (!frame.current) frame.current = requestAnimationFrame(paint);
    };
    let lastCount = -1;
    const commit = (next: AnnotState) => {
      st.current = next;
      schedule();
      if (next.strokes.length !== lastCount) {
        lastCount = next.strokes.length;
        send({ type: 'status', count: lastCount });
      }
    };
    /** Đổi kích thước cửa sổ / DPI (kéo sang màn hình khác, đổi Scale) → canvas thật theo DPI mới, vẽ lại từ tọa độ chuẩn hóa. */
    const resize = () => {
      const px = canvasPixelSize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
      canvas.width = px.w;
      canvas.height = px.h;
      paint();
    };
    let dprQuery: MediaQueryList | null = null;
    const watchDpr = () => {
      dprQuery?.removeEventListener('change', onDpr);
      dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      dprQuery.addEventListener('change', onDpr);
    };
    function onDpr() {
      resize();
      watchDpr();
    }
    resize();
    watchDpr();
    commit(EMPTY_ANNOT);

    const pt = (e: PointerEvent): [number, number] => [e.clientX / Math.max(1, window.innerWidth), e.clientY / Math.max(1, window.innerHeight)];
    const down = (e: PointerEvent) => {
      if (mode.current !== 'draw' || e.button !== 0) return;
      drawing.current = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      commit(beginStroke(st.current, style.current, pt(e)));
    };
    const move = (e: PointerEvent) => {
      if (drawing.current !== e.pointerId) return;
      // Bút cảm ứng / chuột nhanh: lấy cả các điểm gộp giữa 2 sự kiện
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      let next = st.current;
      for (const ev of evs.length ? evs : [e]) next = moveStroke(next, pt(ev));
      commit(next);
    };
    const up = (e: PointerEvent) => {
      if (drawing.current !== e.pointerId) return;
      drawing.current = null;
      commit(endStroke(st.current));
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);

    // Phím tắt khi lớp vẽ có focus: Ctrl+Z hoàn tác, Esc = chế độ Chuột, Delete = xóa hết
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        commit(undoStroke(st.current));
      } else if (e.key === 'Escape') {
        send({ type: 'mode', mode: 'mouse' });
      } else if (e.key === 'Delete') {
        commit(clearStrokes());
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', resize);

    const off = window.labmaster?.onOverlayEvent?.((raw) => {
      const cmd = parseOverlayCmd(raw);
      if (!cmd) return;
      if (cmd.type === 'style') style.current = cmd.style;
      else if (cmd.type === 'undo') commit(undoStroke(st.current));
      else if (cmd.type === 'clear') commit(clearStrokes());
      else if (cmd.type === 'mode') {
        mode.current = cmd.mode;
        canvas.style.cursor = cmd.mode === 'draw' ? 'crosshair' : 'default';
        canvas.style.background = cmd.mode === 'draw' ? CATCH_BG : 'transparent';
        if (cmd.mode === 'mouse' && drawing.current != null) {
          drawing.current = null;
          commit(endStroke(st.current));
        }
      }
    });

    return () => {
      off?.();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', resize);
      dprQuery?.removeEventListener('change', onDpr);
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, []);

  return <canvas ref={canvasRef} style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', cursor: 'crosshair', touchAction: 'none', background: CATCH_BG }} />;
}
