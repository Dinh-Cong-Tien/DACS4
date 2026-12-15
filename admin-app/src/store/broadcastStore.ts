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
import { loadSettings, saveSettings } from '../lib/settings';
import { pickBroadcastNic } from '../lib/subnet';
import { JpegEncoderPool } from '../lib/jpegEncoderPool';
import { admitFrame, frameSizeFor, initialRate, nextRate, type RateState, type RxSample } from '../lib/broadcastRate';
import { onBeforeLogout, useAuth } from './authStore';
import { onStatusChange, useComputers } from './computerStore';
import type { CaptureChoice, CaptureKind } from '../lib/captureSources';
import { toast } from '../components/ui';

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
  conflict: {
    ownerUsername: string;
    roomId: number;
    forRoom: number;
    forTargets: number[] | null;
    forSource: ShowcaseSource | null;
    /** v1.11: nguồn TEACHER đã chọn (bắt đầu lại sau khi dừng phiên của người khác). */
    forCapture?: CaptureChoice | null;
  } | null;
  /** Xem trước nguồn TEACHER. */
  stream: MediaStream | null;
  /** Xem trước nguồn STUDENT (canvas 1920×1080 đã letterbox). */
  previewCanvas: HTMLCanvasElement | null;
  /** Buổi phát hiện tại trên Server (của bất kỳ ai) – từ /topic/broadcast. */
  serverActive: BroadcastEvent | null;
  /** v1.7: tạm dừng hình – máy sinh viên giữ khung hình cuối (kèm dòng "Tạm dừng"), vẫn bị khóa thao tác. */
  paused: boolean;
  /** v1.11 (docs/06 Mục 9.2): nguồn TEACHER là màn hình hay 1 cửa sổ (null khi nguồn STUDENT / chưa phát). */
  captureKind: CaptureKind | null;
  captureName: string | null;
  /** Màn hình đang trình chiếu – lớp bút vẽ phủ đúng màn hình này. */
  captureDisplayId: string | null;
  /** v1.11 (Mục 9.3): lớp bút vẽ đang mở. */
  penOpen: boolean;
}

const IDLE_SOURCE = {
  source: 'TEACHER' as BroadcastSource,
  sourceComputerId: null,
  sourceName: null,
  sourceStalled: false,
  previewCanvas: null,
  captureKind: null,
  captureName: null,
  captureDisplayId: null,
};

