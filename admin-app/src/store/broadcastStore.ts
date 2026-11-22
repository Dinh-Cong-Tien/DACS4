// Chiếu màn hình qua UDP Multicast – pipeline theo docs/06 Mục 1.
// v1.6 (F1): nguồn hình tách thành FrameSource – màn hình giáo viên (getUserMedia) hoặc màn hình 1 máy sinh viên
// (JPEG luồng Remote, "Chiếu máy này cho cả lớp"); frame diff / ngân sách / JPEG thích ứng / keyframe dùng chung.
import { create } from 'zustand';
import { getTerms } from './termsStore';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { realtime } from '../api/realtime';
import type { ApiError, BroadcastEvent, BroadcastSource, RemoteFrame } from '../api/types';
import { DIFF_H, DIFF_W, FrameChangeDetector, toLuma, wireBytes } from '../lib/frameDiff';
import { RemoteJpegFrameSource, ScreenFrameSource, type FrameSource } from '../lib/frameSource';
import { enqueueRemote, holdRemote } from '../lib/remoteSession';
import { loadSettings } from '../lib/settings';
import { onBeforeLogout, useAuth } from './authStore';
import { onStatusChange } from './computerStore';

type Phase = 'idle' | 'starting' | 'live' | 'stopping';

/** Nguồn hình chiếu cho cả lớp: null = màn hình giáo viên. */
export interface ShowcaseSource {
  sourceComputerId: number;
  sourceName: string;
}

interface BroadcastState {
  phase: Phase;
  roomId: number | null;
  /** v1.6: chiếu cho các máy đã chọn; null = cả phòng. */
  targets: number[] | null;
  /** v1.6 F1: TEACHER = màn hình giáo viên, STUDENT = màn hình máy `sourceComputerId`. */
  source: BroadcastSource;
  sourceComputerId: number | null;
  sourceName: string | null;
  /** STUDENT: không có frame mới > 3 s (giữ frame cuối, thanh trạng thái báo "Đang chờ hình…"). */
  sourceStalled: boolean;
  startedAt: number | null;
  fps: number;
  kbps: number;
  quality: number;
  lastFrameKb: number;
  /** Số frame bỏ qua vì màn hình không đổi (FrameChangeDetector). */
  skipped: number;
  dispatched: number;
  group: string;
  port: number;
  error: string | null;
  conflict: { ownerUsername: string; roomId: number; forRoom: number; forTargets: number[] | null; forSource: ShowcaseSource | null } | null;
  /** Xem trước nguồn TEACHER. */
  stream: MediaStream | null;
  /** Xem trước nguồn STUDENT (canvas 1280×720 đã letterbox). */
  previewCanvas: HTMLCanvasElement | null;
  /** Buổi phát hiện tại trên Server (của bất kỳ ai) – từ /topic/broadcast. */
  serverActive: BroadcastEvent | null;
  /** v1.7: tạm dừng hình – máy sinh viên giữ khung hình cuối (kèm dòng "Tạm dừng"), vẫn bị khóa thao tác. */
  paused: boolean;
}

const IDLE_SOURCE = { source: 'TEACHER' as BroadcastSource, sourceComputerId: null, sourceName: null, sourceStalled: false, previewCanvas: null };

export const useBroadcast = create<BroadcastState>(() => ({
  phase: 'idle',
  roomId: null,
  targets: null,
  ...IDLE_SOURCE,
  startedAt: null,
  fps: 0,
  kbps: 0,
  quality: 0.5,
  lastFrameKb: 0,
  skipped: 0,
  dispatched: 0,
  group: '239.255.42.99',
  port: 5005,
  error: null,
  conflict: null,
  stream: null,
  serverActive: null,
  paused: false,
}));

/** v1.7: tạm dừng / tiếp tục hình khi đang trình chiếu (giảng viên thao tác riêng mà sinh viên không thấy). */
export function setBroadcastPaused(paused: boolean) {
  if (useBroadcast.getState().phase !== 'live') return;
  useBroadcast.setState({ paused });
}

