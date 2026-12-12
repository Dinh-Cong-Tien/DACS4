import { AlertTriangle, AppWindow, Cast, CheckCircle2, Monitor, Pause, PenLine, Play, Radio, RefreshCw, Square } from 'lucide-react';
import type { Computer } from '../api/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { receptionSummary } from '../lib/broadcastRx';
import { loadRememberedSource, preselectSource, rememberSource, screenLabel, toChoice, type CaptureChoice, type CaptureKind, type CaptureSource } from '../lib/captureSources';
import { fmtCountdown } from '../lib/format';
import {
  dismissBroadcastNotice,
  forceTakeOver,
  penAvailable,
  setBroadcastPaused,
  togglePen,
  switchBroadcastSource,
  startBroadcast,
  stopBroadcast,
  useBroadcast,
} from '../store/broadcastStore';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';
import { Button, ConfirmDialog, Modal, Segmented, cx } from './ui';

/** Hộp xác nhận trước khi chiếu – nói rõ máy sinh viên sẽ bị khóa thao tác. */
function StartConfirm({ open, count, onCancel, onConfirm }: { open: boolean; count: number | null; onCancel: () => void; onConfirm: () => void }) {
  const t = useTerms();
  const who = count == null ? 'Mọi máy đang trực tuyến trong phòng' : <><b>{count}</b> máy đã chọn</>;
  return (
    <ConfirmDialog
      open={open}
      title={count == null ? `Trình chiếu màn hình ${t.manager} tới cả phòng?` : `Trình chiếu màn hình ${t.manager} tới ${count} máy?`}
      confirmText="Bắt đầu trình chiếu"
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      {who} sẽ chuyển sang <b>màn hình của bạn</b> để {t.user} xem bạn thao tác, đồng thời <b>bị khóa</b>: {t.user} không thoát
      được bằng bất kỳ phím nào (Alt+Tab, Windows, Alt+F4, Ctrl+Shift+Esc…) cho tới khi bạn bấm <b>Dừng trình chiếu</b>. Nếu máy chủ mất
      kết nối quá 15 giây, các máy tự mở khóa để an toàn.
    </ConfirmDialog>
  );
}

/**
 * v1.11 (docs/06 Mục 9.2): hộp chọn nguồn trình chiếu – tab Toàn màn hình (mỗi màn hình 1 ô) / Cửa sổ (lưới ảnh thu nhỏ,
 * Làm mới). Nhớ lựa chọn gần nhất theo tên. App chạy trong trình duyệt / bản cũ không có IPC → hộp xác nhận như trước.
 */