export const useBroadcast = create<BroadcastState>(() => ({
  phase: 'idle',
  roomId: null,
  targets: null,
  ...IDLE_SOURCE,
  startedAt: null,
  fps: 0,
  kbps: 0,
  quality: 0.8,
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
  penOpen: false,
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

/** v1.22: khung phát Full HD 1920×1080, tối đa 30 khung/giây (v1.8.3: 20 fps; trước 1280×720, 10 fps). */
export const BC_W = 1920;
export const BC_H = 1080;
export const BC_FPS = 30;
// Ngân sách tính theo byte THẬT trên dây (header + parity FEC) → ≤ ~21 Mbps (v1.8.5; v1.8.3: 12,6; trước 4,6 Mbps). Màn hình đứng yên
// gần như không tốn (bộ phát hiện thay đổi bỏ khung trùng); chỉ khi màn hình đổi liên tục mới chạm ngân sách.
const BUDGET_BYTES_PER_SEC = 3584 * 1024; // v1.22: ~30 Mbps (trước 2,5 MB/s) – AIMD tự hạ nếu máy nhận báo mất gói
/**
 * v1.8.5: có máy KHÁC MẠNG (gửi thẳng qua Tailscale / Internet – UDP không tự giảm tốc như TCP, gửi quá đường truyền là
 * mất gói, mất khung) → ngân sách ~8 Mbps. Chất lượng vẫn ≥ 0.6 nên chữ vẫn nét, chỉ giảm fps khi màn hình đổi nhiều.
 */
const REMOTE_BUDGET_BYTES_PER_SEC = 2048 * 1024; // v1.22: ~16 Mbps (trước 1 MB/s → chỉ 5–10 khung/giây Full HD)
/** Số máy đang được gửi thẳng (main process trả về khi bắt đầu / đồng bộ danh sách máy). */
let remoteTargets = 0;
/** v1.8.8: trần theo loại mạng (LAN / có máy khác mạng). */
const maxBudget = () => (remoteTargets > 0 ? REMOTE_BUDGET_BYTES_PER_SEC : BUDGET_BYTES_PER_SEC);
/** v1.8.8: bộ điều tiết theo phản hồi máy nhận (lib/broadcastRate.ts) – ngân sách thật = min(trần, điều tiết). */
let rate: RateState = initialRate(BUDGET_BYTES_PER_SEC);
let sentHist: number[] = [];
let rateTick = 0;
const budget = () => Math.min(maxBudget(), rate.budget);
const setRemote = (n: number | void) => {
  remoteTargets = typeof n === 'number' ? n : 0;
};
/** Chất lượng JPEG thích ứng 0.7–0.9 (v1.22; v1.8.5: 0.6–0.85 – chữ phải nét) giữ khung ≈ 100–200 KB; màn hình đổi liên tục thì giảm fps, không giảm độ nét. */
const Q_MIN = 0.7;
const Q_MAX = 0.9;
const FRAME_HIGH = 200 * 1024;
const FRAME_LOW = 100 * 1024;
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

/** v1.11: nguồn TEACHER chọn gần nhất (dùng lại khi "Chiếu màn hình của tôi" từ nguồn STUDENT). */
let lastCapture: CaptureChoice | null = null;

/**
 * Chụp nguồn TEACHER. `choice` = màn hình / cửa sổ chọn trong hộp chọn (v1.11); không có → màn hình chính như cũ.
 * Cửa sổ: Chrome tự co giữ tỉ lệ trong maxWidth×maxHeight; khung phát vẽ letterbox, không phóng to (fitWindow).
 */
async function captureScreen(choice: CaptureChoice | null): Promise<{ stream: MediaStream; capture: CaptureChoice }> {
  const b = bridge();
  if (!b) throw new Error(NOT_DESKTOP);
  const capture: CaptureChoice = choice ?? { id: await b.getPrimaryScreenSourceId(), name: '', kind: 'screen' };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: capture.id, maxWidth: BC_W, maxHeight: BC_H, maxFrameRate: BC_FPS },
      } as any,
    });
    return { stream, capture };
  } catch (e) {
    if (capture.kind === 'window') throw new Error(`Không chụp được cửa sổ “${capture.name}” – có thể cửa sổ vừa đóng. Hãy chọn lại nguồn trình chiếu.`);
    throw e;
  }
}

/** Khung phát hiện tại (1920×1080 / 1280×720) – nguồn cửa sổ vẽ letterbox theo kích thước này. */
let frameRef = { w: BC_W, h: BC_H };
const screenSource = (stream: MediaStream, capture: CaptureChoice) =>
  new ScreenFrameSource(stream, capture.kind === 'window' ? () => frameRef : undefined);

/** Nguồn TEACHER mất (đóng cửa sổ đang chiếu / rút màn hình) → tự dừng trình chiếu + báo. */
function watchTrackEnded(stream: MediaStream, capture: CaptureChoice) {
  stream.getVideoTracks()[0]?.addEventListener('ended', () => {
    if (get().stream !== stream) return; // đã đổi nguồn
    if (capture.kind === 'window') toast('warning', 'Cửa sổ trình chiếu đã đóng', `Đã tự dừng trình chiếu “${capture.name}”.`);
    void stopBroadcast(true);
  });
}

/** v1.11: dữ liệu state của nguồn TEACHER. */
const captureState = (c: CaptureChoice | null) => ({
  captureKind: c?.kind ?? null,
  captureName: c?.name || null,
  captureDisplayId: c?.kind === 'screen' ? c.displayId ?? null : null,
});

// ---------------- v1.11 (docs/06 Mục 9.3): bút vẽ chú thích ----------------

/** Bút vẽ dùng được: đang phát màn hình của giáo viên (toàn màn hình, không phải cửa sổ / máy sinh viên). */
export const penAvailable = (s: Pick<BroadcastState, 'phase' | 'source' | 'captureKind'>) =>
  s.phase === 'live' && s.source === 'TEACHER' && s.captureKind === 'screen' && !!bridge()?.overlayOpen;

export async function togglePen() {
  const st = get();
  const b = bridge();
  if (st.penOpen) {
    closePen();
    return;
  }
  if (!penAvailable(st) || !b?.overlayOpen) return;
  try {
    await b.overlayOpen(st.captureDisplayId ?? undefined);
    if (get().phase === 'live') set({ penOpen: true });
    else void b.overlayClose?.();
  } catch (e) {
    toast('error', 'Không mở được bút vẽ', (e as Error).message);
  }
}

