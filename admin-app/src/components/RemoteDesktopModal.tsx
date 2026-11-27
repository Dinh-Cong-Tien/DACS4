import { Camera, Eye, Loader2, Maximize2, Minimize2, MonitorPlay, MousePointer2, Presentation, Type, WifiOff, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { realtime } from '../api/realtime';
import type { Computer, InputEvent, RemoteFrame } from '../api/types';
import { REMOTE_TEXT_MAX, chunkRemoteText, fmtRes } from '../lib/remoteText';
import { enqueueRemote, holdRemote } from '../lib/remoteSession';
import { onAccessChanged, onRoomForbidden } from '../lib/roomAccess';
import { onStatusChange } from '../store/computerStore';
import { useBroadcast } from '../store/broadcastStore';
import { ShowcaseDialog, canShowcase } from './BroadcastControl';
import { StatusPill } from './StatusPill';
import { cx } from './ui';

const ACTUAL_SIZE_KEY = 'labmaster.remote.actualSize';

type Overlay = null | 'starting' | 'offline' | 'stalled' | 'error';

/** Điều khiển từ xa 1-1 (docs/06 Mục 2, Task 3.2/3.3). */
export function RemoteDesktopModal({ computer, onClose }: { computer: Computer; onClose: () => void }) {
  const id = computer.id;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [overlay, setOverlay] = useState<Overlay>('starting');
  const [errorText, setErrorText] = useState('');
  const [fps, setFps] = useState(0);
  // v1.7: độ phân giải thật của khung hình (Agent giữ tỉ lệ màn hình) + băng thông, gửi văn bản
  const [res, setRes] = useState({ w: 1280, h: 720 });
  const [kbps, setKbps] = useState(0);
  // v1.8.5: "1:1 nét nhất" – hiện khung đúng độ phân giải thật (1 điểm ảnh máy trạm = 1 điểm ảnh màn hình), có thanh cuộn;
  // tắt = vừa khung cửa sổ nhưng KHÔNG phóng to quá độ phân giải thật (phóng to làm chữ nhòe). Ghi nhớ lựa chọn.
  const [actual, setActual] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ACTUAL_SIZE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleActual = () =>
    setActual((v) => {
      try {
        localStorage.setItem(ACTUAL_SIZE_KEY, v ? '0' : '1');
      } catch {
        /* không lưu được → chỉ áp cho lần này */
      }
      return !v;
    });
  const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
  const nativeCssW = res.w / dpr; // bề rộng CSS để 1 điểm ảnh khung = 1 điểm ảnh màn hình
  const bytesInSecond = useRef(0);
  const [textOpen, setTextOpen] = useState(false);
  const [text, setText] = useState('');
  const [control, setControl] = useState(true);
  const [focused, setFocused] = useState(false);
  const [status, setStatus] = useState(computer.status);
  const [showcaseAsk, setShowcaseAsk] = useState(false);
  /** Đã từng nhận được ít nhất 1 khung hình (phân biệt "chưa có hình" với "mất hình"). */
  const [gotFrame, setGotFrame] = useState(false);
  const bPhase = useBroadcast((s) => s.phase);
  const showcasing = useBroadcast((s) => s.phase === 'live' && s.sourceComputerId === computer.id);

  const lastFrameAt = useRef(0);
  const framesInSecond = useRef(0);
  const latest = useRef<string | null>(null);
  const decoding = useRef(false);
  const pressedKeys = useRef(new Set<string>());
  const pressedButtons = useRef(new Set<number>());
  const lastMove = useRef(0);
  const lastPos = useRef({ x: 0.5, y: 0.5 });
  const controlRef = useRef(control);
  controlRef.current = control;

  const send = useCallback(
    (e: InputEvent) => realtime.publish(`/app/remote/${id}/input`, e),
    [id],
  );

  /** Nhả mọi phím/nút còn đang nhấn – tránh kẹt phím trên máy sinh viên. */
  const releaseAll = useCallback(() => {
    for (const code of pressedKeys.current) send({ type: 'key', action: 'up', code });
    for (const btn of pressedButtons.current) send({ type: 'mouse', action: 'up', btn, ...lastPos.current });
    pressedKeys.current.clear();
    pressedButtons.current.clear();
  }, [send]);

  // --- Vẽ frame: chỉ giữ frame mới nhất, đang decode thì bỏ frame đến ---
  const pump = useCallback(async () => {
    if (decoding.current || !latest.current) return;
    decoding.current = true;
    const b64 = latest.current;
    latest.current = null;
    try {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && (canvas.width !== bitmap.width || canvas.height !== bitmap.height)) {
        // màn hình 16:10 / 4:3 / đổi độ phân giải → canvas theo đúng tỉ lệ, không kéo méo
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        setRes({ w: bitmap.width, h: bitmap.height });
      }
      if (canvas && ctx) ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      framesInSecond.current++;
    } catch {
      /* frame hỏng → bỏ */
    } finally {
      decoding.current = false;
      if (latest.current) void pump();
    }
  }, []);

  // --- Phiên remote: subscribe → start; kết nối lại → start lại; máy online lại → start lại ---
  useEffect(() => {
    let disposed = false;
    // v1.6: Student Showcase có thể đang xem cùng máy → chỉ gọi remote/stop khi nơi cuối cùng thôi xem.
    const release = holdRemote(id);
    // start bị 409 COMPUTER_OFFLINE → gọi lại ngay khi nhận bất kỳ status khác OFFLINE của máy này
    // (không chỉ khi trạng thái trước đó là OFFLINE: Server khởi động lại thì store có thể vẫn ghi ONLINE cũ).
    let needsStart = false;
    const start = async () => {
      if (disposed) return;
      try {
        await enqueueRemote(id, () => api.remoteStart(id));
        needsStart = false;
        if (!disposed) setOverlay((o) => (o === 'offline' || o === 'error' ? 'starting' : o));
      } catch (e) {
        if (disposed) return;
        const a = apiError(e);
        needsStart = a.error === 'COMPUTER_OFFLINE';
        if (a.error === 'COMPUTER_OFFLINE') setOverlay('offline');
        else {
          setErrorText(a.message);
          setOverlay('error');
        }
      }
    };
    const unsub = realtime.subscribe(`/topic/remote/${id}`, (f: RemoteFrame) => {
      lastFrameAt.current = performance.now();
      bytesInSecond.current += Math.floor((f.jpegBase64?.length ?? 0) * 0.75);
      latest.current = f.jpegBase64;
      setGotFrame(true);
      setOverlay((o) => (o ? null : o));
      void pump();
    });
    const offConn = realtime.onConnected(start);
    const offStatus = onStatusChange((e, prev) => {
      if (e.computerId !== id) return;
      setStatus(e.status);
      if (e.status === 'OFFLINE') setOverlay('offline');
      else if (needsStart || prev?.status === 'OFFLINE') void start();
    });

    const openedAt = performance.now();
    const tick = setInterval(() => {
      setFps(framesInSecond.current);
      framesInSecond.current = 0;
      setKbps(Math.round(bytesInSecond.current / 1024));
      bytesInSecond.current = 0;
      // Chưa từng có frame sau 5 giây cũng báo, không để "Đang yêu cầu..." quay mãi.
      if (!lastFrameAt.current && performance.now() - openedAt > 5000) {
        setOverlay((o) => (o === 'starting' ? 'stalled' : o));
      }
      if (lastFrameAt.current && performance.now() - lastFrameAt.current > 3000) {
        setOverlay((o) => (o === null ? 'stalled' : o));
      }
    }, 1000);

    return () => {
      disposed = true;
      clearInterval(tick);
      releaseAll();
      unsub();
      offConn();
      offStatus();
      if (release()) void enqueueRemote(id, () => api.remoteStop(id)).catch(() => {});
    };
  }, [id, pump, releaseAll]);

  // v1.5: quyền với máy/phòng này bị thu hồi → đóng modal (cleanup gọi remote/stop im lặng).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const roomId = computer.roomId;
  useEffect(() => {
    const offForbidden = onRoomForbidden((ctx) => {
      if (ctx.computerId === id || (roomId != null && ctx.roomId === roomId)) onCloseRef.current();
    });
    const offAccess = onAccessChanged((allowed) => {
      if (allowed && roomId != null && !allowed.has(roomId)) onCloseRef.current();
    });
    return () => {
      offForbidden();
      offAccess();
    };
  }, [id, roomId]);

  useEffect(() => {
    canvasRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!control) releaseAll();
  }, [control, releaseAll]);

  // Esc đóng cửa sổ – trừ khi đang điều khiển và màn hình đang nhận bàn phím (khi đó Esc được gửi tới máy sinh viên).
  useEffect(() => {
    if (showcaseAsk) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (controlRef.current && document.activeElement === canvasRef.current) return;
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showcaseAsk]);

  // --- Input ---
  // Wheel: listener gốc { passive: false } để preventDefault được (onWheel của React là passive – docs/06 Mục 2).
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      if (!controlRef.current || e.deltaY === 0) return;
      e.preventDefault();
      const x = Math.min(1, Math.max(0, e.offsetX / c.clientWidth));
      const y = Math.min(1, Math.max(0, e.offsetY / c.clientHeight));
      send({ type: 'mouse', action: 'wheel', delta: -Math.sign(e.deltaY) * 120, x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [send]);

  const pos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget;
    const x = Math.min(1, Math.max(0, e.nativeEvent.offsetX / c.clientWidth));
    const y = Math.min(1, Math.max(0, e.nativeEvent.offsetY / c.clientHeight));
    const p = { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 };
    lastPos.current = p;
    return p;
  };

  const handlers = {
    onMouseMove: (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!controlRef.current) return;
      const now = performance.now();
      if (now - lastMove.current < 33) return; // ≤ 30 lần/s
      lastMove.current = now;
      send({ type: 'mouse', action: 'move', ...pos(e) });
    },
    onMouseDown: (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.currentTarget.focus();
      if (!controlRef.current) return;
      e.preventDefault();
      pressedButtons.current.add(e.button);
      send({ type: 'mouse', action: 'down', btn: e.button, ...pos(e) });
    },
    onMouseUp: (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!controlRef.current) return;
      pressedButtons.current.delete(e.button);
      send({ type: 'mouse', action: 'up', btn: e.button, ...pos(e) });
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLCanvasElement>) => {
      if (!controlRef.current) return;
      e.preventDefault();
      if (e.repeat && pressedKeys.current.has(e.code)) {
        send({ type: 'key', action: 'down', code: e.code });
        return;
      }
      pressedKeys.current.add(e.code);
      send({ type: 'key', action: 'down', code: e.code });
    },
    onKeyUp: (e: React.KeyboardEvent<HTMLCanvasElement>) => {
      if (!controlRef.current) return;
      e.preventDefault();
      pressedKeys.current.delete(e.code);
      send({ type: 'key', action: 'up', code: e.code });
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onBlur: () => {
      setFocused(false);
      releaseAll();
    },
    onFocus: () => setFocused(true),
    onMouseLeave: () => releaseAll(),
  };

  const snapshot = () => {
    const c = canvasRef.current;
    if (!c) return;
    const a = document.createElement('a');
    const t = new Date();
    a.download = `${computer.computerName}_${t.getHours()}${String(t.getMinutes()).padStart(2, '0')}${String(t.getSeconds()).padStart(2, '0')}.png`;
    a.href = c.toDataURL('image/png');
    a.click();
  };

  const overlayContent: Record<Exclude<Overlay, null>, React.ReactNode> = {
    starting: (
      <>
        <Loader2 className="h-6 w-6 animate-spin text-white/70" />
        <div className="mt-3 text-sm">Đang yêu cầu máy trạm gửi hình...</div>
      </>
    ),
    offline: (
      <>
        <WifiOff className="h-6 w-6 text-[#ffb3b8]" />
        <div className="mt-3 text-sm">Máy đang ngoại tuyến – chờ kết nối lại</div>
        <div className="mt-1 text-xs text-white/50">Hình sẽ tự hiện lại khi máy trạm kết nối, không cần đóng cửa sổ này.</div>
      </>
    ),
    stalled: gotFrame ? (
      <>
        <Loader2 className="h-6 w-6 animate-spin text-white/70" />
        <div className="mt-3 text-sm">Mất hình – đang kết nối lại...</div>
      </>
    ) : (
      <>
        <Loader2 className="h-6 w-6 animate-spin text-white/70" />
        <div className="mt-3 text-sm">Máy trạm chưa gửi hình – đang chờ...</div>
        <div className="mt-1 max-w-sm text-xs text-white/50">Kiểm tra máy trạm còn bật và LabAgent đang chạy. Hình sẽ tự hiện khi nhận được.</div>
      </>
    ),
    error: (
      <>
        <X className="h-6 w-6 text-[#ffb3b8]" />
        <div className="mt-3 text-sm">Không bắt đầu được phiên điều khiển</div>
        <div className="mt-1 text-xs text-white/50">{errorText}</div>
      </>
    ),
  };

  // Portal ra <body>: nếu render trong <main> (khối xếp lớp riêng do hiệu ứng chuyển trang) thì thanh tiêu đề
  // của ứng dụng (z-20) đè lên thanh công cụ, che mất nút Chụp màn hình / Đóng.
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-[#05080f] text-white" role="dialog" aria-modal="true" aria-label={`Điều khiển từ xa ${computer.computerName}`}>
      <ShowcaseDialog computer={showcaseAsk ? computer : null} onClose={() => setShowcaseAsk(false)} />
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-white/10 bg-[#0f1523] px-4">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#608bff]/15 text-[#7da2ff]"><MonitorPlay className="h-4 w-4" /></span>
        <span className="text-sm font-medium">{computer.computerName}</span>
        <span className="font-mono text-xs text-white/50">{computer.ipAddress}</span>
        <StatusPill status={status} />
        <span className="h-4 w-px bg-white/15" />
        <span className={cx('num rounded-md bg-white/5 px-2 py-0.5 text-xs', fps >= 10 ? 'text-[#34d399]' : fps > 0 ? 'text-[#fbbf24]' : 'text-white/40')}>{fps} fps</span>
        <span className="num text-xs text-white/40" title="Băng thông hình ảnh nhận được">
          {kbps} KB/s
        </span>
        <span className="num text-xs text-white/40" title="Độ phân giải khung hình (giữ đúng tỉ lệ màn hình máy trạm)">
          {fmtRes(res.w, res.h)}
        </span>

        <div className="ml-auto flex items-center gap-1">
          <div className="mr-2 flex gap-0.5 rounded-xl border border-white/10 bg-white/5 p-1 text-xs font-semibold">
            <button
              onClick={() => setControl(true)}
              aria-pressed={control}
              title="Gửi chuột và bàn phím của bạn tới máy trạm"
              className={cx('flex h-7 items-center gap-1.5 rounded-lg px-2.5 transition', control ? 'bg-[#608bff] text-white' : 'text-white/60 hover:text-white')}
            >
              <MousePointer2 className="h-3.5 w-3.5" /> Điều khiển
            </button>
            <button
              onClick={() => setControl(false)}
              aria-pressed={!control}
              title="Chỉ xem màn hình, không gửi thao tác"
              className={cx('flex h-7 items-center gap-1.5 rounded-lg px-2.5 transition', !control ? 'bg-[#608bff] text-white' : 'text-white/60 hover:text-white')}
            >
              <Eye className="h-3.5 w-3.5" /> Chỉ xem
            </button>
          </div>
          {showcasing ? (
            <span className="mr-1 flex h-8 items-center gap-1.5 rounded-lg bg-[#fb7185]/15 px-2.5 text-xs font-semibold text-[#fda4af]">
              <Presentation className="h-3.5 w-3.5" /> Đang trình chiếu
            </span>
          ) : (
            <button
              onClick={() => setShowcaseAsk(true)}
              disabled={!canShowcase({ status }) || (bPhase !== 'idle' && bPhase !== 'live')}
              title={
                bPhase === 'live'
                  ? 'Chuyển nguồn trình chiếu đang chạy sang máy này'
                  : bPhase !== 'idle'
                  ? 'Đang bắt đầu / dừng trình chiếu – thử lại sau giây lát'
                  : !canShowcase({ status })
                    ? 'Chỉ chiếu được máy đang trực tuyến (không thi, không khóa)'
                    : 'Phát màn hình máy này tới các máy khác trong phòng'
              }
              className="mr-1 flex h-8 items-center gap-1.5 rounded-lg border border-white/10 px-2.5 text-xs font-medium text-white/85 transition hover:border-[#608bff]/60 hover:bg-[#608bff]/15 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <Presentation className="h-3.5 w-3.5" /> Trình chiếu màn hình máy này
            </button>
          )}
          <button
            onClick={toggleActual}
            aria-pressed={actual}
            className={cx(
              'flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition',
              actual ? 'bg-[#608bff]/20 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white',
            )}
            title={
              actual
                ? 'Đang xem 1:1 – đúng độ phân giải thật của máy trạm, nét nhất (cuộn để xem phần còn lại). Bấm để thu vừa khung.'
                : 'Xem 1:1 – mỗi điểm ảnh máy trạm hiện đúng 1 điểm ảnh, chữ nhỏ rõ nhất (có thanh cuộn nếu không vừa)'
            }
          >
            {actual ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {actual ? 'Vừa khung' : '1:1 nét nhất'}
          </button>
          <button
            onClick={() => setTextOpen((v) => !v)}
            disabled={!control || status === 'OFFLINE'}
            aria-pressed={textOpen}
            className={cx(
              'flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
              textOpen ? 'bg-[#608bff]/20 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white',
            )}
            title={control ? 'Gõ một đoạn văn bản (tiếng Việt, mã nguồn, đường dẫn…) vào cửa sổ đang mở trên máy trạm' : 'Chuyển sang chế độ Điều khiển để gửi văn bản'}
          >
            <Type className="h-3.5 w-3.5" /> Gửi văn bản
          </button>
          <button
            onClick={snapshot}
            disabled={!gotFrame}
            className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-white/75 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            title={gotFrame ? 'Lưu ảnh màn hình hiện tại thành tệp PNG' : 'Chưa nhận được hình để chụp'}
          >
            <Camera className="h-3.5 w-3.5" /> Chụp màn hình
          </button>
          <button onClick={onClose} title="Đóng và kết thúc phiên xem màn hình (Esc)" className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 px-2.5 text-xs font-medium text-white/85 transition hover:border-[#fb7185]/50 hover:bg-[#fb7185]/15 hover:text-white">
            <X className="h-4 w-4" /> Đóng
          </button>
        </div>
      </div>

      {textOpen && (
        <form
          className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-[#0f1523] px-4 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            const parts = chunkRemoteText(text);
            if (!parts.length) return;
            for (const p of parts) send({ type: 'text', text: p });
            setText('');
            canvasRef.current?.focus();
          }}
        >
          <Type className="h-4 w-4 shrink-0 text-white/50" />
          <input
            autoFocus
            value={text}
            maxLength={REMOTE_TEXT_MAX}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setTextOpen(false);
              }
            }}
            placeholder="Nhập văn bản rồi bấm Enter – được gõ vào cửa sổ đang mở trên máy trạm (hỗ trợ tiếng Việt)"
            className="h-8 min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 text-sm text-white outline-none placeholder:text-white/35 focus:border-[#608bff]"
          />
          <span className="num text-2xs text-white/40">{text.length}</span>
          <button type="submit" disabled={!text.trim()} className="h-8 rounded-lg bg-[#608bff] px-3 text-xs font-semibold text-white disabled:opacity-40">
            Gửi
          </button>
        </form>
      )}

      <div className={cx('flex min-h-0 flex-1 p-4', actual ? 'overflow-auto' : 'items-center justify-center')}>
        <div
          className={cx('relative', actual ? 'm-auto shrink-0' : 'w-full')}
          style={
            actual
              ? { width: `${nativeCssW}px` }
              : // vừa khung, nhưng không bao giờ phóng to quá độ phân giải thật (màn hình lớn → chữ nhòe)
                { maxWidth: `min(100%, ${nativeCssW}px, calc((100vh - ${textOpen ? 158 : 110}px) * ${res.w} / ${res.h}))` }
          }
        >
          <canvas
            ref={canvasRef}
            width={1280}
            height={720}
            tabIndex={0}
            className={cx(
              'block h-auto w-full rounded-lg bg-black outline-none',
              'cursor-default',
              focused && control ? 'ring-2 ring-[#608bff]' : 'ring-1 ring-white/10',
            )}
            {...handlers}
          />
          {overlay && (
            <div className="absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-black/70 text-center backdrop-blur-sm">{overlayContent[overlay]}</div>
          )}
        </div>
      </div>

      <div className="flex h-8 shrink-0 items-center gap-4 border-t border-white/10 bg-[#0f1523] px-4 text-2xs text-white/50">
        {control ? (
          <>
            <span>
              {focused ? 'Bàn phím và chuột đang được gửi tới máy trạm – nhấp ra ngoài màn hình rồi nhấn Esc để đóng.' : 'Nhấp vào màn hình để bắt đầu điều khiển · Esc để đóng.'}
            </span>
            <span className="ml-auto">Ctrl+Alt+Del và phím Windows không gửi được từ xa.</span>
          </>
        ) : (
          <>
            <span>Chế độ chỉ xem – không gửi thao tác tới máy trạm.</span>
            <span className="ml-auto">Nhấn Esc để đóng.</span>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
