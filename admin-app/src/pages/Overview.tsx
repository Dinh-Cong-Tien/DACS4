// Trang Tổng quan (docs/06 Mục 6): số liệu tính hoàn toàn từ API/store sẵn có – không thêm endpoint.
import {
  Activity,
  Building2,
  ChevronRight,
  ClipboardList,
  Cpu,
  Gauge,
  HardDrive,
  LayoutGrid,
  Lock,
  MemoryStick,
  MessageSquareText,
  Monitor,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { realtime } from '../api/realtime';
import type { AuditLog, CommandType, Computer, ViolationType } from '../api/types';
import { BroadcastButton } from '../components/BroadcastControl';
import { CommandDialog, MessageDialog, wakeComputers } from '../components/CommandDialogs';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Empty,
  IconTile,
  Page,
  PageHeader,
  ProgressBar,
  SectionTitle,
  StatCard,
  cx,
  usageTone,
  type Tone,
} from '../components/ui';
import { useExamWatch } from '../hooks/useRoomFeed';
import { fmtAuditDetails } from '../lib/auditDetails';
import { AUDIT_ACTION_LABEL, AUDIT_ACTION_TONE, EXAM_STATUS_LABEL, fmtAgo, fmtCountdown, VIOLATION_LABEL } from '../lib/format';
import { refreshAccess } from '../lib/accessSync';
import { saveSettings } from '../lib/settings';
import { useAlerts } from '../store/alertStore';
import { isAdmin, useAuth } from '../store/authStore';
import { useBroadcast } from '../store/broadcastStore';
import { useComputers, useRoomNameOf } from '../store/computerStore';
import { useTerms } from '../store/termsStore';
import { useConversation } from '../store/conversationStore';
import { TodoPanel } from '../components/TodoPanel';
import AdminOverview from './AdminOverview';

/** Độ rộng thanh (chính xác) và nhãn phần trăm (làm tròn, không hiện "0.0%"). */
const pct = (n: number, total: number) => (total ? `${(n / total) * 100}%` : '0%');
const pctLabel = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '—');
const avg = (list: Computer[], pick: (c: Computer) => number) => (list.length ? list.reduce((a, c) => a + pick(c), 0) / list.length : null);

export default function Overview() {
  const user = useAuth((s) => s.user)!;
  if (isAdmin(user)) return <AdminOverview />;
  return <TeacherOverview />;
}