/** Khung "tạm dừng": khung hình cuối + dải thông báo ở cạnh dưới, gửi lại mỗi 1 s cho máy vào sau / mất gói. */
let pausedFrame: ArrayBuffer | null = null;
let pausedSentAt = 0;
export const PAUSE_BANNER = () => `${getTerms().Manager} đang tạm dừng trình chiếu – vui lòng chờ`;

// Ngân sách tính theo byte THẬT trên dây (header + parity FEC) → ≤ ~4,6 Mbps (AC: ≤ 5 Mbps).
const BUDGET_BYTES_PER_SEC = 560 * 1024;
const detector = new FrameChangeDetector();
const set = useBroadcast.setState;
const get = useBroadcast.getState;

let source: FrameSource | null = null;
let loop: ReturnType<typeof setInterval> | null = null;
let statsTimer: ReturnType<typeof setInterval> | null = null;
let encoding = false;
let sent: { t: number; bytes: number }[] = [];
let framesThisSecond = 0;
let bytesThisSecond = 0;

/** Phiên Remote do chính store mở cho nguồn STUDENT (subscribe + giữ lượt xem). */
interface RemoteFeed {
  id: number;
  src: RemoteJpegFrameSource;
  unsub: () => void;
  offStatus: () => void;
  release: () => boolean;
}
let remoteFeed: RemoteFeed | null = null;

/** Mở Admin App bằng trình duyệt (vd. http://localhost:5173) thì không có window.labmaster → không chụp màn hình / gửi UDP được. */
export const NOT_DESKTOP =
  'Bạn đang mở Admin App trong trình duyệt web (hoặc app Desktop chưa tải xong quyền). Trình chiếu cần quyền chụp màn hình và gửi gói UDP Multicast mà chỉ ứng dụng desktop có. ' +
  'Hãy dùng cửa sổ "Hybrid LabMaster Admin" (tự mở khi chạy npm run electron:dev) hoặc bản cài AdminApp-Setup.exe. ' +
  'Nếu đang ở đúng cửa sổ đó mà vẫn thấy thông báo này: chờ app khởi động xong rồi bấm Ctrl+R để tải lại.';

const bridge = () => (typeof window !== 'undefined' ? window.labmaster : undefined);

async function captureScreen(): Promise<MediaStream> {
  const b = bridge();
  if (!b) throw new Error(NOT_DESKTOP);
  const id = await b.getPrimaryScreenSourceId();
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: 1280, maxHeight: 720, maxFrameRate: 10 },
    } as any,
  });
}

/** Mở luồng Remote của máy nguồn (subscribe trước rồi mới remote/start, như RemoteDesktopModal). */
async function openRemoteFeed(id: number): Promise<RemoteFeed> {
  const src = new RemoteJpegFrameSource(1280, 720);
  const unsub = realtime.subscribe(`/topic/remote/${id}`, (f: RemoteFrame) => src.push(f.jpegBase64));
  const release = holdRemote(id);
  // Máy nguồn rớt mạng rồi vào lại → gọi lại start (Server cũng tự gửi lại START_REMOTE khi còn người xem).
  const offStatus = onStatusChange((e, prev) => {
    if (e.computerId === id && e.status !== 'OFFLINE' && prev?.status === 'OFFLINE') {
      void enqueueRemote(id, () => api.remoteStart(id)).catch(() => {});
    }
  });
  const feed = { id, src, unsub, offStatus, release };
  try {
    await enqueueRemote(id, () => api.remoteStart(id));
  } catch (e) {
    closeRemoteFeed(feed);
    throw e;
  }
  return feed;
}

function closeRemoteFeed(feed: RemoteFeed | null) {
  if (!feed) return;
  feed.src.stop();
  feed.unsub();
  feed.offStatus();
  // Không đóng Remote mà giáo viên đang tự mở trong RemoteDesktopModal (modal sẽ tự gọi stop khi đóng).
  if (feed.release()) void enqueueRemote(feed.id, () => api.remoteStop(feed.id)).catch(() => {});
}

