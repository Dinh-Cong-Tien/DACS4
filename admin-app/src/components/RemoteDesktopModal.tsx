import { Camera, ClipboardCopy, ClipboardPaste, Eye, Gauge, Loader2, Maximize2, Minimize2, Monitor, MonitorPlay, MousePointer2, Presentation, Type, WifiOff, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { realtime, useRemoteExtras } from '../api/realtime';
import type { Computer, InputEvent, RemoteFrame, RemoteInfoEvent, RemoteMonitor, RemoteQualityEvent, RemoteQualityMode } from '../api/types';
import {
  MODE_HINT,
  MODE_LABEL,
  QUALITY_MODES,
  latencyTone,
  latencyTooltip,
  loadQualityMode,
  parseQualityEvent,
  qualityHint,
  qualitySummary,
  saveQualityMode,
} from '../lib/remoteQuality';
import { REMOTE_TEXT_MAX, chunkRemoteText, clampClipboardText, fmtRes, monitorLabel } from '../lib/remoteText';
import { enqueueRemote, holdRemote } from '../lib/remoteSession';
import { wheelNotches } from '../lib/wheel';
import { onAccessChanged, onRoomForbidden } from '../lib/roomAccess';
import { onStatusChange } from '../store/computerStore';
import { isAdmin, useAuth } from '../store/authStore';
import { useBroadcast } from '../store/broadcastStore';
import { ShowcaseDialog, canShowcase } from './BroadcastControl';
import { StatusPill } from './StatusPill';
import { cx, toast } from './ui';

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
  // Trình chiếu = thao tác giảng dạy → ADMIN chỉ điều khiển / hỗ trợ kỹ thuật, không có nút trình chiếu.
  const admin = useAuth((s) => isAdmin(s.user));
  /** Đã từng nhận được ít nhất 1 khung hình (phân biệt "chưa có hình" với "mất hình"). */
  const [gotFrame, setGotFrame] = useState(false);
  // v1.12: danh sách màn hình của máy (REMOTE_INFO) + clipboard
  const [monitors, setMonitors] = useState<RemoteMonitor[]>([]);
  const [currentMonitor, setCurrentMonitor] = useState(0);
  /** Đang chờ CLIPBOARD từ máy trạm (bấm "Lấy clipboard máy này"); hết 6 s không có → báo lỗi. */
  const clipWait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [clipBusy, setClipBusy] = useState(false);
  /** Server cũ không có /info, /monitor, /clipboard* (ERROR đã phân loại trong realtime) → ẩn / tắt các nút này. */
  const extrasOk = useRemoteExtras((s) => s.supported);
  const bPhase = useBroadcast((s) => s.phase);
  const showcasing = useBroadcast((s) => s.phase === 'live' && s.sourceComputerId === computer.id);

  // v1.18: chất lượng thích ứng mạng – sự kiện QUALITY ≈ 2 s / lần (chỉ Server mới gửi → mới hiện ô chọn / độ trễ).
  const [quality, setQuality] = useState<RemoteQualityEvent | null>(null);
  const [prefMode, setPrefMode] = useState<RemoteQualityMode>(loadQualityMode);
  const prefModeRef = useRef(prefMode);
  prefModeRef.current = prefMode;
  /** Đã gửi lựa chọn đã nhớ cho phiên hiện tại chưa (đặt lại mỗi lần bắt đầu / kết nối lại). */
  const prefSent = useRef(false);
  /** Lúc nhận QUALITY đầu tiên mà Agent chưa báo mức (Agent cũ ≥ 4 s → nhắc). */
  const agentSilentSince = useRef<number | null>(null);
  const [nowTick, setNowTick] = useState(0);
  const lastFrameAt = useRef(0);
  const framesInSecond = useRef(0);
  const latest = useRef<string | null>(null);
  const decoding = useRef(false);
  const pressedKeys = useRef(new Set<string>());
  const pressedButtons = useRef(new Set<number>());
  const lastMove = useRef(0);
  const lastPos = useRef({ x: 0.5, y: 0.5 });
  const moveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (moveTimer.current) clearTimeout(moveTimer.current);
    },
    [],
  );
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
        prefSent.current = false; // phiên mới (hoặc kết nối lại): gửi lại lựa chọn chất lượng đã nhớ khi có QUALITY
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
      // v1.8.7: báo Server "đã nhận" → Server chỉ cho tối đa 2 khung trên đường, khung cũ không xếp hàng (bớt trễ)
      realtime.ackFrame(id, f.seq);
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
      setNowTick((n) => n + 1);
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

  // v1.12 (docs/03 Mục 17.4): danh sách màn hình + kết quả đọc clipboard của máy trạm.
  // Đăng ký cùng lúc với luồng hình (để không lỡ REMOTE_INFO đầu tiên); Server cũ từ chối → realtime bỏ subscription,
  // extrasOk = false → không đăng ký lại.
  useEffect(() => {
    if (!extrasOk) {
      setMonitors([]);
      return;
    }
    const unsub = realtime.subscribe(`/topic/remote/${id}/info`, (e: RemoteInfoEvent) => {
      if (e?.type === 'MONITORS') {
        setMonitors(Array.isArray(e.monitors) ? e.monitors : []);
        setCurrentMonitor(typeof e.current === 'number' ? e.current : 0);
      } else if (e?.type === 'QUALITY') {
        const q = parseQualityEvent(e);
        if (!q) return;
        if (q.agentLevel == null) agentSilentSince.current ??= Date.now();
        else agentSilentSince.current = null;
        setQuality(q);
        // Lựa chọn đã nhớ khác chế độ Server đang dùng → gửi 1 lần cho phiên này (Server nhớ theo máy, nên thường đã khớp).
        if (!prefSent.current) {
          prefSent.current = true;
          if (q.mode !== prefModeRef.current) realtime.remoteQuality(id, prefModeRef.current);
        }
      } else if (e?.type === 'CLIPBOARD') {
        // chỉ ghi vào clipboard máy giảng viên khi chính mình vừa yêu cầu
        if (!clipWait.current) return;
        clearTimeout(clipWait.current);
        clipWait.current = null;
        setClipBusy(false);
        const text = typeof e.text === 'string' ? e.text : '';
        if (!text) {
          toast('info', 'Clipboard máy trạm trống', 'Máy trạm không có văn bản trong clipboard (hoặc đang ở chế độ thi).');
          return;
        }
        void writeLocalClipboard(text).then((ok) => {
          if (ok)
            toast('success', `Đã chép ${text.length.toLocaleString('vi-VN')} ký tự`, `Clipboard máy trạm đã được chép vào máy của bạn${e.truncated ? ' (đã cắt bớt vì quá dài)' : ''}.`);
          else toast('error', 'Không ghi được clipboard', 'Không ghi được vào clipboard máy của bạn.');
        });
      }
    });
    return () => {
      unsub();
      setQuality(null);
      agentSilentSince.current = null;
      if (clipWait.current) clearTimeout(clipWait.current);
      clipWait.current = null;
      setClipBusy(false);
    };
  }, [id, extrasOk]);

  const pickQuality = (m: RemoteQualityMode) => {
    setPrefMode(m);
    saveQualityMode(m);
    prefSent.current = true;
    if (!realtime.remoteQuality(id, m)) toast('error', 'Chưa đổi được chất lượng', 'Chưa kết nối máy chủ – thử lại khi kết nối realtime được khôi phục.');
  };
  void nowTick; // làm mới gợi ý "Máy trạm bản cũ" theo nhịp 1 s
  const qHint = quality ? qualityHint(quality, agentSilentSince.current == null ? 0 : Date.now() - agentSilentSince.current, res) : null;
  // "Máy trạm bản cũ" chỉ khi Agent im lặng ≥ 4 s (qualityHint quyết định) – không phải mọi lúc agentLevel null (vài giây đầu phiên).
  const qOldAgent = qHint != null && qHint.startsWith('Máy trạm bản cũ');

  const clipDisabledReason = !extrasOk
    ? 'Máy chủ chưa hỗ trợ – cập nhật Server'
    : status === 'IN_EXAM'
      ? 'Máy đang trong bài thi – không dùng clipboard'
      : status === 'OFFLINE'
        ? 'Máy đang ngoại tuyến'
        : null;

  const pasteMine = async () => {
    let raw = '';
    try {
      raw = await readLocalClipboard();
    } catch {
      toast('error', 'Không đọc được clipboard', 'Không đọc được clipboard máy của bạn.');
      return;
    }
    if (!raw) {
      toast('info', 'Clipboard của bạn trống', 'Hãy sao chép (Ctrl+C) một đoạn văn bản trước.');
      return;
    }
    const { text, truncated } = clampClipboardText(raw);
    if (!realtime.remoteClipboardSet(id, text)) {
      toast('error', 'Chưa kết nối máy chủ', 'Thử lại khi kết nối realtime được khôi phục.');
      return;
    }
    toast(
      'info',
      `Đã gửi ${text.length.toLocaleString('vi-VN')} ký tự sang máy trạm`,
      `Bấm Ctrl+V trong khung hình để dán${controlRef.current ? '' : ' (chuyển sang chế độ Điều khiển trước)'}.${truncated ? ' Văn bản quá dài nên đã được cắt bớt.' : ''}`,
    );
    canvasRef.current?.focus();
  };

  const fetchTheirs = () => {
    if (!realtime.remoteClipboardGet(id)) {
      toast('error', 'Chưa kết nối máy chủ', 'Thử lại khi kết nối realtime được khôi phục.');
      return;
    }
    if (clipWait.current) clearTimeout(clipWait.current);
    setClipBusy(true);
    clipWait.current = setTimeout(() => {
      clipWait.current = null;
      setClipBusy(false);
      toast('error', 'Máy trạm không phản hồi', 'Không nhận được clipboard của máy trạm. Thử lại sau giây lát.');
    }, 6000);
  };

  const pickMonitor = (index: number) => {
    if (index === currentMonitor) return;
    if (!realtime.remoteMonitor(id, index)) {
      toast('error', 'Chưa kết nối máy chủ', 'Thử lại khi kết nối realtime được khôi phục.');
      return;
    }
    releaseAll();
    setCurrentMonitor(index); // REMOTE_INFO sẽ xác nhận (index không tồn tại → Agent giữ màn hình cũ)
  };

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
    let acc = 0; // v1.19: cộng dồn pixel → nấc (touchpad không còn cuộn quá xa)
    const onWheel = (e: WheelEvent) => {
      if (!controlRef.current || e.deltaY === 0) return;
      e.preventDefault();
      const r = wheelNotches(acc, e.deltaY, e.deltaMode, c.clientHeight);
      acc = r.rest;
      if (r.notches === 0) return;
      const x = Math.min(1, Math.max(0, e.offsetX / c.clientWidth));
      const y = Math.min(1, Math.max(0, e.offsetY / c.clientHeight));
      send({ type: 'mouse', action: 'wheel', delta: r.notches * 120, x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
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
      const p = pos(e);
      const wait = 33 - (now - lastMove.current);
      if (wait > 0) {
        // ≤ 30 lần/s; v1.19: nhớ vị trí cuối và gửi khi hết 33 ms → con trỏ máy trạm dừng ĐÚNG chỗ chuột dừng
        if (!moveTimer.current) {
          moveTimer.current = setTimeout(() => {
            moveTimer.current = null;
            lastMove.current = performance.now();
            if (controlRef.current) send({ type: 'mouse', action: 'move', ...lastPos.current });
          }, wait);
        }
        return;
      }
      lastMove.current = now;
      send({ type: 'mouse', action: 'move', ...p });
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
      {/* v1.22: thanh công cụ tự xuống dòng khi cửa sổ hẹp – trước đây 1 hàng cố định đẩy nút Đóng ra ngoài màn hình */}
      <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/10 bg-[#0f1523] px-4 py-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#608bff]/15 text-[#7da2ff]"><MonitorPlay className="h-4 w-4" /></span>
        <span className="shrink-0 whitespace-nowrap text-sm font-medium">{computer.computerName}</span>
        <span className="hidden shrink-0 whitespace-nowrap font-mono text-xs text-white/50 2xl:inline">{computer.ipAddress}</span>
        <StatusPill status={status} />
        <span className="h-4 w-px bg-white/15" />
        <span className={cx('num shrink-0 whitespace-nowrap rounded-md bg-white/5 px-2 py-0.5 text-xs', fps >= 10 ? 'text-[#34d399]' : fps > 0 ? 'text-[#fbbf24]' : 'text-white/40')}>{fps} fps</span>
        {quality?.rttMs != null && (
          <span
            className={cx(
              'num shrink-0 whitespace-nowrap rounded-md bg-white/5 px-2 py-0.5 text-xs',
              { ok: 'text-[#34d399]', warn: 'text-[#fbbf24]', crit: 'text-[#fb7185]' }[latencyTone(quality.rttMs)],
            )}
            title={latencyTooltip(quality)}
            aria-label={`Độ trễ khoảng ${Math.round(quality.rttMs)} mili giây`}
          >
            ~{Math.round(quality.rttMs)} ms
          </span>
        )}
        <span className="num hidden shrink-0 whitespace-nowrap text-xs text-white/40 xl:inline" title="Băng thông hình ảnh nhận được">
          {kbps} KB/s
        </span>
        <span className="num shrink-0 whitespace-nowrap text-xs text-white/40" title="Độ phân giải khung hình (giữ đúng tỉ lệ màn hình máy trạm)">
          {fmtRes(res.w, res.h)}
        </span>
        {qHint && (
          <span
            className={cx('min-w-0 max-w-[16rem] truncate rounded-md px-2 py-0.5 text-2xs', qOldAgent ? 'bg-white/5 text-white/50' : 'bg-[#fbbf24]/10 text-[#fcd34d]')}
            title={qHint}
            role="status"
          >
            {qOldAgent ? 'Máy trạm bản cũ' : `Tự giảm còn ${/\d+×\d+/.exec(qHint)?.[0] ?? ''}`}
          </span>
        )}

        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          <div className="mr-2 flex shrink-0 gap-0.5 rounded-xl border border-white/10 bg-white/5 p-1 text-xs font-semibold">
            <button
              onClick={() => setControl(true)}
              aria-pressed={control}
              title="Gửi chuột và bàn phím của bạn tới máy trạm"
              className={cx('flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 transition', control ? 'bg-[#608bff] text-white' : 'text-white/60 hover:text-white')}
            >
              <MousePointer2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Điều khiển</span>
            </button>
            <button
              onClick={() => setControl(false)}
              aria-pressed={!control}
              title="Chỉ xem màn hình, không gửi thao tác"
              className={cx('flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 transition', !control ? 'bg-[#608bff] text-white' : 'text-white/60 hover:text-white')}
            >
              <Eye className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Chỉ xem</span>
            </button>
          </div>
          {admin ? null : showcasing ? (
            <span className="mr-1 flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#fb7185]/15 px-2.5 text-xs font-semibold text-[#fda4af]">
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
              className="mr-1 flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 px-2.5 text-xs font-medium text-white/85 transition hover:border-[#608bff]/60 hover:bg-[#608bff]/15 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <Presentation className="h-3.5 w-3.5" /> <span className="hidden xl:inline">Trình chiếu màn hình máy này</span><span className="xl:hidden">Trình chiếu</span>
            </button>
          )}
          {quality && (
            <label
              className="mr-1 flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 px-2 text-xs text-white/85"
              title={`Chất lượng truyền hình ảnh: ${qualitySummary(quality, res)}. ${MODE_HINT[quality.mode]}. (Khác nút "1:1 nét nhất" – chỉ đổi cách hiển thị.)`}
            >
              <Gauge className="h-3.5 w-3.5 shrink-0 text-white/60" />
              <span className="sr-only">Chất lượng</span>
              <select
                aria-label="Chất lượng truyền hình ảnh"
                value={quality.mode}
                onChange={(e) => pickQuality(e.target.value as RemoteQualityMode)}
                className="h-7 max-w-[11rem] cursor-pointer bg-transparent text-xs text-white outline-none [&>option]:bg-[#0f1523]"
              >
                {QUALITY_MODES.map((m) => (
                  <option key={m} value={m} title={MODE_HINT[m]}>
                    {MODE_LABEL[m]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {extrasOk && monitors.length >= 2 && (
            <label className="mr-1 flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 px-2 text-xs text-white/85" title="Chọn màn hình của máy trạm để xem / điều khiển">
              <Monitor className="h-3.5 w-3.5 shrink-0 text-white/60" />
              <span className="sr-only">Màn hình</span>
              <select
                value={currentMonitor}
                onChange={(e) => pickMonitor(Number(e.target.value))}
                className="h-7 max-w-[8rem] cursor-pointer bg-transparent text-xs text-white outline-none lg:max-w-[13rem] [&>option]:bg-[#0f1523]"
              >
                {monitors.map((m) => (
                  <option key={m.index} value={m.index}>
                    {monitorLabel(m)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            onClick={() => void pasteMine()}
            aria-label="Dán clipboard của tôi"
            disabled={!!clipDisabledReason}
            className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-white/75 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            title={clipDisabledReason ?? 'Đưa văn bản trong clipboard của bạn sang máy trạm, sau đó bấm Ctrl+V trong khung hình để dán'}
          >
            <ClipboardPaste className="h-3.5 w-3.5" /> <span className="hidden 2xl:inline">Dán clipboard của tôi</span>
          </button>
          <button
            onClick={fetchTheirs}
            aria-label="Lấy clipboard máy này"
            disabled={!!clipDisabledReason || clipBusy}
            className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-white/75 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            title={clipDisabledReason ?? 'Chép văn bản trong clipboard của máy trạm vào clipboard máy bạn'}
          >
            {clipBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardCopy className="h-3.5 w-3.5" />} <span className="hidden 2xl:inline">Lấy clipboard máy này</span>
          </button>
          <button
            onClick={toggleActual}
            aria-pressed={actual}
            className={cx(
              'flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition',
              actual ? 'bg-[#608bff]/20 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white',
            )}
            title={
              actual
                ? 'Đang xem 1:1 – đúng độ phân giải thật của máy trạm, nét nhất (cuộn để xem phần còn lại). Bấm để thu vừa khung.'
                : 'Xem 1:1 – mỗi điểm ảnh máy trạm hiện đúng 1 điểm ảnh, chữ nhỏ rõ nhất (có thanh cuộn nếu không vừa)'
            }
          >
            {actual ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className="hidden lg:inline">{actual ? 'Vừa khung' : '1:1 nét nhất'}</span>
          </button>
          <button
            onClick={() => setTextOpen((v) => !v)}
            aria-label="Gửi văn bản"
            disabled={!control || status === 'OFFLINE'}
            aria-pressed={textOpen}
            className={cx(
              'flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
              textOpen ? 'bg-[#608bff]/20 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white',
            )}
            title={control ? 'Gõ một đoạn văn bản (tiếng Việt, mã nguồn, đường dẫn…) vào cửa sổ đang mở trên máy trạm' : 'Chuyển sang chế độ Điều khiển để gửi văn bản'}
          >
            <Type className="h-3.5 w-3.5" /> <span className="hidden 2xl:inline">Gửi văn bản</span>
          </button>
          <button
            onClick={snapshot}
            aria-label="Chụp màn hình"
            disabled={!gotFrame}
            className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-white/75 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            title={gotFrame ? 'Lưu ảnh màn hình hiện tại thành tệp PNG' : 'Chưa nhận được hình để chụp'}
          >
            <Camera className="h-3.5 w-3.5" /> <span className="hidden 2xl:inline">Chụp màn hình</span>
          </button>
          <button onClick={onClose} aria-label="Đóng" title="Đóng và kết thúc phiên xem màn hình (Esc)" className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 px-2.5 text-xs font-medium text-white/85 transition hover:border-[#fb7185]/50 hover:bg-[#fb7185]/15 hover:text-white">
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

      <div className="flex min-h-8 shrink-0 items-center gap-4 border-t border-white/10 bg-[#0f1523] px-4 py-1 text-2xs text-white/50">
        {control ? (
          <>
            <span className="min-w-0 truncate">
              {focused ? 'Bàn phím và chuột đang được gửi tới máy trạm – nhấp ra ngoài màn hình rồi nhấn Esc để đóng.' : 'Nhấp vào màn hình để bắt đầu điều khiển · Esc để đóng.'}
            </span>
            <span className="ml-auto hidden shrink-0 lg:inline">Ctrl+Alt+Del và phím Windows không gửi được từ xa.</span>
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

/** v1.12: clipboard máy giảng viên qua IPC (Electron); chạy trên trình duyệt (dev) → Clipboard API. */
async function readLocalClipboard(): Promise<string> {
  const bridge = window.labmaster;
  if (bridge?.clipboardReadText) return (await bridge.clipboardReadText()).text;
  return navigator.clipboard.readText();
}

async function writeLocalClipboard(text: string): Promise<boolean> {
  try {
    const bridge = window.labmaster;
    if (bridge?.clipboardWriteText) return await bridge.clipboardWriteText(text);
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