function closePen() {
  if (!get().penOpen) return;
  set({ penOpen: false });
  void bridge()?.overlayClose?.()?.catch(() => {});
}

/** Mở luồng Remote của máy nguồn (subscribe trước rồi mới remote/start, như RemoteDesktopModal). */
async function openRemoteFeed(id: number): Promise<RemoteFeed> {
  const src = new RemoteJpegFrameSource(BC_W, BC_H);
  const unsub = realtime.subscribe(`/topic/remote/${id}`, (f: RemoteFrame) => {
    realtime.ackFrame(id, f.seq); // v1.8.7: luồng hình độ trễ thấp (RemoteFrameFlow); Server cũ → tự tắt
    src.push(f.jpegBase64);
  });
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

/**
 * v1.8.1 (docs/01 Mục 7.2) – máy khác mạng (Tailscale, khác subnet) không nhận được multicast: Admin gửi thẳng cho
 * chúng. `senders` = IPv4 của máy này + cổng socket gửi thẳng → gửi kèm mọi lần gọi REST broadcast/start để Server báo
 * Agent gửi gói chào về (mở tường lửa phía máy trạm).
 */
let senders: { hosts: string[]; port: number } | null = null;
let targetsTimer: ReturnType<typeof setInterval> | null = null;
let lastTargetKey = '';

async function prepareSenders() {
  try {
    senders = (await bridge()?.broadcastPrepare?.()) ?? null;
  } catch {
    senders = null; // Admin App cũ / lỗi mở socket → chỉ multicast như trước
  }
  return senders;
}

/** IP các máy đang online sẽ nhận hình (cả phòng hoặc các máy đã chọn; bỏ máy nguồn showcase). */
function targetIps(targets: number[] | null, excludeId: number | null): string[] {
  return Object.values(useComputers.getState().computers)
    .filter((c) => c.status !== 'OFFLINE' && c.ipAddress && c.id !== excludeId && (targets == null || targets.includes(c.id)))
    .map((c) => c.ipAddress);
}

/** Máy vào phòng / đổi IP giữa buổi → cập nhật danh sách gửi thẳng (3 giây/lần, chỉ gọi IPC khi có thay đổi). */
function startTargetSync() {
  if (targetsTimer) clearInterval(targetsTimer);
  lastTargetKey = '';
  const sync = () => {
    const st = get();
    if (st.phase !== 'live') return;
    const ips = targetIps(st.targets, st.sourceComputerId);
    const key = ips.slice().sort().join(',');
    if (key === lastTargetKey) return;
    lastTargetKey = key;
    void bridge()?.broadcastSetTargets?.(ips)?.then(setRemote).catch(() => {});
  };
  sync();
  targetsTimer = setInterval(sync, 3000);
}

function stopPipeline() {
  if (targetsTimer) clearInterval(targetsTimer);
  targetsTimer = null;
  senders = null; // socket gửi thẳng đóng cùng broadcastStop
  remoteTargets = 0;
  source?.stop();
  source = null;
  if (loop) clearInterval(loop);
  if (statsTimer) clearInterval(statsTimer);
  loop = statsTimer = null;
  closeRemoteFeed(remoteFeed);
  remoteFeed = null;
  encoding = false;
  pool?.close();
  pool = null;
  inflightBytes = 0;
  sent = [];
  detector.reset();
  pausedFrame = null;
  closePen(); // v1.11: dừng trình chiếu → đóng lớp bút vẽ + thanh công cụ
}

/**
 * v1.8.8: lấy báo cáo nhận hình của các máy đang được chiếu (bỏ máy nguồn, máy "không có tín hiệu" – đó là lỗi đường đi /
 * tường lửa, không phải nghẽn, giảm tốc cũng không giúp) → điều chỉnh ngân sách (lib/broadcastRate.ts).
 */
function adjustRate() {
  const st = get();
  if (st.phase !== 'live' || st.paused) return;
  const samples: RxSample[] = [];
  for (const c of Object.values(useComputers.getState().computers)) {
    if (c.id === st.sourceComputerId || (st.targets != null && !st.targets.includes(c.id))) continue;
    const rx = c.broadcastRx;
    if (!rx || rx.state === 'NO_SIGNAL') continue;
    samples.push({ fps: rx.fps, lossPercent: rx.lossPercent, at: rx.at });
  }
  const sentFps = sentHist.length ? sentHist.reduce((a, b) => a + b, 0) / sentHist.length : 0;
  const before = budget();
  rate = nextRate(rate, maxBudget(), samples, sentFps, Date.now());
  const after = budget();
  if (after !== before) console.info(`[broadcast] điều tiết theo máy nhận: ${Math.round(before / 1024)} → ${Math.round(after / 1024)} KB/s`);
}

/** v1.8.3: bộ nén JPEG song song (null = nén trên luồng chính như cũ). */
let pool: JpegEncoderPool | null = null;
let inflightBytes = 0;
let encodeSeq = 0;
let deliveredSeq = 0;

function startFrameLoop(src: FrameSource) {
  source = src;
  pool?.close(); // đổi nguồn: worker của vòng cũ dừng, khung cũ đang nén bị bỏ
  pool = JpegEncoderPool.create();
  inflightBytes = 0;
  encodeSeq = deliveredSeq = 0;
  rate = initialRate(BUDGET_BYTES_PER_SEC);
  sentHist = [];
  rateTick = 0;
  const canvas = new OffscreenCanvas(BC_W, BC_H);
  frameRef = { w: BC_W, h: BC_H };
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
          ctx.fillRect(0, canvas.height - 88, canvas.width, 88);
          ctx.fillStyle = '#ffffff';
          ctx.font = '600 36px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`⏸  ${PAUSE_BANNER()}`, canvas.width / 2, canvas.height - 44);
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
    if (pool && !pool.hasIdle) return; // v1.8.3: mọi worker đang nén → bỏ tick
    sent = sent.filter((s) => now - s.t < 1000);
    const sentBytes = sent.reduce((a, s) => a + s.bytes, 0);
    const expected = wireBytes(get().lastFrameKb * 1024 || 70 * 1024);
    // vượt ngân sách (LAN 2,5 MB/s · có máy khác mạng 1 MB/s) → bỏ tick; v1.19: cửa sổ trống → luôn cho 1 khung (không kẹt)
    if (!admitFrame(sentBytes, inflightBytes, expected, budget())) return;
    encoding = true;
    try {
      // Màn hình không đổi → không tốn CPU nén JPEG, không tốn băng thông (vẫn có keyframe 1 s)
      if (!src.draw(sctx, DIFF_W, DIFF_H)) return; // nguồn chưa có hình
      const luma = toLuma(sctx.getImageData(0, 0, DIFF_W, DIFF_H).data);
      if (!detector.shouldSend(luma, now)) {
        set({ skipped: detector.skipped });
        return;
      }
      // v1.8.8: đường chật → 720p (khung nhẹ hơn ~2,5 lần, vẫn mượt); đủ rộng → 1080p
      const size = frameSizeFor(budget());
      if (canvas.width !== size.w) {
        canvas.width = size.w;
        canvas.height = size.h;
        detector.reset(); // khung đầu ở kích thước mới gửi ngay
      }
      frameRef = { w: canvas.width, h: canvas.height };
      src.draw(ctx, canvas.width, canvas.height);
      const q = get().quality;
      const seq = ++encodeSeq;
      if (pool) {
        // v1.8.3: chụp khung thành ImageBitmap (rẻ) rồi giao worker nén – tick sau không phải chờ khung này nén xong
        const job = pool.encode(await createImageBitmap(canvas), canvas.width, canvas.height, q);
        if (!job) return;
        detector.markSent(luma, now); // không giao lại đúng hình này khi nó còn đang nén
        inflightBytes += expected;
        job
          .then((buf) => deliver(buf, q, seq))
          .catch((e) => {
            if ((e as Error).message !== 'closed') console.warn('[broadcast] encode lỗi', e);
          })
          .finally(() => {
            inflightBytes = Math.max(0, inflightBytes - expected);
          });
        return;
      }
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: q });
      if (deliver(await blob.arrayBuffer(), q, seq)) detector.markSent(luma, now);
    } catch (e) {
      console.warn('[broadcast] encode lỗi', e);
    } finally {
      encoding = false;
    }
  }, Math.round(1000 / BC_FPS));

  /** Gửi 1 khung đã nén (đúng thứ tự: khung cũ hoàn thành sau khung mới thì bỏ). @return true nếu đã gửi. */
  function deliver(buf: ArrayBuffer, q: number, seq: number): boolean {
    if (get().phase !== 'live' || source !== src || seq < deliveredSeq) return false;
    const t = performance.now();
    sent = sent.filter((s) => t - s.t < 1000);
    const wire = wireBytes(buf.byteLength);
    // Chất lượng thích ứng (1080p, v1.22): > 200KB giảm 0.05 (≥ 0.7); < 100KB tăng 0.05 (≤ 0.9).
    // v1.19: tính cả khi khung bị bỏ vì ngân sách → khung sau nhỏ lại (trước đây chỉ khung ĐÃ gửi mới hạ chất lượng)
    let nq = q;
    if (buf.byteLength > FRAME_HIGH) nq = Math.max(Q_MIN, q - 0.05);
    else if (buf.byteLength < FRAME_LOW) nq = Math.min(Q_MAX, q + 0.05);
    set({ quality: Math.round(nq * 100) / 100, lastFrameKb: Math.round(buf.byteLength / 102.4) / 10 });
    if (!admitFrame(sent.reduce((a, s) => a + s.bytes, 0), 0, wire, budget())) return false;
    deliveredSeq = seq;
    bridge()?.broadcastFrame(buf);
    sent.push({ t, bytes: wire });
    framesThisSecond++;
    bytesThisSecond += wire;
    return true;
  }

  statsTimer = setInterval(() => {
    const stalled = src instanceof RemoteJpegFrameSource ? src.stall.stalled(performance.now()) : false;
    set({ fps: framesThisSecond, kbps: Math.round((bytesThisSecond * 8) / 1000), sourceStalled: stalled });
    // v1.8.8: mỗi 2 s xem máy nhận báo gì (fps / % mất gói) → chỉnh ngân sách
    sentHist = [...sentHist.slice(-2), framesThisSecond];
    if (++rateTick % 2 === 0) adjustRate();
    framesThisSecond = 0;
    bytesThisSecond = 0;
  }, 1000);
}

