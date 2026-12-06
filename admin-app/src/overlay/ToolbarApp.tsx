// v1.11 (docs/06 Mục 9.3): THANH CÔNG CỤ bút vẽ (route #/overlay-toolbar) – cửa sổ nhỏ kéo được, main bật
// setContentProtection(true) nên không xuất hiện trong hình gửi sinh viên. Gửi lệnh cho lớp vẽ qua main (IPC).
import { GripVertical, Highlighter, MousePointer2, MoveUpRight, PenLine, Square, Trash2, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DEFAULT_STYLE, PEN_COLORS, parseOverlayCmd, type AnnotTool, type OverlayCmd, type OverlayMode, type PenSize, type ToolStyle } from '../lib/strokes';

const send = (cmd: OverlayCmd) => window.labmaster?.overlaySend?.(cmd);
const DRAG = { WebkitAppRegion: 'drag' } as CSSProperties;
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as CSSProperties;

function Tool({ active, title, onClick, disabled, children }: { active?: boolean; title: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      style={NO_DRAG}
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={[
        'grid h-9 min-w-9 place-items-center rounded-lg px-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-35 [&>svg]:h-[18px] [&>svg]:w-[18px]',
        active ? 'bg-accent text-accent-ink' : 'text-ink/85 hover:bg-surface3',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-1 h-6 w-px shrink-0 bg-line-strong" />;

const TOOLS: { tool: AnnotTool; title: string; icon: ReactNode }[] = [
  { tool: 'pen', title: 'Bút', icon: <PenLine /> },
  { tool: 'highlighter', title: 'Bút dạ quang (nửa trong suốt)', icon: <Highlighter /> },
  { tool: 'arrow', title: 'Mũi tên', icon: <MoveUpRight /> },
  { tool: 'rect', title: 'Khung chữ nhật', icon: <Square /> },
];

export default function ToolbarApp() {
  const [style, setStyle] = useState<ToolStyle>(DEFAULT_STYLE);
  const [mode, setMode] = useState<OverlayMode>('draw');
  const [count, setCount] = useState(0);
  const styleRef = useRef(style);
  styleRef.current = style;
  const synced = useRef(false);

  useEffect(() => {
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return window.labmaster?.onOverlayEvent?.((raw) => {
      const cmd = parseOverlayCmd(raw);
      if (!cmd) return;
      if (cmd.type === 'mode') setMode(cmd.mode);
      else if (cmd.type === 'status') {
        setCount(cmd.count);
        // Lớp vẽ vừa sẵn sàng (báo trạng thái lần đầu) → gửi kiểu bút đang chọn (có thể đã đổi trước khi lớp vẽ tải xong)
        if (!synced.current) {
          synced.current = true;
          send({ type: 'style', style: styleRef.current });
        }
      }
    });
  }, []);

  const pick = (patch: Partial<ToolStyle>) => {
    const next = { ...style, ...patch };
    setStyle(next);
    send({ type: 'style', style: next });
    if (mode !== 'draw') send({ type: 'mode', mode: 'draw' });
  };
  const sizeDot = (s: PenSize) => (s === 'thin' ? 6 : 12);

  return (
    <div style={DRAG} className="flex h-screen w-screen select-none items-center gap-0.5 overflow-hidden border border-line-strong bg-surface px-1.5 text-ink">
      <span className="grid h-9 w-5 shrink-0 cursor-move place-items-center text-muted" title="Kéo để di chuyển thanh công cụ">
        <GripVertical className="h-4 w-4" />
      </span>
      {TOOLS.map((t) => (
        <Tool key={t.tool} title={t.title} active={mode === 'draw' && style.tool === t.tool} onClick={() => pick({ tool: t.tool })}>
          {t.icon}
        </Tool>
      ))}
      <Sep />
      {PEN_COLORS.map((c) => (
        <Tool key={c.key} title={`Màu ${c.label.toLowerCase()}`} active={style.color === c.key} onClick={() => pick({ color: c.key })}>
          <span className="block h-4 w-4 rounded-full ring-2 ring-white/70" style={{ background: c.value }} />
        </Tool>
      ))}
      <Sep />
      {(['thin', 'thick'] as PenSize[]).map((s) => (
        <Tool key={s} title={s === 'thin' ? 'Nét mảnh' : 'Nét đậm'} active={style.size === s} onClick={() => pick({ size: s })}>
          <span className="block rounded-full bg-current" style={{ width: sizeDot(s), height: sizeDot(s) }} />
        </Tool>
      ))}
      <Sep />
      <Tool title="Hoàn tác (Ctrl+Z)" disabled={!count} onClick={() => send({ type: 'undo' })}>
        <Undo2 />
      </Tool>
      <Tool title="Xóa hết (Delete)" disabled={!count} onClick={() => send({ type: 'clear' })}>
        <Trash2 />
      </Tool>
      <Tool
        title={mode === 'mouse' ? 'Đang ở chế độ Chuột – bấm để vẽ tiếp' : 'Chuột: tạm cho chuột xuyên qua để thao tác bài giảng, giữ nét (Esc)'}
        active={mode === 'mouse'}
        onClick={() => send({ type: 'mode', mode: mode === 'mouse' ? 'draw' : 'mouse' })}
      >
        <MousePointer2 />
        <span className="sr-only">Chuột</span>
      </Tool>
      <span className="flex-1" />
      <Tool title="Đóng bút vẽ (xóa mọi nét)" onClick={() => send({ type: 'close' })}>
        <X />
      </Tool>
    </div>
  );
}