function stopPipeline() {
  source?.stop();
  source = null;
  if (loop) clearInterval(loop);
  if (statsTimer) clearInterval(statsTimer);
  loop = statsTimer = null;
  closeRemoteFeed(remoteFeed);
  remoteFeed = null;
  encoding = false;
  sent = [];
  detector.reset();
  pausedFrame = null;
}

function startFrameLoop(src: FrameSource) {
  source = src;
  const canvas = new OffscreenCanvas(1280, 720);
  const ctx = canvas.getContext('2d')!;
  const small = new OffscreenCanvas(DIFF_W, DIFF_H);
  const sctx = small.getContext('2d', { willReadFrequently: true })!;

  loop = setInterval(async () => {
    if (encoding || source !== src) return; // frame trước chưa encode xong → bỏ tick
    const now = performance.now();
    if (get().paused) {
      // v1.7: không chụp hình mới; lần đầu dựng khung "tạm dừng" từ khung cuối, sau đó gửi lại mỗi 1 s
      if (!pausedFrame) {
        encoding = true;
        try {
          ctx.fillStyle = 'rgba(15, 21, 35, 0.86)';
          ctx.fillRect(0, 720 - 64, 1280, 64);
          ctx.fillStyle = '#ffffff';
          ctx.font = '600 26px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`⏸  ${PAUSE_BANNER()}`, 640, 720 - 32);
          pausedFrame = await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.6 })).arrayBuffer();
          pausedSentAt = 0;
        } catch (e) {
          console.warn('[broadcast] không dựng được khung tạm dừng', e);
        } finally {
          encoding = false;
        }
      }
      if (pausedFrame && now - pausedSentAt >= 1000 && get().phase === 'live') {
        bridge()?.broadcastFrame(pausedFrame.slice(0));
        pausedSentAt = now;
        framesThisSecond++;
        bytesThisSecond += wireBytes(pausedFrame.byteLength);
      }
      return;
    }
    if (pausedFrame) {
      pausedFrame = null;
      detector.reset(); // tiếp tục: gửi ngay khung mới dù màn hình giống lúc dừng
    }
    sent = sent.filter((s) => now - s.t < 1000);
    const used = sent.reduce((a, s) => a + s.bytes, 0);
    const expected = wireBytes(get().lastFrameKb * 1024 || 40 * 1024);
    if (used + expected > BUDGET_BYTES_PER_SEC) return; // vượt ngân sách 560 KB/s → bỏ tick
    encoding = true;
    try {
      // Màn hình không đổi → không tốn CPU nén JPEG, không tốn băng thông (vẫn có keyframe 1 s)
      if (!src.draw(sctx, DIFF_W, DIFF_H)) return; // nguồn chưa có hình
      const luma = toLuma(sctx.getImageData(0, 0, DIFF_W, DIFF_H).data);
      if (!detector.shouldSend(luma, now)) {
        set({ skipped: detector.skipped });
        return;
      }
      src.draw(ctx, 1280, 720);
      const q = get().quality;
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: q });
      const buf = await blob.arrayBuffer();
      if (get().phase !== 'live') return;
      const wire = wireBytes(buf.byteLength);
      if (used + wire > BUDGET_BYTES_PER_SEC) return;
      bridge()?.broadcastFrame(buf);
      detector.markSent(luma, now);
      sent.push({ t: performance.now(), bytes: wire });
      framesThisSecond++;
      bytesThisSecond += wire;
      // Chất lượng thích ứng: > 50KB giảm 0.05 (≥ 0.3); < 25KB tăng 0.05 (≤ 0.6).
      let nq = q;
      if (buf.byteLength > 50 * 1024) nq = Math.max(0.3, q - 0.05);
      else if (buf.byteLength < 25 * 1024) nq = Math.min(0.6, q + 0.05);
      set({ quality: Math.round(nq * 100) / 100, lastFrameKb: Math.round(buf.byteLength / 102.4) / 10 });
    } catch (e) {
      console.warn('[broadcast] encode lỗi', e);
    } finally {
      encoding = false;
    }
  }, 100);

  statsTimer = setInterval(() => {
    const stalled = src instanceof RemoteJpegFrameSource ? src.stall.stalled(performance.now()) : false;
    set({ fps: framesThisSecond, kbps: Math.round((bytesThisSecond * 8) / 1000), sourceStalled: stalled });
    framesThisSecond = 0;
    bytesThisSecond = 0;
  }, 1000);
}