/** Tăng mỗi lần stopBroadcast → startBroadcast đang chờ (await) biết mình đã bị hủy. */
let generation = 0;

/**
 * Đảm bảo có card mạng hợp lệ để phát. Card đã lưu còn trên máy → giữ. Chưa chọn / card đã lưu không còn (đổi mạng,
 * DHCP cấp IP mới) → tự chọn card thuộc dải IP của phòng (hoặc card thật duy nhất) và lưu lại.
 * @return null nếu dùng được; chuỗi lỗi để hiện cho người dùng nếu không tự chọn được. Trình duyệt web (không có
 * window.labmaster) → null: bước chụp màn hình phía sau sẽ báo NOT_DESKTOP.
 */
async function ensureBroadcastNic(roomId: number): Promise<string | null> {
  const b = bridge();
  if (!b) return null;
  const saved = loadSettings().nicAddress;
  let nics: { name: string; address: string }[] = [];
  try {
    nics = await b.listNetworkInterfaces();
  } catch {
    return saved ? null : NO_NIC;
  }
  if (saved && nics.some((n) => n.address === saved)) return null;
  const room = useComputers.getState().rooms.find((r) => r.id === roomId);
  const pick = pickBroadcastNic(nics, room?.ipSubnet);
  if (pick) {
    saveSettings({ nicAddress: pick.address });
    return null;
  }
  return saved
    ? `Card mạng trình chiếu đã chọn (${saved}) không còn trên máy này – có thể máy vừa đổi mạng hoặc đổi IP. Vào Cài đặt → "Card mạng trình chiếu" và chọn lại card LAN của phòng máy.`
    : NO_NIC;
}
const NO_NIC = 'Chưa chọn card mạng trình chiếu và không tự nhận ra card LAN của phòng máy (máy có nhiều card mạng, không card nào thuộc dải IP của phòng). Vào Cài đặt → "Card mạng trình chiếu" và chọn card LAN của phòng máy.';

