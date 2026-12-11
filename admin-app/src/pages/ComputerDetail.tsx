// Trang chi tiết máy trạm (v1.3, docs/06 Mục 6.6): thông tin, chỉ số realtime, biểu đồ lịch sử,
// cảnh báo tài nguyên và lịch sử lệnh của 1 máy.
import {
  AlertTriangle,
  AppWindow,
  ArrowLeft,
  Bell,
  Clock3,
  Cpu,
  FileUp,
  HardDrive,
  History,
  Info,
  LineChart,
  ListTree,
  Lock,
  LogOut,
  MemoryStick,
  MessageSquareText,
  MonitorOff,
  MonitorPlay,
  Power,
  RefreshCw,
  RotateCcw,
  Unlock,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import { apiError, errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type {
  AlertRule,
  CommandHistoryEntry,
  CommandType,
  Computer,
  MetricRange,
  MetricsEvent,
  ResourceAlert,
  ResourceAlertEvent,
  StatusEvent,
} from '../api/types';
import { AlertTable } from '../components/AlertTable';
import { openLaunch, openSendFile } from '../components/ClassroomActionDialogs';
import { CommandDialog, MessageDialog, wakeComputers } from '../components/CommandDialogs';
import { CommandHistoryTable } from '../components/CommandHistoryTable';
import { ComputerTimelineTab } from '../components/ComputerTimeline';
import { MetricChart } from '../components/MetricChart';
import { ProcessModal } from '../components/ProcessModal';
import { RemoteDesktopModal } from '../components/RemoteDesktopModal';
import { StatusPill } from '../components/StatusPill';
import { Badge, Button, Callout, Card, Empty, ErrorState, Loading, Page, PageHeader, ProgressBar, Segmented, Tabs, cx, usageTone } from '../components/ui';
import { applyAlertEvent } from '../lib/alerts';
import { appendSample, parseTime, RANGE_SPEC, seriesStats, toChartPoints, type ChartPoint, type SeriesKey } from '../lib/chart';
import { fmtAgo, fmtDateTime, fmtGb } from '../lib/format';
import { createLatest } from '../lib/latest';
import { useAlerts } from '../store/alertStore';
import { isAdmin, useAuth } from '../store/authStore';
import { mergeMetrics, useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';

type Tab = 'perf' | 'timeline' | 'alerts' | 'history';
const RANGES: MetricRange[] = ['1h', '6h', '24h', '7d'];

type Lookup = { kind: 'found'; computer: Computer } | { kind: 'missing' };

/**
 * GET /computers/{id} (v1.3). 404 NOT_FOUND → máy không tồn tại. Server cũ chưa có endpoint này
 * (Spring trả 405 vì đã có DELETE cùng đường dẫn) → dò qua danh sách máy của các phòng.
 */
async function lookupComputer(id: number): Promise<Lookup> {
  try {
    return { kind: 'found', computer: await api.computer(id) };
  } catch (e) {
    const err = apiError(e);
    if (err.status === 404 && err.error === 'NOT_FOUND') return { kind: 'missing' };
    if (err.status !== 404 && err.status !== 405) throw e;
  }
  const st = useComputers.getState();
  const rooms = st.rooms.length ? st.rooms : await api.rooms();
  for (const r of rooms) {
    const hit = (await api.computers(r.id)).find((c) => c.id === id);
    if (hit) return { kind: 'found', computer: { ...hit, roomId: hit.roomId ?? r.id } };
  }
  return { kind: 'missing' };
}

/** Đổi máy (/computers/1 → /computers/2) = dựng lại trang từ đầu: không giữ số liệu, tab, biểu đồ của máy trước. */
export default function ComputerDetailRoute() {
  const raw = useParams().id ?? '';
  const id = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isFinite(id)) return <NotFound />;
  return <ComputerDetail key={id} id={id} />;
}

function ComputerDetail({ id }: { id: number }) {
  const tm = useTerms();
  const admin = isAdmin(useAuth((s) => s.user));
  const rooms = useComputers((s) => s.rooms);
  const flashing = useAlerts((s) => !!s.flashing[id]);

  const [comp, setComp] = useState<Computer | null>(() => useComputers.getState().computers[id] ?? null);
  const [notFound, setNotFound] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('perf');

  const [range, setRange] = useState<MetricRange>('1h');
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const [points, setPoints] = useState<ChartPoint[] | null>(null);
  const [bucket, setBucket] = useState(RANGE_SPEC['1h'].bucketSeconds);
  const [now, setNow] = useState(Date.now());
  const [chartErr, setChartErr] = useState<string | null>(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [rules, setRules] = useState<AlertRule[]>([]);

  const [alerts, setAlerts] = useState<ResourceAlert[] | null>(null);
  const [alertsErr, setAlertsErr] = useState<string | null>(null);
  const [history, setHistory] = useState<CommandHistoryEntry[] | null>(null);
  const [historyErr, setHistoryErr] = useState<string | null>(null);

  const [remote, setRemote] = useState(false);
  const [procs, setProcs] = useState(false);
  const [cmd, setCmd] = useState<CommandType | null>(null);
  const [msg, setMsg] = useState(false);
  const [waking, setWaking] = useState(false);

  // Mỗi loại dữ liệu 1 bộ "chỉ nhận phản hồi mới nhất": đổi khoảng 1h → 7d → 1h nhanh không bị phản hồi cũ đè.
  const seq = useMemo(() => ({ comp: createLatest(), metrics: createLatest(), alerts: createLatest(), history: createLatest() }), []);
  useEffect(() => () => Object.values(seq).forEach((l) => l.cancel()), [seq]);

  // ---- Thông tin máy ----
  const loadComputer = useCallback(
    () =>
      seq.comp.run(
        () => lookupComputer(id),
        (r) => {
          setLoadErr(null);
          if (r.kind === 'missing') {
            setNotFound(true);
            return;
          }
          setNotFound(false);
          // Máy thuộc phòng đang xem: store (đã gom realtime) mới hơn snapshot REST về trạng thái / chỉ số.
          const live = useComputers.getState().computers[id];
          setComp(live ? { ...r.computer, status: live.status, latestMetrics: live.latestMetrics, lastHeartbeat: live.lastHeartbeat } : r.computer);
        },
        (e) => setLoadErr(errorMessage(e)),
      ),
    [id, seq],
  );

  // Máy thuộc phòng đang xem: lấy trạng thái mới nhất từ store; giữ các trường store không có (MAC, specs, phiên bản Agent).
  const fromStore = useComputers((s) => s.computers[id]);
  useEffect(() => {
    if (fromStore)
      setComp((c) => ({
        ...fromStore,
        roomId: fromStore.roomId ?? c?.roomId,
        agentVersion: fromStore.agentVersion ?? c?.agentVersion,
        macAddress: fromStore.macAddress || c?.macAddress || '',
        specs: fromStore.specs ?? c?.specs ?? null,
      }));
  }, [fromStore]);

  // ---- Lịch sử chỉ số ----
  const loadMetrics = useCallback(
    (r: MetricRange) => {
      setChartLoading(true);
      return seq.metrics.run(
        () => api.metricHistory(id, r),
        (h) => {
          setPoints(toChartPoints(h.points));
          setBucket(h.bucketSeconds || RANGE_SPEC[r].bucketSeconds);
          setNow(Date.now());
          setChartErr(null);
          setChartLoading(false);
        },
        (e) => {
          setChartErr(errorMessage(e));
          setPoints((p) => p ?? []);
          setChartLoading(false);
        },
      );
    },
    [id, seq],
  );

  const loadAlerts = useCallback(
    () =>
      seq.alerts.run(
        () => api.alerts({ status: 'ALL', computerId: id, limit: 50 }),
        (l) => {
          setAlerts(l);
          setAlertsErr(null);
        },
        (e) => setAlertsErr(errorMessage(e)),
      ),
    [id, seq],
  );
  const loadHistory = useCallback(
    () =>
      seq.history.run(
        () => api.commandHistory({ computerId: id, limit: 100 }),
        (l) => {
          setHistory(l);
          setHistoryErr(null);
        },
        (e) => setHistoryErr(errorMessage(e)),
      ),
    [id, seq],
  );

  // Thông tin, cảnh báo, lịch sử lệnh: tải lần đầu + mỗi lần STOMP kết nối lại.
  useEffect(() => {
    const all = () => {
      void loadComputer();
      void loadAlerts();
      void loadHistory();
    };
    const off = realtime.onConnected(all);
    if (!realtime.isConnected) all();
    return off;
  }, [loadComputer, loadAlerts, loadHistory]);

  // Biểu đồ: tải khi đổi khoảng thời gian + khi kết nối lại (không kéo theo 3 request ở trên).
  useEffect(() => {
    setPoints(null);
    setChartErr(null);
    const load = () => void loadMetrics(range);
    const off = realtime.onConnected(load);
    if (!realtime.isConnected) load();
    return off;
  }, [range, loadMetrics]);

  useEffect(() => {
    api
      .alertRules()
      .then(setRules)
      .catch(() => {
        /* không lấy được ngưỡng → chỉ không vẽ đường ngưỡng */
      });
  }, []);

  // ---- Realtime: trạng thái, chỉ số (thêm điểm vào biểu đồ 1 giờ), cảnh báo ----
  useEffect(() => {
    const u1 = realtime.subscribe('/topic/computers/metrics', (e: MetricsEvent) => {
      if (e.computerId !== id) return;
      setComp((c) => (c ? mergeMetrics(c, e) : c));
      if (rangeRef.current !== '1h') return;
      const t = parseTime(e.timestamp);
      const ms = Number.isFinite(t) ? t : Date.now();
      const { bucketSeconds, ms: windowMs } = RANGE_SPEC['1h'];
      setPoints((p) => (p ? appendSample(p, { ms, cpu: e.cpuPercent, ram: e.ramPercent, disk: e.diskPercent }, bucketSeconds, windowMs) : p));
      setNow(Date.now());
    });
    const u2 = realtime.subscribe('/topic/computers/status', (e: StatusEvent) => {
      if (e.computerId !== id) return;
      setComp((c) =>
        c
          ? {
              ...c,
              roomId: e.roomId ?? c.roomId,
              status: e.status,
              ipAddress: e.ipAddress || c.ipAddress,
              latestMetrics: e.status === 'OFFLINE' ? null : c.latestMetrics,
              lastHeartbeat: e.status === 'OFFLINE' ? c.lastHeartbeat : e.timestamp,
            }
          : c,
      );
      // Khóa / mở khóa / bật máy làm đổi trạng thái → cập nhật tab lịch sử lệnh.
      void loadHistory();
    });
    const u3 = realtime.subscribe('/topic/alerts', (e: ResourceAlertEvent) =>
      setAlerts((l) => (l ? applyAlertEvent(l, e, { status: 'ALL', computerId: id }) : l)),
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, [id, loadHistory]);

  // Cửa sổ thời gian trượt theo đồng hồ (kể cả khi máy tắt và không còn điểm mới).
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const spec = RANGE_SPEC[range];
  const thresholds = useMemo(() => {
    const t: Partial<Record<SeriesKey, number>> = {};
    for (const r of rules) if (r.enabled) t[r.metric === 'CPU' ? 'cpu' : r.metric === 'RAM' ? 'ram' : 'disk'] = r.thresholdPercent;
    return t;
  }, [rules]);
  const openAlerts = alerts?.filter((a) => a.status === 'OPEN').length ?? 0;

  if (notFound) return <NotFound />;
  if (!comp)
    return (
      <Page>
        {loadErr ? (
          <div className="card">
            <ErrorState title="Không tải được thông tin máy" message={loadErr} onRetry={() => void loadComputer()} />
          </div>
        ) : (
          <Loading text="Đang tải thông tin máy..." />
        )}
      </Page>
    );

  const offline = comp.status === 'OFFLINE';
  const inExam = comp.status === 'IN_EXAM';
  const locked = comp.status === 'LOCKED';
  const room = rooms.find((r) => r.id === comp.roomId);
  const m = comp.latestMetrics;
  const stats = points ?? [];

  return (
    <Page>
      <PageHeader
        crumbs={
          <Link to="/monitor" className="inline-flex items-center gap-1 font-medium hover:text-ink">
            <ArrowLeft className="h-3.5 w-3.5" /> Giám sát phòng máy
          </Link>
        }
        eyebrow={room ? `Máy trạm · ${room.roomName}` : 'Máy trạm'}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span className="font-mono">{comp.computerName}</span>
            <StatusPill status={comp.status} violation={flashing} size="md" />
          </span>
        }
        meta={
          <>
            {/* IP / MAC xem ở thẻ "Thông tin máy" bên phải – không lặp lại ở đây. */}
            <Badge tone={offline ? 'muted' : 'ok'} size="sm" dot={!offline} pulse={!offline}>
              {offline ? (comp.lastHeartbeat ? `Kết nối lần cuối ${fmtAgo(comp.lastHeartbeat)}` : 'Chưa từng kết nối') : 'Đang gửi chỉ số'}
            </Badge>
            {openAlerts > 0 && (
              <button type="button" onClick={() => setTab('alerts')} title="Xem các cảnh báo của máy này" className="rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                <Badge tone="crit" size="sm" icon={<Bell className="h-3 w-3" />} className="cursor-pointer hover:bg-crit/[0.16]">
                  <span className="num">{openAlerts}</span> cảnh báo đang mở
                </Badge>
              </button>
            )}
          </>
        }
        actions={
          <>
            {offline ? (
              <Button
                variant="primary"
                icon={<Zap className="h-4 w-4" />}
                loading={waking}
                title="Gửi gói Wake-on-LAN để bật máy từ xa"
                onClick={async () => {
                  setWaking(true);
                  await wakeComputers([comp]);
                  setWaking(false);
                  void loadHistory();
                }}
              >
                Bật máy (Wake-on-LAN)
              </Button>
            ) : (
              <Button variant="primary" icon={<MonitorPlay className="h-4 w-4" />} onClick={() => setRemote(true)} title="Xem và điều khiển màn hình máy này">
                Điều khiển
              </Button>
            )}
            <Button icon={locked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />} disabled={inExam} title={inExam ? `Máy đang trong ${tm.exam} (Kiosk đã khóa)` : offline ? 'Máy ngoại tuyến: lệnh được ghi nhớ và áp dụng khi máy kết nối lại' : locked ? 'Mở khóa màn hình máy này' : 'Khóa màn hình máy này'} onClick={() => setCmd(locked ? 'UNLOCK_SCREEN' : 'LOCK_SCREEN')}>
              {locked ? 'Mở khóa' : 'Khóa'}
            </Button>
            <Button icon={<MessageSquareText className="h-4 w-4" />} disabled={offline} title={offline ? 'Máy đang ngoại tuyến' : `Gửi tin nhắn hiện trên màn hình ${tm.user}`} onClick={() => setMsg(true)}>
              Gửi tin nhắn
            </Button>
            <Button icon={<ListTree className="h-4 w-4" />} disabled={offline} title={offline ? 'Máy đang ngoại tuyến' : 'Xem và tắt tiến trình'} onClick={() => setProcs(true)}>
              Tiến trình
            </Button>
            {/* v1.19 */}
            <Button icon={<AppWindow className="h-4 w-4" />} disabled={offline || inExam} title={offline ? 'Máy đang ngoại tuyến' : inExam ? `Máy đang trong ${tm.exam}` : 'Mở trang web hoặc chạy chương trình trên máy này'} onClick={() => openLaunch([comp])}>
              Mở web / CT
            </Button>
            <Button icon={<FileUp className="h-4 w-4" />} disabled={offline || inExam} title={offline ? 'Máy đang ngoại tuyến' : inExam ? `Máy đang trong ${tm.exam}` : 'Gửi file, lưu vào Desktop\\TaiLieu'} onClick={() => openSendFile([comp])}>
              Gửi file
            </Button>
            <Button
              icon={<LogOut className="h-4 w-4" />}
              disabled={offline || inExam || (!admin && !!comp.pendingPower && comp.pendingPower.action !== 'LOGOFF')}
              title={offline ? 'Máy đang ngoại tuyến' : inExam ? `Máy đang trong ${tm.exam}` : 'Đăng xuất phiên Windows (máy vẫn bật)'}
              onClick={() => setCmd('LOGOFF')}
            >
              Đăng xuất
            </Button>
            {admin && (
              <>
                <Button icon={<RotateCcw className="h-4 w-4" />} disabled={offline || inExam} title={offline ? 'Máy đang ngoại tuyến' : inExam ? `Máy đang trong ${tm.exam}` : undefined} onClick={() => setCmd('REBOOT')}>
                  Khởi động lại
                </Button>
                <Button variant="danger-outline" icon={<Power className="h-4 w-4" />} disabled={offline || inExam} title={offline ? 'Máy đang ngoại tuyến' : inExam ? `Máy đang trong ${tm.exam}` : undefined} onClick={() => setCmd('SHUTDOWN')}>
                  Tắt máy
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {/* Chỉ số hiện tại */}
          <div className="grid gap-4 sm:grid-cols-3">
            <LiveTile icon={<Cpu />} label="CPU" value={m?.cpuPercent} color="rgb(var(--series-1))" stats={seriesStats(stats, 'cpu')} range={spec.label} offline={offline} />
            <LiveTile icon={<MemoryStick />} label="RAM" value={m?.ramPercent} color="rgb(var(--series-2))" stats={seriesStats(stats, 'ram')} range={spec.label} offline={offline} critAt={90} />
            <LiveTile icon={<HardDrive />} label="Ổ đĩa" value={m?.diskPercent} color="rgb(var(--series-3))" stats={seriesStats(stats, 'disk')} range={spec.label} offline={offline} critAt={90} />
          </div>

          <div className="card overflow-hidden">
            <Tabs
              className="px-3"
              value={tab}
              onChange={setTab}
              items={[
                { key: 'perf', label: 'Hiệu năng', icon: <LineChart /> },
                { key: 'timeline', label: 'Dòng thời gian', icon: <Clock3 /> },
                { key: 'alerts', label: 'Cảnh báo', icon: <Bell />, count: alerts?.length, tone: openAlerts ? 'crit' : undefined },
                { key: 'history', label: 'Lịch sử lệnh', icon: <History />, count: history?.length },
              ]}
            />
            {tab === 'perf' && (
              <div className="p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold">Mức sử dụng tài nguyên</div>
                    <div className="text-xs text-muted">
                      Trung bình mỗi <span className="num">{bucket >= 60 ? `${bucket / 60} phút` : `${bucket} giây`}</span> · {spec.label} gần nhất
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Segmented label="Khoảng thời gian" value={range} onChange={setRange} items={RANGES.map((r) => ({ key: r, label: RANGE_SPEC[r].label }))} />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<RefreshCw className={cx('h-3.5 w-3.5', chartLoading && 'animate-spin')} />}
                      disabled={chartLoading}
                      onClick={() => void loadMetrics(range)}
                      aria-label="Tải lại biểu đồ"
                      title="Tải lại biểu đồ"
                    />
                  </div>
                </div>
                {chartErr && points?.length ? (
                  <Callout tone="warn" icon={<AlertTriangle />} className="mb-3 py-2 text-xs">
                    Không cập nhật được biểu đồ: {chartErr}
                  </Callout>
                ) : null}
                {points == null ? (
                  <div className="skeleton h-[318px] rounded-xl" aria-label="Đang tải biểu đồ" />
                ) : chartErr && !points.length ? (
                  <ErrorState title="Không tải được lịch sử chỉ số" message={chartErr} onRetry={() => void loadMetrics(range)} className="h-[318px]" />
                ) : (
                  <MetricChart
                    points={points}
                    range={range}
                    bucketSeconds={bucket}
                    start={now - spec.ms}
                    end={now}
                    live={range === '1h' && !offline}
                    thresholds={thresholds}
                  />
                )}
              </div>
            )}
            {tab === 'timeline' && <ComputerTimelineTab computerId={id} roomId={comp.roomId} />}
            {tab === 'alerts' &&
              (alerts == null ? (
                alertsErr ? (
                  <ErrorState title="Không tải được cảnh báo" message={alertsErr} onRetry={() => void loadAlerts()} />
                ) : (
                  <Loading />
                )
              ) : alerts.length ? (
                <AlertTable rows={alerts} now={now} showComputer={false} onAcked={(a) => setAlerts((l) => (l ? l.map((x) => (x.id === a.id ? a : x)) : l))} />
              ) : (
                <Empty compact icon={<Bell />} title="Chưa có cảnh báo">
                  Máy này chưa vượt ngưỡng CPU / RAM / ổ đĩa lần nào trong 30 ngày gần nhất.
                </Empty>
              ))}
            {tab === 'history' &&
              (history == null ? (
                historyErr ? (
                  <ErrorState title="Không tải được lịch sử lệnh" message={historyErr} onRetry={() => void loadHistory()} />
                ) : (
                  <Loading />
                )
              ) : history.length ? (
                <CommandHistoryTable rows={history} showComputer={false} />
              ) : (
                <Empty compact icon={<History />} title="Chưa có lệnh nào">
                  {admin
                    ? 'Các lệnh khóa, tin nhắn, bật / tắt máy... gửi tới máy này sẽ hiện ở đây.'
                    : 'Các lệnh bạn gửi tới máy này (khóa, tin nhắn, bật máy...) sẽ hiện ở đây.'}
                </Empty>
              ))}
          </div>
        </div>

        <Card title="Thông tin máy" icon={<Info className="h-4 w-4" />} className="self-start" bodyClassName="p-0">
          <dl className="divide-y divide-line text-sm">
            <InfoRow label="Phòng">{room?.roomName ?? (comp.roomId != null ? `#${comp.roomId}` : '—')}</InfoRow>
            <InfoRow label="Địa chỉ IP" mono>
              {comp.ipAddress || '—'}
            </InfoRow>
            <InfoRow label="Địa chỉ MAC" mono>
              {comp.macAddress || '—'}
            </InfoRow>
            <InfoRow label="Hệ điều hành">{comp.specs?.os || '—'}</InfoRow>
            <InfoRow label="CPU">{comp.specs?.cpu || '—'}</InfoRow>
            <InfoRow label="RAM">{fmtGb(comp.specs?.ramGb)}</InfoRow>
            <InfoRow label="Ổ đĩa">{fmtGb(comp.specs?.diskGb)}</InfoRow>
            <InfoRow label="Phiên bản Agent" mono>
              {comp.agentVersion || '—'}
            </InfoRow>
            <InfoRow label="Kết nối lần cuối">
              {comp.lastHeartbeat ? (
                <>
                  <span className="num">{fmtDateTime(comp.lastHeartbeat)}</span>
                  <span className="block text-2xs text-muted">{fmtAgo(comp.lastHeartbeat)}</span>
                </>
              ) : (
                <span className="text-muted">Chưa từng kết nối</span>
              )}
            </InfoRow>
          </dl>
          {offline && (
            <div className="border-t border-line bg-surface2/50 px-5 py-3 text-xs leading-relaxed text-muted">
              Bật máy từ xa cần bật <b className="text-ink">Wake-on-LAN</b> trong BIOS/UEFI và card mạng của máy trạm.
            </div>
          )}
        </Card>
      </div>

      {remote && <RemoteDesktopModal computer={comp} onClose={() => setRemote(false)} />}
      <ProcessModal computer={procs ? comp : null} onClose={() => setProcs(false)} />
      <CommandDialog command={cmd} targets={[comp]} onClose={() => setCmd(null)} onDone={() => void loadHistory()} />
      <MessageDialog targets={msg ? [comp] : null} onClose={() => setMsg(false)} onDone={() => void loadHistory()} />
    </Page>
  );
}


function NotFound() {
  return (
    <Page>
      <div className="card">
        <Empty
          icon={<MonitorOff />}
          title="Không tìm thấy máy trạm"
          action={
            <Link to="/monitor" className="link text-sm">
              ← Về Giám sát phòng máy
            </Link>
          }
        >
          Máy có thể đã bị xóa hoặc chuyển khỏi hệ thống.
        </Empty>
      </div>
    </Page>
  );
}

function InfoRow({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3 px-5 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={cx('min-w-0 break-words text-[13px]', mono && 'font-mono', (children === '—' || children === '' || children == null) && 'text-muted')}>{children || '—'}</dd>
    </div>
  );
}

function LiveTile({
  icon,
  label,
  value,
  color,
  stats,
  range,
  offline,
  critAt = 85,
}: {
  icon: ReactNode;
  label: string;
  value: number | null | undefined;
  color: string;
  stats: { avg: number | null; max: number | null };
  range: string;
  offline?: boolean;
  /** Ngưỡng đỏ – khớp thanh chỉ số trên thẻ máy (CPU > 85%, RAM / ổ đĩa > 90%). */
  critAt?: number;
}) {
  const t = usageTone(value, 70, critAt);
  const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v)}%`);
  return (
    <div className="card px-4 py-3.5">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-xs font-medium text-muted [&>svg]:h-3.5 [&>svg]:w-3.5">
          <span className="h-2 w-2 rounded-sm" style={{ background: color }} title="Màu đường trên biểu đồ" />
          {icon}
          {label}
        </span>
        <span className="text-2xs text-muted">{offline ? 'ngoại tuyến' : value == null ? 'chưa có số liệu' : 'hiện tại'}</span>
      </div>
      <div
        className={cx('num mt-2 text-2xl font-semibold leading-none tracking-tight', value == null ? 'text-muted' : t === 'crit' ? 'text-crit' : t === 'warn' ? 'text-warn' : 'text-ink')}
        title={value == null ? undefined : `${value.toFixed(1)}%`}
      >
        {pct(value ?? null)}
      </div>
      <ProgressBar value={value} tone={value == null ? 'muted' : t === 'ok' ? 'accent' : t} className="mt-3" />
      <div className="mt-2.5 flex flex-wrap justify-between gap-x-3 gap-y-0.5 whitespace-nowrap text-2xs text-muted">
        <span>
          Trung bình {range}: <span className={cx('num', stats.avg == null ? 'text-muted' : 'text-ink/85')}>{pct(stats.avg)}</span>
        </span>
        <span>
          Cao nhất: <span className={cx('num', stats.max == null ? 'text-muted' : 'text-ink/85')}>{pct(stats.max)}</span>
        </span>
      </div>
    </div>
  );
}