/** Tăng mỗi lần stopBroadcast → startBroadcast đang chờ (await) biết mình đã bị hủy. */
let generation = 0;

/**
 * Bắt đầu chiếu. `showcase` ≠ null → chiếu màn hình máy sinh viên đó (Server loại máy nguồn khỏi danh sách nhận,
 * máy nguồn vẫn dùng bình thường); null → màn hình giáo viên.
 */
export async function startBroadcast(roomId: number, targets: number[] | null = null, showcase: ShowcaseSource | null = null) {
  if (get().phase !== 'idle') return;
  // Phải phát ra đúng card LAN của phòng máy (docs/06 Mục 1 bước 4) – máy có VMware/VPN mà để
  // hệ điều hành tự chọn thì gói Multicast có thể đi sai card và sinh viên không nhận được hình.
  if (bridge() && !loadSettings().nicAddress) {
    set({ error: 'Chưa chọn card mạng trình chiếu. Vào Cài đặt → "Card mạng trình chiếu" và chọn card LAN của phòng máy.' });
    return;
  }
  const gen = ++generation;
  const cancelled = () => gen !== generation;
  const token = useAuth.getState().token; // dùng khi phải dọn dẹp sau khi đã đăng xuất
  const tg = targets && targets.length ? [...targets] : null;
  set({
    phase: 'starting',
    error: null,
    conflict: null,
    roomId,
    targets: tg,
    source: showcase ? 'STUDENT' : 'TEACHER',
    sourceComputerId: showcase?.sourceComputerId ?? null,
    sourceName: showcase?.sourceName ?? null,
    sourceStalled: false,
    previewCanvas: null,
    skipped: 0,
    lastFrameKb: 0,
    fps: 0,
    kbps: 0,
  });

  // 1. Nguồn hình. Lấy được nguồn mới gọi REST (tránh 40 máy mở cửa sổ đen).
  let src: FrameSource;
  let stream: MediaStream | null = null;
  let feed: RemoteFeed | null = null;
  try {
    if (showcase) {
      if (!bridge()) throw new Error(NOT_DESKTOP);
      feed = await openRemoteFeed(showcase.sourceComputerId);
      src = feed.src;
    } else {
      stream = await captureScreen();
      src = new ScreenFrameSource(stream);
    }
  } catch (e) {
    if (cancelled()) return;
    const a = apiError(e);
    const msg = showcase
      ? a.error === 'COMPUTER_OFFLINE'
        ? `Máy ${showcase.sourceName} đang ngoại tuyến – không lấy được hình để trình chiếu.`
        : a.status
          ? a.message
          : (e as Error).message || a.message
      : (e as Error).message || 'Không lấy được hình màn hình.';
    set({ phase: 'idle', error: msg, ...IDLE_SOURCE });
    return;
  }
  const dropSource = () => {
    src.stop();
    closeRemoteFeed(feed);
  };
  if (cancelled()) {
    dropSource();
    return;
  }

  let restStarted = false;
  let udpStarted = false;
  try {
    const r = await api.broadcastStart(roomId, tg, showcase?.sourceComputerId ?? null);
    restStarted = true;
    if (cancelled()) throw new Error('cancelled');
    const nic = loadSettings().nicAddress;
    await bridge()!.broadcastStart(nic, r.group, r.port);
    udpStarted = true;
    if (cancelled()) throw new Error('cancelled');
    detector.reset();
    remoteFeed = feed;
    set({
      phase: 'live',
      stream,
      previewCanvas: feed?.src.canvas ?? null,
      sourceName: r.sourceComputerName ?? showcase?.sourceName ?? null,
      startedAt: Date.now(),
      dispatched: r.dispatched,
      group: r.group,
      port: r.port,
      quality: 0.5,
    });
    stream?.getVideoTracks()[0]?.addEventListener('ended', () => void stopBroadcast(true));
    startFrameLoop(src);
  } catch (e) {
    dropSource();
    if (udpStarted) void bridge()?.broadcastStop().catch(() => {});
    // REST đã báo Server bắt đầu nhưng mở socket UDP lỗi (hoặc đã bị hủy) → phải báo dừng, nếu không
    // Server vẫn coi máy này là chủ buổi phát (Agent mở cửa sổ đen, giáo viên khác bị 409).
    if (restStarted) void api.broadcastStop(roomId, false, token).catch(() => {});
    if (cancelled()) return; // stopBroadcast đã đưa trạng thái về idle – không ghi đè
    const err: ApiError = restStarted ? { status: 0, error: 'UDP', message: `Không mở được kênh phát UDP: ${(e as Error).message}` } : apiError(e);
    if (err.status === 409) {
      set({
        phase: 'idle',
        ...IDLE_SOURCE,
        conflict: { ownerUsername: err.ownerUsername ?? 'khác', roomId: err.roomId ?? roomId, forRoom: roomId, forTargets: tg, forSource: showcase },
      });
    } else {
      set({ phase: 'idle', ...IDLE_SOURCE, error: err.message || (e as Error).message });
    }
  }
}