/**
 * Bắt đầu chiếu. `showcase` ≠ null → chiếu màn hình máy sinh viên đó (Server loại máy nguồn khỏi danh sách nhận,
 * máy nguồn vẫn dùng bình thường); null → màn hình giáo viên.
 */
export async function startBroadcast(roomId: number, targets: number[] | null = null, showcase: ShowcaseSource | null = null, capture: CaptureChoice | null = null) {
  if (get().phase !== 'idle') return;
  // Phải phát ra đúng card LAN của phòng máy (docs/06 Mục 1 bước 4) – máy có VMware/VPN mà để
  // hệ điều hành tự chọn thì gói Multicast có thể đi sai card và sinh viên không nhận được hình.
  const nicError = await ensureBroadcastNic(roomId);
  if (nicError) {
    set({ error: nicError });
    return;
  }
  if (get().phase !== 'idle') return; // bấm 2 lần trong lúc đang dò card mạng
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
  let cap: CaptureChoice | null = null;
  try {
    if (showcase) {
      if (!bridge()) throw new Error(NOT_DESKTOP);
      feed = await openRemoteFeed(showcase.sourceComputerId);
      src = feed.src;
    } else {
      const r = await captureScreen(capture);
      stream = r.stream;
      cap = r.capture;
      src = screenSource(stream, cap);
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
    await prepareSenders();
    if (cancelled()) throw new Error('cancelled');
    const r = await api.broadcastStart(roomId, tg, showcase?.sourceComputerId ?? null, senders);
    restStarted = true;
    if (cancelled()) throw new Error('cancelled');
    const nic = loadSettings().nicAddress;
    setRemote(await bridge()!.broadcastStart(nic, r.group, r.port, targetIps(tg, showcase?.sourceComputerId ?? null)));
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
      quality: 0.8,
      ...captureState(cap),
    });
    if (cap) lastCapture = cap;
    if (stream && cap) watchTrackEnded(stream, cap);
    startFrameLoop(src);
    startTargetSync();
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
        conflict: { ownerUsername: err.ownerUsername ?? 'khác', roomId: err.roomId ?? roomId, forRoom: roomId, forTargets: tg, forSource: showcase, forCapture: capture },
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
  let cap: CaptureChoice | null = null;
  try {
    if (next) {
      feed = await openRemoteFeed(next.sourceComputerId);
      src = feed.src;
    } else {
      // v1.11: về nguồn TEACHER đã chọn lần trước (cửa sổ đã đóng → màn hình chính)
      const r = await captureScreen(lastCapture).catch(() => captureScreen(null));
      stream = r.stream;
      cap = r.capture;
      src = screenSource(stream, cap);
    }
    const r = await api.broadcastStart(st.roomId, st.targets, next?.sourceComputerId ?? null, senders);
    if (get().phase !== 'live') throw new Error('cancelled');
    lastTargetKey = ''; // máy nguồn cũ trở thành máy nhận (và ngược lại) → lần đồng bộ kế tiếp gửi lại danh sách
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
    if (next) closePen(); // bút vẽ chỉ dùng khi chiếu màn hình giáo viên
    set({
      source: next ? 'STUDENT' : 'TEACHER',
      sourceComputerId: next?.sourceComputerId ?? null,
      sourceName: r.sourceComputerName ?? next?.sourceName ?? null,
      sourceStalled: false,
      stream,
      previewCanvas: feed?.src.canvas ?? null,
      dispatched: r.dispatched,
      paused: false,
      ...captureState(cap),
    });
    if (cap) lastCapture = cap;
    if (stream && cap) watchTrackEnded(stream, cap);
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
  set({ phase: 'idle', stream: null, ...IDLE_SOURCE, targets: null, startedAt: null, fps: 0, kbps: 0, skipped: 0, lastFrameKb: 0, paused: false, penOpen: false });
}

/** Người dùng đồng ý dừng bài giảng của giáo viên khác (force) rồi phát lại. */
export async function forceTakeOver() {
  const c = get().conflict;
  if (!c) return;
  set({ conflict: null });
  try {
    await api.broadcastStop(c.roomId, true);
    await startBroadcast(c.forRoom, c.forTargets, c.forSource, c.forCapture ?? null);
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
      // phải gửi lại địa chỉ máy này – không thì Server khởi động lại sẽ báo Agent payload không có senderHosts
      const r = await api.broadcastStart(roomId, targets, sourceComputerId, senders ?? (await prepareSenders()));
      if (r.group !== group || r.port !== port) {
        setRemote(await bridge()!.broadcastStart(loadSettings().nicAddress, r.group, r.port, targetIps(targets, sourceComputerId)));
        set({ group: r.group, port: r.port });
      }
    } catch (e) {
      if (apiError(e).status === 409) void stopBroadcast(false);
      // lỗi mạng/5xx/400 tạm thời → thử lại ở lần kết nối sau
    }
  });
  const offQuit = bridge()?.onBeforeQuit(() => void stopBroadcast(true));
  // v1.11: thanh công cụ bút vẽ bấm "Đóng" → cập nhật nút Bút vẽ
  const offPen = bridge()?.onOverlayClosed?.(() => set({ penOpen: false }));
  const offLogout = onBeforeLogout(() => {
    void stopBroadcast(true);
    set({ serverActive: null, conflict: null, error: null });
  });
  return () => {
    unsub();
    offConn();
    offQuit?.();
    offPen?.();
    offLogout();
  };
}