function TeacherOverview() {
  const tm = useTerms();
  const roomNameOf = useRoomNameOf();
  const navigate = useNavigate();
  const admin = false;
  const { rooms, roomId, computers, order, loaded } = useComputers();
  const exam = useExamWatch((s) => s.exam);
  const bPhase = useBroadcast((s) => s.phase);
  const bServer = useBroadcast((s) => s.serverActive);
  const bStarted = useBroadcast((s) => s.startedAt);
  const history = useAlerts((s) => s.history);

  const [cmd, setCmd] = useState<{ command: CommandType; targets: Computer[] } | null>(null);
  const [msgTargets, setMsgTargets] = useState<Computer[] | null>(null);
  const [waking, setWaking] = useState(false);
  const [logs, setLogs] = useState<AuditLog[] | null>(null);

  const room = rooms.find((r) => r.id === roomId);
  const all = useMemo(() => order.map((id) => computers[id]).filter(Boolean), [order, computers]);

  const c = useMemo(() => {
    const n = { total: all.length, ONLINE: 0, LOCKED: 0, IN_EXAM: 0, OFFLINE: 0 };
    for (const x of all) n[x.status]++;
    return n;
  }, [all]);
  const online = c.total - c.OFFLINE;
  const withMetrics = useMemo(() => all.filter((x) => x.status !== 'OFFLINE' && x.latestMetrics), [all]);
  const avgCpu = avg(withMetrics, (x) => x.latestMetrics!.cpuPercent);
  const avgRam = avg(withMetrics, (x) => x.latestMetrics!.ramPercent);
  const avgDisk = avg(withMetrics, (x) => x.latestMetrics!.diskPercent);
  const hot = withMetrics.filter((x) => x.latestMetrics!.cpuPercent > 85).length;
  const handCount = useConversation((s) => s.hands.length);
  const openResource = useAlerts((s) => s.resource.filter((r) => r.alert.status === 'OPEN').length);
  const unreadTotal = useConversation((s) => s.unreadTotal);

  // Danh sách phòng (số máy online) & nhật ký gần đây – tải lại khi STOMP kết nối lại.
  const refresh = useCallback(async () => {
    // v1.5: kèm /auth/me → phân công vừa đổi (thêm / thu hồi phòng) cũng được cập nhật mỗi 30 s.
    await refreshAccess({ announceSwitch: true, silent: true });
    if (admin) {
      try {
        setLogs((await api.auditLogs(8)).slice(0, 8));
      } catch {
        setLogs((l) => l ?? []);
      }
    }
  }, [admin]);
  useEffect(() => {
    const off = realtime.onConnected(refresh);
    if (!realtime.isConnected) void refresh();
    const t = setInterval(() => void refresh(), 30_000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [refresh]);

  const broadcasting = bPhase === 'live' || !!bServer;
  const broadcastHint =
    bPhase === 'live'
      ? `Bạn đang phát · ${fmtCountdown((Date.now() - (bStarted ?? Date.now())) / 1000)}`
      : bServer
        ? `${bServer.ownerUsername} đang phát`
        : 'Dùng nút Trình chiếu ở đầu trang';

  const byType = useMemo(() => {
    const m: Record<ViolationType, number> = { VM_DETECTED: 0, MULTI_MONITOR: 0, FOCUS_LOST: 0, AGENT_DISCONNECTED: 0, TOOL_BLOCKED: 0, USB_DEVICE: 0 };
    for (const a of history) m[a.violationType] = (m[a.violationType] ?? 0) + 1;
    return m;
  }, [history]);
  const maxType = Math.max(1, ...Object.values(byType));

  return (
    <Page>
      <PageHeader
        title="Tổng quan"
        subtitle={room?.roomName}
        meta={
          <>
            <Badge tone="accent" size="sm" icon={<Building2 className="h-3 w-3" />}>
              {room?.roomName ?? 'Chưa chọn phòng'}
            </Badge>
            <Badge tone="muted" size="sm">
              <span className="num">{rooms.length}</span> phòng · <span className="num">{rooms.reduce((a, r) => a + r.computerCount, 0)}</span> máy trạm
            </Badge>
          </>
        }
        actions={
          <>
            <Button icon={<LayoutGrid className="h-4 w-4" />} onClick={() => navigate('/monitor')}>
              Mở giám sát
            </Button>
            <BroadcastButton />
          </>
        }
      />

      {/* Việc cần xử lý trước – đọc đầu tiên, trước các thẻ số liệu */}
      {loaded && (
        <TodoPanel
          items={[
            {
              key: 'violation',
              tone: 'crit',
              count: history.length,
              text: <><b className="num">{history.length}</b> vi phạm trên <b className="num">{new Set(history.map((h) => h.computerId)).size}</b> máy (từ lúc đăng nhập)</>,
              to: history.length ? `/exams/${history[0].examId}` : '/exams',
              action: `Xem ${tm.exam}`,
            },
            {
              key: 'exam-offline',
              tone: 'crit',
              count: exam && exam.status === 'ACTIVE' ? c.OFFLINE : 0,
              text: <><b className="num">{c.OFFLINE}</b> máy mất kết nối trong lúc {tm.exam} đang diễn ra</>,
              to: '/monitor?status=OFFLINE',
              action: 'Xem máy',
            },
            { key: 'hands', tone: 'warn', count: handCount, text: <><b className="num">{handCount}</b> máy đang giơ tay chờ hỗ trợ</>, to: '/monitor', action: 'Mở giám sát' },
            { key: 'resource', tone: 'warn', count: openResource, text: <><b className="num">{openResource}</b> cảnh báo tài nguyên đang mở</>, to: '/alerts', action: 'Xem cảnh báo' },
            { key: 'hot', tone: 'warn', count: hot, text: <><b className="num">{hot}</b> máy CPU trên 85%</>, to: '/monitor?status=ONLINE', action: 'Xem máy' },
            { key: 'unread', tone: 'info', count: unreadTotal, text: <><b className="num">{unreadTotal}</b> tin nhắn chưa đọc từ sinh viên</>, to: '/monitor', action: 'Mở giám sát' },
          ]}
        />
      )}

      {/* UX-11: 4 chỉ số chính (cần hành động); số liệu còn lại gom vào "Chi tiết" */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard
          label="Trực tuyến"
          value={loaded ? c.ONLINE : '—'}
          icon={<Wifi />}
          tone={c.ONLINE ? 'ok' : 'muted'}
          hint={c.ONLINE && avgCpu != null ? `Trung bình CPU ${Math.round(avgCpu)}% · RAM ${Math.round(avgRam ?? 0)}%` : c.total ? 'Không có máy nào sẵn sàng' : 'Phòng chưa có máy nào'}
          onClick={() => navigate('/monitor?status=ONLINE')}
          actionLabel="Lọc máy trực tuyến"
        />
        <StatCard
          label="Đang khóa"
          value={loaded ? c.LOCKED : '—'}
          icon={<Lock />}
          tone={c.LOCKED ? 'accent' : 'muted'} // khóa máy là thao tác chủ động, không phải sự cố → không tô cam
          hint={c.LOCKED ? 'Máy đang bị khóa màn hình' : 'Không có máy nào bị khóa'}
          onClick={() => navigate('/monitor?status=LOCKED')}
          actionLabel="Lọc máy đang khóa"
        />
        <StatCard
          label="Vi phạm"
          value={history.length}
          icon={<ShieldAlert />}
          tone={history.length ? 'crit' : 'muted'}
          hint={history.length ? `Trên ${new Set(history.map((h) => h.computerId)).size} máy, từ lúc đăng nhập` : 'Chưa ghi nhận từ lúc đăng nhập'}
          onClick={history.length ? () => navigate(`/exams/${history[0].examId}`) : undefined}
          actionLabel={`Xem ${tm.exam} có vi phạm`}
        />
        <StatCard
          label="Cảnh báo tài nguyên"
          value={openResource}
          icon={<Gauge />}
          tone={openResource ? 'warn' : 'muted'}
          hint={openResource ? 'Máy vượt ngưỡng CPU / RAM / ổ đĩa' : 'Không có máy vượt ngưỡng'}
          onClick={() => navigate('/alerts')}
          actionLabel="Xem cảnh báo"
        />
      </div>
      <details className="group mt-3">
        <summary className="inline-flex cursor-pointer select-none items-center gap-1 text-xs font-medium text-muted hover:text-ink">
          <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" /> Chi tiết
        </summary>
        <div className="mt-3 grid grid-cols-2 gap-4 xl:grid-cols-5">
          <StatCard
            label="Tổng số máy"
            value={loaded ? c.total : '—'}
            icon={<Monitor />}
            tone="accent"
            hint={c.total ? `${online}/${c.total} máy đang kết nối` : 'Phòng chưa có máy nào'}
            onClick={() => navigate('/monitor?status=ALL')}
            actionLabel="Xem tất cả máy"
          />
            <StatCard
            label="Ngoại tuyến"
            value={loaded ? c.OFFLINE : '—'}
            icon={<WifiOff />}
            tone="muted"
            hint={c.OFFLINE ? 'Máy đang tắt hoặc mất kết nối' : 'Tất cả máy đều đang kết nối'}
            onClick={() => navigate('/monitor?status=OFFLINE')}
            actionLabel="Lọc máy ngoại tuyến"
          />
            <StatCard
            label="Đang thi"
            value={loaded ? c.IN_EXAM : '—'}
            icon={<ClipboardList />}
            tone={c.IN_EXAM ? 'info' : 'muted'}
            hint={c.IN_EXAM ? 'Máy đang ở chế độ thi (Kiosk)' : 'Không có máy nào đang thi'}
            onClick={() => navigate('/monitor?status=IN_EXAM')}
            actionLabel="Lọc máy đang thi"
          />
            <StatCard
            label={tm.Exam}
            value={exam ? EXAM_STATUS_LABEL[exam.status] : 'Không có'}
            icon={<Activity />}
            tone={exam ? 'ok' : 'muted'}
            hint={exam ? exam.title : `Tạo hoặc bắt đầu ${tm.exam} mới`}
            onClick={() => navigate(exam ? `/exams/${exam.id}` : '/exams')}
            actionLabel={exam ? 'Mở bảng theo dõi' : `Quản lý ${tm.exam}`}
          />
            <StatCard
            label="Trình chiếu"
            value={broadcasting ? 'Đang trình chiếu' : 'Chưa trình chiếu'}
            icon={<Radio />}
            tone={broadcasting ? 'crit' : 'muted'}
            hint={broadcastHint}
          />
          </div>
      </details>

      {/* Trạng thái phòng máy */}
      <SectionTitle className="mt-8">Trạng thái phòng máy</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title="Trạng thái máy trạm"
          subtitle={`${c.ONLINE}/${c.total} trực tuyến`}
          icon={<Monitor className="h-4 w-4" />}
          actions={
            <Button size="sm" variant="ghost" onClick={() => navigate('/monitor')}>
              Xem lưới <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          }
        >
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-line/60">
            {(
              [
                ['Trực tuyến', c.ONLINE, 'bg-ok'],
                ['Đang khóa', c.LOCKED, 'bg-warn'],
                ['Đang thi', c.IN_EXAM, 'bg-info'],
                ['Ngoại tuyến', c.OFFLINE, 'bg-muted/50'],
              ] as const
            )
              .filter(([, n]) => n > 0)
              .map(([label, n, cls]) => (
                <div key={label} className={cx(cls, 'transition-[width] duration-500')} style={{ width: pct(n, c.total) }} title={`${label}: ${n}`} />
              ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ['Trực tuyến', c.ONLINE, 'bg-ok', 'ONLINE'],
                ['Đang khóa', c.LOCKED, 'bg-warn', 'LOCKED'],
                ['Đang thi', c.IN_EXAM, 'bg-info', 'IN_EXAM'],
                ['Ngoại tuyến', c.OFFLINE, 'bg-muted/60', 'OFFLINE'],
              ] as const
            ).map(([label, n, cls, key]) => (
              <button
                key={label}
                type="button"
                onClick={() => navigate(`/monitor?status=${key}`)}
                title={`Mở trang Giám sát, lọc máy ${label.toLowerCase()}`}
                className="group rounded-xl border border-line bg-surface2/60 px-3 py-2.5 text-left transition-colors hover:border-accent/40 hover:bg-accent/[0.04]"
              >
                <div className="flex items-center gap-1.5 text-xs text-muted">
                  <i className={cx('inline-block h-2 w-2 rounded-full', cls)} />
                  <span className="flex-1">{label}</span>
                  <ChevronRight className="h-3.5 w-3.5 text-muted/40 transition group-hover:translate-x-0.5 group-hover:text-accent" />
                </div>
                <div className={cx('num mt-1 text-xl font-semibold leading-none', !n && 'text-muted')}>{n}</div>
                <div className="num mt-1 text-2xs text-muted">{pctLabel(n, c.total)}</div>
              </button>
            ))}
          </div>
        </Card>

        <Card
          title="Vi phạm theo loại"
          subtitle="Trong phiên đăng nhập này"
          icon={<ShieldAlert className="h-4 w-4" />}
          tone="crit"
          actions={<span className={cx('num text-xl font-semibold', history.length ? 'text-crit' : 'text-muted')}>{history.length}</span>}
        >
          {/* Chưa có vi phạm → 1 dòng gọn thay cho 6 dòng toàn số 0; có vi phạm mới bung chi tiết theo loại */}
          {history.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface2/50 px-3 py-2.5 text-xs text-muted">
              <ShieldCheck className="h-4 w-4 text-ok" />
              Chưa có vi phạm nào trong phiên đăng nhập này.
            </div>
          ) : (
          <ul className="space-y-3">
            {(Object.keys(byType) as ViolationType[]).filter((k) => byType[k] > 0).map((k) => (
              <li key={k} className="grid grid-cols-[130px_1fr_24px] items-center gap-3 text-xs">
                <span className={cx('truncate', byType[k] ? 'text-ink/85' : 'text-muted')}>{VIOLATION_LABEL[k]}</span>
                <ProgressBar value={(byType[k] / maxType) * 100} tone={byType[k] ? 'crit' : 'muted'} />
                <span className={cx('num text-right font-semibold', byType[k] ? 'text-crit' : 'text-muted')}>{byType[k]}</span>
              </li>
            ))}
          </ul>
          )}
          {exam && (
            <button onClick={() => navigate(`/exams/${exam.id}`)} className="link mt-4 inline-flex items-center gap-1 text-xs">
              Mở {tm.exam} “{exam.title}” <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
        </Card>
      </div>

      {/* Tài nguyên */}
      <SectionTitle className="mt-8">Tài nguyên máy trạm</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Trung bình phòng" subtitle={withMetrics.length ? `Trên ${withMetrics.length} máy đang gửi chỉ số` : 'Chưa có máy gửi chỉ số'} icon={<Gauge className="h-4 w-4" />}>
          <div className="space-y-4">
            <AvgRow icon={<Cpu />} label="CPU" value={avgCpu} />
            <AvgRow icon={<MemoryStick />} label="RAM" value={avgRam} />
            <AvgRow icon={<HardDrive />} label="Ổ đĩa" value={avgDisk} />
          </div>
          <div className={cx('mt-5 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs', hot ? 'border-crit/30 bg-crit/[0.07] text-crit' : 'border-line bg-surface2/60 text-muted')}>
            <Activity className="h-3.5 w-3.5" />
            {hot ? (
              <>
                <b className="num">{hot}</b> máy đang quá tải CPU (&gt; 85%)
              </>
            ) : (
              'Không có máy nào quá tải CPU'
            )}
          </div>
        </Card>
        <TopList title="CPU cao nhất" icon={<Cpu className="h-4 w-4" />} list={withMetrics} pick={(x) => x.latestMetrics!.cpuPercent} />
        <TopList title="RAM cao nhất" icon={<MemoryStick className="h-4 w-4" />} list={withMetrics} pick={(x) => x.latestMetrics!.ramPercent} warnAt={80} critAt={90} />
      </div>

      {/* Điều hành nhanh + hoạt động */}
      <SectionTitle className="mt-8">Điều hành nhanh</SectionTitle>
      <div className="grid gap-4 pb-4 lg:grid-cols-3">
        <Card title="Thao tác cả phòng" subtitle={room ? `${room.roomName} · ${c.total} máy` : 'Chưa chọn phòng máy'} icon={<Building2 className="h-4 w-4" />} bodyClassName="p-2">
          <div className="space-y-1">
            <QuickAction icon={<Lock className="h-[18px] w-[18px]" />} tone="warn" title="Khóa cả phòng" desc={all.length ? 'Giữ nguyên màn hình, chặn bàn phím và chuột' : 'Phòng chưa có máy nào'} disabled={!all.length} onClick={() => setCmd({ command: 'LOCK_SCREEN', targets: all })} />
            <QuickAction icon={<Unlock className="h-[18px] w-[18px]" />} tone="ok" title="Mở khóa cả phòng" desc={all.length ? `Trả lại quyền sử dụng cho ${tm.user}` : 'Phòng chưa có máy nào'} disabled={!all.length} onClick={() => setCmd({ command: 'UNLOCK_SCREEN', targets: all })} />
            <QuickAction
              icon={<Zap className="h-[18px] w-[18px]" />}
              tone="ok"
              title="Bật cả phòng"
              desc={waking ? 'Đang gửi gói Wake-on-LAN...' : c.OFFLINE ? `Gửi Wake-on-LAN tới ${c.OFFLINE} máy ngoại tuyến` : all.length ? 'Mọi máy đều đang bật' : 'Phòng chưa có máy nào'}
              disabled={!c.OFFLINE || waking}
              onClick={async () => {
                setWaking(true);
                await wakeComputers(all.filter((x) => x.status === 'OFFLINE'));
                setWaking(false);
              }}
            />
            <QuickAction icon={<MessageSquareText className="h-[18px] w-[18px]" />} tone="info" title="Gửi tin nhắn cả phòng" desc={online ? `Hiện nổi trên ${online} máy đang bật` : 'Không có máy nào đang bật'} disabled={!online} onClick={() => setMsgTargets(all)} />
            <QuickAction icon={<ClipboardList className="h-[18px] w-[18px]" />} tone="accent" title={tm.Exam} desc={exam ? `Đang diễn ra: ${exam.title}` : `Tạo hoặc bắt đầu ${tm.exam} trắc nghiệm`} onClick={() => navigate(exam ? `/exams/${exam.id}` : '/exams')} />
          </div>
        </Card>

        {admin ? (
          <Card
            className="lg:col-span-2"
            title="Hoạt động gần đây"
            subtitle="Mọi tài khoản"
            icon={<Activity className="h-4 w-4" />}
            bodyClassName="p-0"
            actions={
              <Button size="sm" variant="ghost" onClick={() => navigate('/audit')}>
                Xem tất cả <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            }
          >
            {!logs ? (
              <div className="space-y-3 p-5">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="skeleton h-9" />
                ))}
              </div>
            ) : !logs.length ? (
              <Empty compact icon={<Activity />} title="Chưa có hoạt động" />
            ) : (
              <ul className="divide-y divide-line">
                {logs.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-5 py-2.5">
                    <Avatar name={l.username} size={30} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-semibold">{l.username}</span>
                        <Badge size="sm" tone={AUDIT_ACTION_TONE[l.action] ?? 'muted'}>
                          {AUDIT_ACTION_LABEL[l.action] ?? l.action}
                        </Badge>
                        {l.targetComputerName && <span className="font-mono text-xs text-ink/80">{l.targetComputerName}</span>}
                      </div>
                      {l.details && (
                        <div className="mt-0.5 truncate text-xs text-muted" title={l.details}>
                          {fmtAuditDetails(l.action, l.details, roomNameOf)}
                        </div>
                      )}
                    </div>
                    <span className="shrink-0 text-xs text-muted">{fmtAgo(l.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : (
          <Card className="lg:col-span-2" title="Các phòng máy"  icon={<Building2 className="h-4 w-4" />} bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {rooms.map((r) => (
                <li key={r.id}>
                  <button
                    className="flex w-full items-center gap-4 px-5 py-3 text-left transition hover:bg-surface2/60"
                    onClick={() => {
                      useComputers.getState().setRoom(r.id);
                      saveSettings({ lastRoomId: r.id });
                      navigate('/monitor');
                    }}
                  >
                    <IconTile tone={r.id === roomId ? 'accent' : 'muted'} size="sm">
                      <Building2 className="h-4 w-4" />
                    </IconTile>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm font-semibold">
                        {r.roomName}
                        {r.id === roomId && <Badge size="sm" tone="accent">Đang xem</Badge>}
                      </div>
                      <div className="num text-2xs text-muted">{r.ipSubnet || '—'}</div>
                    </div>
                    <div className="w-40">
                      <div className="mb-1 flex justify-between text-2xs text-muted">
                        <span>Trực tuyến</span>
                        <span className="num text-ink">
                          {r.onlineCount}/{r.computerCount}
                        </span>
                      </div>
                      <ProgressBar value={r.computerCount ? (r.onlineCount / r.computerCount) * 100 : 0} tone="ok" />
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <CommandDialog command={cmd?.command ?? null} targets={cmd?.targets ?? []} onClose={() => setCmd(null)} onDone={() => void refresh()} />
      <MessageDialog targets={msgTargets} onClose={() => setMsgTargets(null)} onDone={() => void refresh()} />
    </Page>
  );
}

function AvgRow({ icon, label, value }: { icon: ReactNode; label: string; value: number | null }) {
  const t = usageTone(value);
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="flex items-center gap-2 font-medium text-muted [&>svg]:h-3.5 [&>svg]:w-3.5">
          {icon}
          {label}
        </span>
        <span className={cx('num text-sm font-semibold', t === 'crit' ? 'text-crit' : t === 'warn' ? 'text-warn' : 'text-ink')}>{value == null ? '—' : `${Math.round(value)}%`}</span>
      </div>
      <ProgressBar value={value} tone={value == null ? 'muted' : t === 'ok' ? 'accent' : t} />
    </div>
  );
}

const RANK = ['text-crit', 'text-warn', 'text-warn'];

function TopList({ title, icon, list, pick, warnAt = 70, critAt = 85 }: { title: string; icon: ReactNode; list: Computer[]; pick: (c: Computer) => number; warnAt?: number; critAt?: number }) {
  const rows = [...list].sort((a, b) => pick(b) - pick(a)).slice(0, 5);
  return (
    <Card title={title} subtitle="Top 5" icon={icon}>
      {!rows.length ? (
        <Empty compact icon={<Monitor />} title="Chưa có máy trực tuyến" />
      ) : (
        <ul className="space-y-1.5">
          {rows.map((c, i) => {
            const v = pick(c);
            const tone = usageTone(v, warnAt, critAt);
            return (
              <li key={c.id}>
                <Link
                  to={`/computers/${c.id}`}
                  title={`Xem chi tiết ${c.computerName}`}
                  className="group -mx-2 block rounded-lg px-2 py-1 transition-colors hover:bg-accent/[0.05]"
                >
                <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cx('num w-4 shrink-0 text-2xs font-semibold', RANK[i] ?? 'text-muted')}>{i + 1}</span>
                    <span className="truncate font-medium group-hover:text-accent">{c.computerName}</span>
                    <span className="num truncate text-2xs text-muted">{c.ipAddress}</span>
                  </span>
                  <span className={cx('num shrink-0 font-semibold', tone === 'crit' ? 'text-crit' : tone === 'warn' ? 'text-warn' : 'text-ink')}>{Math.round(v)}%</span>
                </div>
                <ProgressBar value={v} thin tone={tone === 'ok' ? 'accent' : tone} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function QuickAction({ icon, tone, title, desc, onClick, disabled }: { icon: ReactNode; tone: Tone; title: string; desc: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      type="button"
      className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
    >
      <IconTile tone={tone}>{icon}</IconTile>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block truncate text-xs text-muted">{desc}</span>
      </span>
      <ChevronRight className="h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-ink" />
    </button>
  );
}