/** Đang đổi nguồn (chặn bấm 2 lần). */
let switching = false;

/**
 * v1.7: đổi nguồn trình chiếu KHÔNG dừng phiên – giáo viên ↔ máy sinh viên, hoặc máy A → máy B. Lấy nguồn mới trước,
 * rồi gọi lại broadcast/start (cùng clientId: Server đổi nguồn tại chỗ – trả nhãn thường cho máy nguồn cũ, đưa nó về
 * nhận hình, loại máy nguồn mới khỏi danh sách nhận); thành công mới thay vòng phát, kênh UDP giữ nguyên. Lỗi → giữ
 * nguồn cũ và báo lỗi.
 * @return true nếu đã đổi.
 */
export async function switchBroadcastSource(next: ShowcaseSource | null): Promise<boolean> {
  const st = get();
  if (st.phase !== 'live' || st.roomId == null || switching) return false;
  if ((next?.sourceComputerId ?? null) === st.sourceComputerId) return true;
  switching = true;
  let src: FrameSource | null = null;
  let feed: RemoteFeed | null = null;
  let stream: MediaStream | null = null;
  try {
    if (next) {
      feed = await openRemoteFeed(next.sourceComputerId);
      src = feed.src;
    } else {
      stream = await captureScreen();
      src = new ScreenFrameSource(stream);
    }
    const r = await api.broadcastStart(st.roomId, st.targets, next?.sourceComputerId ?? null);
    if (get().phase !== 'live') throw new Error('cancelled');
    // thay vòng phát: dừng nguồn cũ (giữ socket UDP), đóng Remote của máy nguồn cũ
    if (loop) clearInterval(loop);
    if (statsTimer) clearInterval(statsTimer);
    loop = statsTimer = null;
    source?.stop();
    closeRemoteFeed(remoteFeed);
    remoteFeed = feed;
    encoding = false;
    pausedFrame = null;
    detector.reset();
    set({
      source: next ? 'STUDENT' : 'TEACHER',
      sourceComputerId: next?.sourceComputerId ?? null,
      sourceName: r.sourceComputerName ?? next?.sourceName ?? null,
      sourceStalled: false,
      stream,
      previewCanvas: feed?.src.canvas ?? null,
      dispatched: r.dispatched,
      paused: false,
    });
    stream?.getVideoTracks()[0]?.addEventListener('ended', () => void stopBroadcast(true));
    startFrameLoop(src);
    return true;
  } catch (e) {
    src?.stop();
    closeRemoteFeed(feed);
    if ((e as Error).message !== 'cancelled') {
      const a = apiError(e);
      set({ error: next && a.error === 'COMPUTER_OFFLINE' ? `Máy ${next.sourceName} đang ngoại tuyến – không đổi được nguồn trình chiếu.` : a.status ? a.message : (e as Error).message || a.message });
    }
    return false;
  } finally {
    switching = false;
  }
}