function SourcePicker({ open, count, onCancel, onConfirm }: { open: boolean; count: number | null; onCancel: () => void; onConfirm: (c: CaptureChoice | null) => void }) {
  const t = useTerms();
  const canList = !!window.labmaster?.listCaptureSources;
  const [sources, setSources] = useState<CaptureSource[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<CaptureKind>('screen');
  const [sel, setSel] = useState<string | null>(null);
  const firstLoad = useRef(true);

  const load = useCallback(async () => {
    const b = window.labmaster;
    if (!b?.listCaptureSources) return;
    setLoading(true);
    setError(null);
    try {
      const list = await b.listCaptureSources();
      setSources(list);
      const pre = preselectSource(list, loadRememberedSource());
      setSel((cur) => (cur && list.some((s) => s.id === cur) ? cur : pre?.id ?? null));
      if (pre && firstLoad.current) setTab(pre.kind);
      firstLoad.current = false;
    } catch (e) {
      setError((e as Error).message || 'Không lấy được danh sách màn hình / cửa sổ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    firstLoad.current = true;
    setSources(null);
    setSel(null);
    void load();
  }, [open, load]);

  if (!canList) return <StartConfirm open={open} count={count} onCancel={onCancel} onConfirm={() => onConfirm(null)} />;

  const screens = (sources ?? []).filter((s) => s.kind === 'screen');
  const windows = (sources ?? []).filter((s) => s.kind === 'window');
  const shown = tab === 'screen' ? screens : windows;
  const chosen = (sources ?? []).find((s) => s.id === sel) ?? null;
  const confirm = (s: CaptureSource | null = chosen) => {
    if (!s) return;
    rememberSource({ kind: s.kind, name: s.name });
    onConfirm(toChoice(s));
  };

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={count == null ? 'Trình chiếu tới cả phòng' : `Trình chiếu tới ${count} máy đã chọn`}
      subtitle="Chọn màn hình hoặc cửa sổ muốn chiếu"
      icon={<Cast />}
      width="max-w-3xl"
      footer={
        <>
          <Button onClick={onCancel}>Hủy</Button>
          <Button variant="primary" icon={<Cast className="h-4 w-4" />} disabled={!chosen} onClick={() => confirm()}>
            Bắt đầu trình chiếu
          </Button>
        </>
      }
    >
      <div className="mb-3 flex items-center gap-2">
        <Segmented
          label="Loại nguồn trình chiếu"
          value={tab}
          onChange={setTab}
          items={[
            { key: 'screen', label: 'Toàn màn hình', icon: <Monitor />, count: sources ? screens.length : undefined },
            { key: 'window', label: 'Cửa sổ', icon: <AppWindow />, count: sources ? windows.length : undefined },
          ]}
        />
        <Button size="sm" className="ml-auto" icon={<RefreshCw className={cx('h-3.5 w-3.5', loading && 'animate-spin')} />} disabled={loading} onClick={() => void load()}>
          Làm mới
        </Button>
      </div>
      {error ? (
        <div className="rounded-lg bg-crit/[0.08] px-3 py-2 text-sm text-crit">{error}</div>
      ) : !sources ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="skeleton aspect-video rounded-lg" />
          ))}
        </div>
      ) : !shown.length ? (
        <div className="rounded-lg border border-dashed border-line px-4 py-10 text-center text-sm text-muted">
          {tab === 'window' ? 'Không có cửa sổ nào để chiếu. Mở ứng dụng cần chiếu (PowerPoint, trình duyệt…) rồi bấm Làm mới.' : 'Không tìm thấy màn hình.'}
        </div>
      ) : (
        <ul className="grid max-h-[46vh] grid-cols-2 gap-3 overflow-y-auto p-0.5 sm:grid-cols-3" role="listbox" aria-label={tab === 'screen' ? 'Màn hình' : 'Cửa sổ'}>
          {shown.map((s, i) => {
            const active = s.id === sel;
            const name = s.kind === 'screen' ? screenLabel(i, screens.length) : s.name;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => setSel(s.id)}
                  onDoubleClick={() => confirm(s)}
                  title={s.name}
                  className={cx(
                    'w-full overflow-hidden rounded-lg border bg-surface2 text-left transition',
                    active ? 'border-accent ring-2 ring-accent/50' : 'border-line hover:border-line-strong',
                  )}
                >
                  <span className="block aspect-video bg-black">
                    {s.thumbnail ? <img src={s.thumbnail} alt="" className="h-full w-full object-contain" draggable={false} /> : <Monitor className="m-auto h-full w-8 text-muted" />}
                  </span>
                  <span className={cx('block truncate px-2.5 py-1.5 text-xs font-medium', active ? 'text-accent' : 'text-ink/90')}>{name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs leading-relaxed text-muted [&_b]:text-ink">
        {count == null ? 'Mọi máy đang trực tuyến trong phòng' : <><b>{count}</b> máy đã chọn</>} sẽ chuyển sang hình bạn chọn và <b>bị khóa thao tác</b> cho tới khi
        bạn bấm <b>Dừng trình chiếu</b> (máy chủ mất kết nối quá 15 giây → các máy tự mở khóa). {tab === 'window' ? <>Chiếu cửa sổ: {t.user} chỉ thấy cửa sổ đó (kể cả khi bị che); <b>Bút vẽ</b> chỉ dùng khi chiếu toàn màn hình.</> : <>Khi đang chiếu có thể bật <b>Bút vẽ</b> để khoanh, gạch chân trên màn hình.</>}
      </p>
    </Modal>
  );
}

function StopButton({ size }: { size?: 'sm' }) {
  const t = useTerms();
  const phase = useBroadcast((s) => s.phase);
  const source = useBroadcast((s) => s.source);
  const sourceName = useBroadcast((s) => s.sourceName);
  const [confirmStop, setConfirmStop] = useState(false);
  return (
    <>
      <Button
        size={size}
        variant="danger"
        icon={<Square className={size ? 'h-3 w-3 fill-current' : 'h-3.5 w-3.5 fill-current'} />}
        loading={phase === 'stopping'}
        onClick={() => setConfirmStop(true)}
      >
        Dừng trình chiếu
      </Button>
      <ConfirmDialog
        open={confirmStop}
        title={source === 'STUDENT' ? `Dừng trình chiếu màn hình ${sourceName ?? ''}?` : 'Dừng trình chiếu?'}
        confirmText="Dừng trình chiếu"
        danger
        onCancel={() => setConfirmStop(false)}
        onConfirm={() => {
          setConfirmStop(false);
          void stopBroadcast(true);
        }}
      >
        Các máy {t.user} trở về <b>màn hình của chính mình</b> và được <b>mở khóa thao tác</b> trong khoảng 1 giây.
      </ConfirmDialog>
    </>
  );
}

/** Nút "Trình chiếu" (cả phòng) đặt trên header trang Giám sát. */
export function BroadcastButton() {
  const t = useTerms();
  const phase = useBroadcast((s) => s.phase);
  const roomId = useComputers((s) => s.roomId);
  const [confirmStart, setConfirmStart] = useState(false);

  if (phase === 'live' || phase === 'stopping') return <StopButton />;
  return (
    <>
      <Button
        variant="primary"
        icon={<Cast className="h-4 w-4" />}
        loading={phase === 'starting'}
        disabled={roomId == null}
        title={roomId == null ? 'Chọn phòng máy trước khi trình chiếu' : `Chuyển màn hình mọi máy ${t.user} trong phòng sang màn hình của bạn`}
        onClick={() => roomId != null && setConfirmStart(true)}
      >
        Trình chiếu
      </Button>
      <SourcePicker
        open={confirmStart}
        count={null}
        onCancel={() => setConfirmStart(false)}
        onConfirm={(capture) => {
          setConfirmStart(false);
          if (roomId != null) void startBroadcast(roomId, null, null, capture);
        }}
      />
    </>
  );
}

/** v1.6: nút trên thanh "Đã chọn N máy" – chỉ chiếu màn hình giảng viên cho các máy đang chọn. */
/** `open`/`onOpenChange` + `hideButton`: mở hộp chọn nguồn từ chỗ khác (menu "Thêm" của thanh hàng loạt). */
export function BroadcastSelectedButton({
  computerIds,
  onStarted,
  open,
  onOpenChange,
  hideButton,
}: {
  computerIds: number[];
  onStarted?: () => void;
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
  hideButton?: boolean;
}) {
  const phase = useBroadcast((s) => s.phase);
  const roomId = useComputers((s) => s.roomId);
  const [own, setOwn] = useState(false);
  const confirmStart = open ?? own;
  const setConfirmStart = onOpenChange ?? setOwn;
  const busy = phase !== 'idle';
  return (
    <>
      {!hideButton && <Button
        size="sm"
        variant="primary"
        icon={<Cast className="h-3.5 w-3.5" />}
        loading={phase === 'starting'}
        disabled={busy || roomId == null || computerIds.length === 0}
        title={busy ? 'Đang trình chiếu – dừng phiên hiện tại trước khi trình chiếu cho nhóm máy khác' : `Chuyển màn hình ${computerIds.length} máy đã chọn sang màn hình của bạn`}
        onClick={() => setConfirmStart(true)}
      >
        Trình chiếu · {computerIds.length}
      </Button>}
      <SourcePicker
        open={confirmStart}
        count={computerIds.length}
        onCancel={() => setConfirmStart(false)}
        onConfirm={(capture) => {
          setConfirmStart(false);
          if (roomId != null) {
            void startBroadcast(roomId, computerIds, null, capture);
            onStarted?.();
          }
        }}
      />
    </>
  );
}

function Preview({ stream, canvas }: { stream: MediaStream | null; canvas: HTMLCanvasElement | null }) {
  const ref = useRef<HTMLVideoElement>(null);
  const cref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  // Nguồn STUDENT: sao chép canvas 1920×1080 của pipeline xuống ô nhỏ 2 lần/giây (rẻ, không decode lại JPEG).
  useEffect(() => {
    if (!canvas) return;
    const draw = () => {
      const c = cref.current;
      const ctx = c?.getContext('2d');
      if (c && ctx) ctx.drawImage(canvas, 0, 0, c.width, c.height);
    };
    draw();
    const t = setInterval(draw, 500);
    return () => clearInterval(t);
  }, [canvas]);
  if (canvas) return <canvas ref={cref} width={112} height={63} className="h-8 w-14 rounded-md bg-black ring-1 ring-crit/40" />;
  if (!stream) return <div className="h-8 w-14 rounded-md bg-black/40 ring-1 ring-crit/30" />;
  return <video ref={ref} autoPlay muted className="h-8 w-14 rounded-md bg-black object-cover ring-1 ring-crit/40" />;
}

/** v1.6 F1: máy có thể chiếu cho cả lớp (đang trực tuyến, không thi, không khóa). */
export const canShowcase = (c: Pick<Computer, 'status'>) => c.status === 'ONLINE';

/**
 * v1.6 F1: hộp xác nhận "Trình chiếu màn hình máy này" – mở từ RemoteDesktopModal, menu "…" của thẻ máy, ô sơ đồ.
 * Chiếu cho cả phòng (trừ chính máy nguồn – Server tự loại).
 */
export function ShowcaseDialog({ computer, onClose, onStarted }: { computer: Pick<Computer, 'id' | 'computerName' | 'roomId'> | null; onClose: () => void; onStarted?: () => void }) {
  const t = useTerms();
  const roomId = useComputers((s) => s.roomId);
  const phase = useBroadcast((s) => s.phase);
  const liveRoom = useBroadcast((s) => s.roomId);
  const liveSourceId = useBroadcast((s) => s.sourceComputerId);
  const name = computer?.computerName ?? '';
  const room = computer?.roomId ?? roomId;
  // v1.7: đang chiếu cùng phòng → đổi nguồn tại chỗ, không phải dừng rồi bắt đầu lại
  if (computer && phase === 'live' && liveRoom === room && liveSourceId !== computer.id) {
    return (
      <ConfirmDialog
        open
        title={`Chuyển nguồn trình chiếu sang ${name}?`}
        confirmText="Chuyển nguồn"
        onCancel={onClose}
        onConfirm={() => {
          onClose();
          void switchBroadcastSource({ sourceComputerId: computer.id, sourceName: computer.computerName });
          onStarted?.();
        }}
      >
        Các máy đang xem sẽ chuyển ngay sang <b>màn hình của {name}</b> mà không bị gián đoạn phiên trình chiếu. Máy nguồn cũ (nếu có) trở lại
        nhận hình như các máy khác.
      </ConfirmDialog>
    );
  }
  if (computer && phase !== 'idle') {
    return (
      <Modal
        open
        onClose={onClose}
        title="Đang có phiên trình chiếu"
        icon={<Cast />}
        tone="warn"
        width="max-w-md"
        footer={<Button onClick={onClose}>Đóng</Button>}
      >
        <p className="text-sm leading-relaxed text-muted [&_b]:text-ink">
          Hãy bấm <b>Dừng trình chiếu</b> trên thanh trình chiếu phía trên trước khi trình chiếu màn hình <b className="font-mono">{name}</b>.
        </p>
      </Modal>
    );
  }
  return (
    <ConfirmDialog
      open={!!computer}
      title={`Trình chiếu màn hình ${name} tới cả phòng?`}
      confirmText="Bắt đầu trình chiếu"
      onCancel={onClose}
      onConfirm={() => {
        onClose();
        if (!computer || room == null) return;
        void startBroadcast(room, null, { sourceComputerId: computer.id, sourceName: computer.computerName });
        onStarted?.();
      }}
    >
      Các máy khác trong phòng sẽ chuyển sang <b>màn hình của {name}</b> và <b>bị khóa thao tác</b> cho tới khi bạn bấm <b>Dừng trình chiếu</b>.{' '}
      <b>{name}</b> vẫn dùng bình thường ({t.user} thấy nhãn “Màn hình của bạn đang được chiếu cho cả phòng”).
    </ConfirmDialog>
  );
}

function Stat({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className="num hidden items-center rounded-md bg-surface/60 px-2 py-0.5 text-2xs text-ink/80 ring-1 ring-inset ring-line lg:inline-flex">
      {children}
    </span>
  );
}

/** Thanh trạng thái toàn cục khi đang phát + các hộp thoại lỗi/xung đột. */
export function BroadcastControl() {
  const tm = useTerms();
  const b = useBroadcast();
  const rooms = useComputers((s) => s.rooms);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (b.phase !== 'live') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [b.phase]);

  const student = b.source === 'STUDENT';
  const sourceOffline = useComputers((s) => (b.sourceComputerId != null ? s.computers[b.sourceComputerId]?.status === 'OFFLINE' : false));
  const roomName = (id: number | null) => rooms.find((r) => r.id === id)?.roomName ?? `phòng ${id}`;

  return (
    <>
      {b.phase === 'live' && (
        <div className="flex h-10 shrink-0 items-center gap-3 border-b border-crit/30 bg-crit/[0.1] px-5 text-xs lg:px-7">
          <Preview stream={b.stream} canvas={b.previewCanvas} />
          <span className="flex items-center gap-2 font-semibold text-crit">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-crit opacity-70" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-crit" />
            </span>
            {student ? (
              <span className="normal-case tracking-normal">
                Đang trình chiếu màn hình <b className="font-mono">{b.sourceName}</b>
              </span>
            ) : b.captureKind === 'window' ? (
              <span className="normal-case tracking-normal">
                Đang trình chiếu cửa sổ <b className="inline-block max-w-[220px] truncate align-bottom">“{b.captureName}”</b>
              </span>
            ) : (
              `Đang trình chiếu màn hình ${tm.manager}`
            )}
          </span>
          <span className="font-medium text-ink/85">
            {roomName(b.roomId)} · {b.targets ? `${b.targets.length} máy đã chọn` : student ? `${b.dispatched} máy` : 'cả phòng'}
          </span>
          {student && (sourceOffline || b.sourceStalled) && (
            <span className="flex items-center gap-1.5 rounded-md bg-warn/[0.14] px-2 py-0.5 font-semibold text-warn" role="status">
              <AlertTriangle className="h-3.5 w-3.5" />
              {sourceOffline ? `${b.sourceName} mất kết nối – các máy giữ hình cuối, đang chờ hình…` : `Đang chờ hình từ ${b.sourceName}…`}
            </span>
          )}
          <span className="num rounded-md bg-crit/[0.14] px-2 py-0.5 font-semibold text-crit">{fmtCountdown((now - (b.startedAt ?? now)) / 1000)}</span>
          <Stat
            title={`Chất lượng truyền: ${b.fps} khung hình/giây · ${(b.kbps / 1000).toFixed(2)} Mbps · JPEG q=${b.quality.toFixed(2)}, ${b.lastFrameKb} KB/khung · bỏ ${b.skipped} khung hình tĩnh · Multicast ${b.group}:${b.port} · ${b.dispatched} máy nhận lệnh`}
          >
            {b.fps} fps · {(b.kbps / 1000).toFixed(1)} Mbps
          </Stat>
          <ReceptionStat />
          {student && (
            <Button size="sm" variant="secondary" icon={<Cast className="h-3.5 w-3.5" />} onClick={() => void switchBroadcastSource(null)} title="Chuyển sang trình chiếu màn hình của bạn mà không dừng phiên">
              Chiếu màn hình của tôi
            </Button>
          )}
          {b.paused && (
            <span className="flex items-center gap-1.5 rounded-md bg-warn/[0.14] px-2 py-0.5 font-semibold text-warn" role="status">
              <Pause className="h-3.5 w-3.5" /> Đã tạm dừng hình – {tm.user} thấy khung hình cuối
            </span>
          )}
          <span className="ml-auto" />
          {!student && <PenButton />}
          <Button
            size="sm"
            variant={b.paused ? 'primary' : 'secondary'}
            icon={b.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            onClick={() => setBroadcastPaused(!b.paused)}
            title={b.paused ? 'Tiếp tục phát hình trực tiếp' : `Giữ nguyên khung hình hiện tại trên máy ${tm.user} để bạn thao tác riêng (${tm.user} vẫn bị khóa)`}
          >
            {b.paused ? 'Tiếp tục' : 'Tạm dừng hình'}
          </Button>
          <StopButton size="sm" />
        </div>
      )}
      {b.phase !== 'live' && b.serverActive && (
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-info/25 bg-info/[0.07] px-5 text-xs text-muted lg:px-8">
          <Radio className="h-3.5 w-3.5 text-crit" />
          {tm.Manager} <b className="font-semibold text-ink">{b.serverActive.ownerUsername}</b> đang trình chiếu{' '}
          {b.serverActive.source === 'STUDENT' ? (
            <>
              màn hình máy <b className="font-mono text-ink">{b.serverActive.sourceComputerName}</b>
            </>
          ) : (
            `màn hình ${tm.manager}`
          )}{' '}
          ở {roomName(b.serverActive.roomId)}.
        </div>
      )}

      <ConfirmDialog
        open={!!b.conflict}
        title="Đang có phiên trình chiếu khác"
        confirmText="Dừng phiên đó và trình chiếu"
        danger
        onCancel={dismissBroadcastNotice}
        onConfirm={() => void forceTakeOver()}
      >
        {tm.Manager} <b>{b.conflict?.ownerUsername}</b> đang trình chiếu ở <b>{roomName(b.conflict?.roomId ?? null)}</b>.
        Cả hệ thống chỉ có một kênh Multicast nên không thể trình chiếu đồng thời. Dừng phiên đó để bắt đầu{' '}
        {b.conflict?.forSource ? `trình chiếu màn hình ${b.conflict.forSource.sourceName}` : 'trình chiếu màn hình của bạn'}?
      </ConfirmDialog>

      <Modal
        open={!!b.error}
        onClose={dismissBroadcastNotice}
        title="Không thể bắt đầu trình chiếu"
        icon={<Cast />}
        tone="crit"
        width="max-w-md"
        footer={<Button onClick={dismissBroadcastNotice}>Đóng</Button>}
      >
        <p className="text-sm text-ink/90">{b.error}</p>
        <p className="mt-2 text-xs text-muted">Các máy {tm.user} chưa nhận lệnh chuyển màn hình.</p>
      </Modal>
    </>
  );
}

/** v1.11 (docs/06 Mục 9.3): bật / tắt lớp bút vẽ – chỉ khi chiếu toàn màn hình. */
function PenButton() {
  const b = useBroadcast();
  if (!window.labmaster?.overlayOpen) return null;
  const ok = penAvailable(b);
  const hint = b.captureKind === 'window' ? 'Bút vẽ dùng khi trình chiếu toàn màn hình' : b.penOpen ? 'Tắt bút vẽ (xóa mọi nét)' : 'Vẽ, khoanh, gạch chân trực tiếp trên màn hình đang chiếu – thanh công cụ bút không hiện trên máy nhận';
  return (
    <span title={hint}>
      <Button size="sm" variant={b.penOpen ? 'primary' : 'secondary'} icon={<PenLine className="h-3.5 w-3.5" />} disabled={!ok && !b.penOpen} onClick={() => void togglePen()} aria-pressed={b.penOpen}>
        {b.penOpen ? 'Tắt bút vẽ' : 'Bút vẽ'}
      </Button>
    </span>
  );
}

/**
 * v1.7: "Nhận hình 25/28" – các máy đang được chiếu tự báo có nhận được hình Multicast không (METRICS_REPORT.broadcast).
 * Rê chuột → danh sách máy không nhận được / nhận chập chờn kèm nguyên nhân thường gặp.
 */
function ReceptionStat() {
  const b = useBroadcast();
  const computers = useComputers((s) => s.computers);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(t);
  }, []);
  const r = receptionSummary(Object.values(computers), b.targets, b.sourceComputerId, now);
  if (!r.total) return null;
  const bad = r.noSignal.length + r.degraded.length;
  const names = (l: Computer[]) => l.map((c) => c.computerName).join(', ');
  const title = [
    `${r.ok}/${r.total} máy nhận hình tốt`,
    r.noSignal.length ? `Không nhận được hình: ${names(r.noSignal)} – kiểm tra card mạng / tường lửa UDP 5005 / Wi-Fi chặn Multicast` : '',
    r.degraded.length ? `Mất nhiều gói: ${names(r.degraded)}` : '',
    r.unknown ? `${r.unknown} máy chưa báo (Agent cũ hoặc vừa vào)` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <span
      className={cx('num flex items-center gap-1.5 rounded-md px-2 py-0.5 font-semibold', bad ? 'bg-warn/[0.14] text-warn' : 'bg-ok/[0.12] text-ok')}
      title={title}
      role="status"
    >
      {bad ? <AlertTriangle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
      Nhận hình {r.ok}/{r.total}
      {r.noSignal.length > 0 && <span className="font-normal">· {r.noSignal.length} máy không có hình</span>}
    </span>
  );
}