export async function stopBroadcast(callRest: boolean) {
  const { phase, roomId } = get();
  if (phase !== 'live' && phase !== 'starting') return;
  generation++; // hủy startBroadcast đang chờ (nếu có)
  const token = useAuth.getState().token; // chụp ngay (đồng bộ) – có thể đang đăng xuất
  set({ phase: 'stopping' });
  stopPipeline();
  try {
    await bridge()?.broadcastStop();
  } catch {
    /* socket đã đóng */
  }
  // Đang 'starting' mà REST start chưa xong → startBroadcast tự gọi REST stop khi thấy bị hủy.
  if (callRest && roomId != null && phase === 'live') {
    try {
      await api.broadcastStop(roomId, false, token);
    } catch (e) {
      console.warn('[broadcast] REST stop lỗi', e);
    }
  }
  set({ phase: 'idle', stream: null, ...IDLE_SOURCE, targets: null, startedAt: null, fps: 0, kbps: 0, skipped: 0, lastFrameKb: 0, paused: false });
}

/** Người dùng đồng ý dừng bài giảng của giáo viên khác (force) rồi phát lại. */
export async function forceTakeOver() {
  const c = get().conflict;
  if (!c) return;
  set({ conflict: null });
  try {
    await api.broadcastStop(c.roomId, true);
    await startBroadcast(c.forRoom, c.forTargets, c.forSource);
  } catch (e) {
    set({ error: apiError(e).message });
  }
}

export const dismissBroadcastNotice = () => set({ conflict: null, error: null });

/** Gắn 1 lần khi vào AppShell. */
export function initBroadcastSync(): () => void {
  const unsub = realtime.subscribe('/topic/broadcast', (e: BroadcastEvent) => {
    set({ serverActive: e.active ? e : null });
    // Giáo viên khác dừng có xác nhận → dừng track, không gọi REST stop.
    if (!e.active && get().phase === 'live') void stopBroadcast(false);
  });
  const offConn = realtime.onConnected(async () => {
    const { phase, roomId, targets, group, port, sourceComputerId } = get();
    if (phase !== 'live' || roomId == null) return;
    try {
      // Server xóa phiên Remote khi WebSocket ngắt → nguồn STUDENT phải xin lại hình.
      if (remoteFeed) {
        const id = remoteFeed.id;
        void enqueueRemote(id, () => api.remoteStart(id)).catch(() => {});
      }
      // idempotent: Server khởi động lại vẫn biết phòng đang phát (cùng tập máy + cùng máy nguồn)
      const r = await api.broadcastStart(roomId, targets, sourceComputerId);
      if (r.group !== group || r.port !== port) {
        await bridge()!.broadcastStart(loadSettings().nicAddress, r.group, r.port);
        set({ group: r.group, port: r.port });
      }
    } catch (e) {
      if (apiError(e).status === 409) void stopBroadcast(false);
      // lỗi mạng/5xx/400 tạm thời → thử lại ở lần kết nối sau
    }
  });
  const offQuit = bridge()?.onBeforeQuit(() => void stopBroadcast(true));
  const offLogout = onBeforeLogout(() => {
    void stopBroadcast(true);
    set({ serverActive: null, conflict: null, error: null });
  });
  return () => {
    unsub();
    offConn();
    offQuit?.();
    offLogout();
  };
}
