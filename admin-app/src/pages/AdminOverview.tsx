// Trang Tổng quan toàn hệ thống dành riêng cho ROLE_ADMIN: tổng hợp đa phòng, phân quyền, tài nguyên, bảo mật & vận hành hạ tầng.
import {
  Activity,
  AlarmClock,
  GraduationCap,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Gauge,
  HardDrive,
  History,
  Lock,
  MemoryStick,
  MessageSquareText,
  Monitor,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  Users,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePresenceFeed } from '../store/presenceStore';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { AdminUser, AuditLog, CommandType, Computer, ResourceAlert, Room } from '../api/types';
import { CommandDialog, MessageDialog, wakeComputers } from '../components/CommandDialogs';
import {
  Avatar,
  Badge,
  Button,
  Callout,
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
import { refreshAccess } from '../lib/accessSync';
import { fmtAuditDetails } from '../lib/auditDetails';
import { AUDIT_ACTION_LABEL, AUDIT_ACTION_TONE, fmtAgo } from '../lib/format';
import { saveSettings } from '../lib/settings';
import { useComputers, useRoomNameOf } from '../store/computerStore';

const pct = (n: number, total: number) => (total ? `${(n / total) * 100}%` : '0%');
const pctLabel = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '0%');
const avgOf = (list: Computer[], pick: (c: Computer) => number) =>
  list.length ? list.reduce((a, c) => a + pick(c), 0) / list.length : null;

interface RoomSnapshot {
  room: Room;
  computers: Computer[];
}

export default function AdminOverview() {
  const navigate = useNavigate();
  const roomNameOf = useRoomNameOf();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [byRoom, setByRoom] = useState<Record<number, Computer[]>>({});
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [alerts, setAlerts] = useState<ResourceAlert[]>([]);
  const [logs, setLogs] = useState<AuditLog[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [wakingKey, setWakingKey] = useState<string | null>(null);
  const [cmd, setCmd] = useState<{ command: CommandType; targets: Computer[] } | null>(null);
  const [msgTargets, setMsgTargets] = useState<Computer[] | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [roomList, userList, openAlerts, auditList] = await Promise.all([
        api.rooms(),
        api.users(),
        api.alerts({ status: 'OPEN', limit: 200 }),
        api.auditLogs(10),
      ]);
      setRooms(roomList);
      setUsers(userList);
      setAlerts(openAlerts);
      setLogs(auditList.slice(0, 10));

      const compResults = await Promise.allSettled(roomList.map((r) => api.computers(r.id)));
      const nextMap: Record<number, Computer[]> = {};
      roomList.forEach((r, idx) => {
        const res = compResults[idx];
        nextMap[r.id] = res.status === 'fulfilled' ? res.value : [];
      });
      setByRoom(nextMap);
      setLoadErr(null);
      await refreshAccess({ announceSwitch: false, silent: true });
    } catch (e) {
      setLoadErr(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const off = realtime.onConnected(() => void refresh());
    if (!realtime.isConnected) void refresh();
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') void refresh();
    }, 30_000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [refresh]);

  const allComputers = useMemo(() => Object.values(byRoom).flat(), [byRoom]);

  const counts = useMemo(() => {
    const n = { total: allComputers.length, ONLINE: 0, LOCKED: 0, IN_EXAM: 0, OFFLINE: 0 };
    for (const c of allComputers) n[c.status]++;
    return n;
  }, [allComputers]);

  const totalOnline = counts.total - counts.OFFLINE;
  const withMetrics = useMemo(
    () => allComputers.filter((c) => c.status !== 'OFFLINE' && c.latestMetrics),
    [allComputers],
  );
  const avgCpu = avgOf(withMetrics, (c) => c.latestMetrics!.cpuPercent);
  const avgRam = avgOf(withMetrics, (c) => c.latestMetrics!.ramPercent);
  const avgDisk = avgOf(withMetrics, (c) => c.latestMetrics!.diskPercent);
  const hotComputers = useMemo(() => withMetrics.filter((c) => c.latestMetrics!.cpuPercent > 85), [withMetrics]);

  const userStats = useMemo(() => {
    const list = users ?? [];
    const admins = list.filter((u) => u.role === 'ROLE_ADMIN');
    const teachers = list.filter((u) => u.role === 'ROLE_TEACHER');
    const unassignedTeachers = teachers.filter((u) => !u.roomIds || u.roomIds.length === 0);
    return { total: list.length, admins: admins.length, teachers: teachers.length, unassignedTeachers };
  }, [users]);
  // v1.21: số tài khoản đang mở app (máy tính / điện thoại)
  const livePresence = usePresenceFeed(users);
  const presenceKnown = !!users?.some((u) => u.presence !== undefined);
  const onlineUsers = (users ?? []).filter((u) => (livePresence[u.id] ?? u.presence)?.online).length;

  const unassignedRooms = useMemo(
    () => rooms.filter((r) => !r.teacherUsernames || r.teacherUsernames.length === 0),
    [rooms],
  );
  const unackedAlerts = useMemo(() => alerts.filter((a) => !a.acknowledgedBy), [alerts]);
  const agentVersions = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of allComputers) {
      const v = c.agentVersion?.trim() || 'Không rõ';
      map.set(v, (map.get(v) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [allComputers]);

  const roomSnapshots: RoomSnapshot[] = useMemo(
    () => rooms.map((room) => ({ room, computers: byRoom[room.id] ?? [] })),
    [rooms, byRoom],
  );

  const openRoomMonitor = (roomId: number) => {
    useComputers.getState().setRoom(roomId);
    saveSettings({ lastRoomId: roomId });
    navigate('/monitor');
  };

  const wakeList = async (key: string, targets: Computer[]) => {
    setWakingKey(key);
    await wakeComputers(targets);
    setWakingKey(null);
  };

  const offlineComputers = useMemo(() => allComputers.filter((c) => c.status === 'OFFLINE'), [allComputers]);
  const activeRoomsCount = useMemo(
    () => roomSnapshots.filter(({ room, computers }) => (computers.length ? computers.some((c) => c.status !== 'OFFLINE') : room.onlineCount > 0)).length,
    [roomSnapshots],
  );

  return (
    <Page wide>
      <PageHeader
        title="Tổng quan toàn hệ thống"
        subtitle="Toàn bộ phòng máy"
        meta={
          <>
            <Badge tone="accent" size="sm" icon={<ShieldCheck className="h-3 w-3" />}>
              Toàn hệ thống
            </Badge>
            <Badge tone="muted" size="sm">
              <span className="num">{rooms.length}</span> phòng · <span className="num">{counts.total}</span> máy trạm
            </Badge>
            {unackedAlerts.length > 0 && (
              <Badge tone="crit" size="sm" dot pulse>
                <span className="num">{unackedAlerts.length}</span> cảnh báo chưa xác nhận
              </Badge>
            )}
          </>
        }
        actions={
          <>
            <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void refresh()} disabled={loading}>
              Làm mới
            </Button>
            <Button icon={<History className="h-4 w-4" />} onClick={() => navigate('/audit')}>
              Nhật ký
            </Button>
            <Button variant="primary" icon={<UserCog className="h-4 w-4" />} onClick={() => navigate('/admin')}>
              Quản trị hệ thống
            </Button>
          </>
        }
      />

      {loadErr && (
        <Callout tone="warn" icon={<AlertTriangle />} className="mb-5">
          Không tải được đầy đủ dữ liệu hệ thống: {loadErr}
        </Callout>
      )}

      {/* 4 KPI toàn hệ thống */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard
          label="Phòng máy hệ thống"
          value={rooms.length}
          icon={<Building2 />}
          tone="accent"
          hint={
            rooms.length
              ? `${activeRoomsCount}/${rooms.length} phòng có máy hoạt động${unassignedRooms.length ? ` · ${unassignedRooms.length} phòng chưa gán GV` : ''}`
              : 'Chưa khởi tạo phòng máy nào'
          }
          onClick={() => navigate('/admin?tab=rooms')}
          actionLabel="Quản lý phòng máy"
        />
        <StatCard
          label="Máy trạm toàn hệ thống"
          value={counts.total}
          icon={<Monitor />}
          tone={totalOnline ? 'ok' : 'muted'}
          hint={
            counts.total
              ? `${totalOnline}/${counts.total} trực tuyến (${pctLabel(totalOnline, counts.total)}) · ${counts.OFFLINE} ngoại tuyến`
              : 'Chưa có máy trạm đăng ký'
          }
          onClick={() => navigate('/admin?tab=computers')}
          actionLabel="Quản lý máy trạm"
        />
        <StatCard
          label="Tài khoản & Phân quyền"
          value={users ? userStats.total : '—'}
          icon={<Users />}
          tone={userStats.unassignedTeachers.length ? 'warn' : 'info'}
          hint={
            users
              ? `${userStats.admins} quản trị viên · ${userStats.teachers} giảng viên${userStats.unassignedTeachers.length ? ` (${userStats.unassignedTeachers.length} chưa gán phòng)` : ''}${presenceKnown ? ` · ${onlineUsers} đang trực tuyến` : ''}`
              : 'Đang tải tài khoản...'
          }
          onClick={() => navigate('/admin?tab=users')}
          actionLabel="Quản lý tài khoản"
        />
        <StatCard
          label="Cảnh báo tài nguyên mở"
          value={alerts.length}
          icon={<AlertTriangle />}
          tone={alerts.length ? 'crit' : 'ok'}
          hint={
            alerts.length
              ? `${unackedAlerts.length} chưa xác nhận · theo ngưỡng CPU/RAM/Ổ đĩa`
              : 'Mọi máy trạm đều trong ngưỡng an toàn'
          }
          onClick={() => navigate('/alerts')}
          actionLabel="Mở trung tâm cảnh báo"
        />
      </div>

      {/* Bảng sức khỏe các phòng máy + Điều khiển hạ tầng */}
      <SectionTitle className="mt-8">Hạ tầng các phòng máy ({rooms.length} phòng)</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        <Card
          className="lg:col-span-2"
          title="Ma trận tình trạng theo phòng"
          subtitle="Kết nối, người phụ trách và lệnh nguồn theo phòng"
          icon={<Building2 className="h-4 w-4" />}
          bodyClassName="p-0"
          actions={
            <Button size="sm" variant="ghost" onClick={() => navigate('/admin?tab=matrix')}>
              Ma trận phân quyền <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          }
        >
          {!rooms.length ? (
            <Empty
              icon={<Building2 />}
              title="Chưa có phòng máy nào"
              action={
                <Button size="sm" variant="primary" onClick={() => navigate('/admin?tab=rooms')}>
                  Tạo phòng máy đầu tiên
                </Button>
              }
            >
              Tạo phòng máy trước để Agent đăng ký và phân công giảng viên phụ trách.
            </Empty>
          ) : (
            <>
              <div className="border-b border-line px-5 py-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span>
                    Tổng phân bổ trạng thái: <b className="num text-ink">{counts.ONLINE}</b> trực tuyến ·{' '}
                    <b className="num text-warn">{counts.LOCKED}</b> đang khóa ·{' '}
                    <b className="num text-info">{counts.IN_EXAM}</b> đang thi ·{' '}
                    <b className="num text-ink/70">{counts.OFFLINE}</b> ngoại tuyến
                  </span>
                  <span className="num font-medium text-ink">
                    {totalOnline}/{counts.total} kết nối
                  </span>
                </div>
                <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-line/60">
                  {(
                    [
                      ['Trực tuyến', counts.ONLINE, 'bg-ok'],
                      ['Đang khóa', counts.LOCKED, 'bg-warn'],
                      ['Đang thi', counts.IN_EXAM, 'bg-info'],
                      ['Ngoại tuyến', counts.OFFLINE, 'bg-muted/45'],
                    ] as const
                  )
                    .filter(([, n]) => n > 0)
                    .map(([label, n, cls]) => (
                      <div key={label} className={cx(cls, 'transition-[width] duration-500')} style={{ width: pct(n, counts.total) }} title={`${label}: ${n}`} />
                    ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="table-base min-w-[560px]">
                  <thead>
                    <tr>
                      <th>Phòng máy</th>
                      <th>Giảng viên phụ trách</th>
                      <th className="w-36">Kết nối</th>
                      <th className="w-[1%] whitespace-nowrap text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roomSnapshots.map(({ room, computers }) => {
                      const online = computers.length ? computers.filter((c) => c.status !== 'OFFLINE').length : room.onlineCount;
                      const total = computers.length || room.computerCount;
                      const offlineInRoom = computers.filter((c) => c.status === 'OFFLINE');
                      const hotInRoom = computers.filter((c) => c.status !== 'OFFLINE' && (c.latestMetrics?.cpuPercent ?? 0) > 85).length;
                      const inExam = computers.filter((c) => c.status === 'IN_EXAM').length;
                      return (
                        <tr key={room.id}>
                          <td>
                            <div className="font-semibold text-ink">{room.roomName}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-2xs text-muted">
                              <span className="font-mono">{room.ipSubnet || 'Chưa đặt dải IP'}</span>
                              {inExam > 0 && (
                                <Badge size="sm" tone="info">
                                  {inExam} đang thi
                                </Badge>
                              )}
                              {hotInRoom > 0 && (
                                <Badge size="sm" tone="crit">
                                  {hotInRoom} quá tải CPU
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td>
                            {!room.teacherUsernames?.length ? (
                              <Badge size="sm" tone="warn" dot>
                                Chưa phân công
                              </Badge>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {room.teacherUsernames.map((t) => (
                                  <Badge key={t} size="sm" tone="muted">
                                    <span className="font-mono">{t}</span>
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </td>
                          <td>
                            <div className="mb-1 flex items-center justify-between text-xs">
                              <span className={cx('num font-semibold', online ? 'text-ok' : 'text-muted')}>
                                {online}/{total}
                              </span>
                              <span className="num text-2xs text-muted">{pctLabel(online, total)}</span>
                            </div>
                            <ProgressBar value={total ? (online / total) * 100 : 0} thin tone={online ? 'ok' : 'muted'} />
                          </td>
                          <td className="text-right">
                            <div className="inline-flex flex-nowrap justify-end gap-1">
                              <Button size="xs" variant="soft" onClick={() => openRoomMonitor(room.id)} title={`Mở giám sát phòng ${room.roomName}`}>
                                Giám sát
                              </Button>
                              <Button
                                size="xs"
                                variant="ghost"
                                icon={<Zap className="h-3.5 w-3.5" />}
                                disabled={!offlineInRoom.length || wakingKey === `room-${room.id}`}
                                loading={wakingKey === `room-${room.id}`}
                                title={offlineInRoom.length ? `Bật ${offlineInRoom.length} máy ngoại tuyến (WoL)` : 'Không có máy ngoại tuyến'}
                                onClick={() => void wakeList(`room-${room.id}`, offlineInRoom)}
                              />
                              <Button
                                size="xs"
                                variant="ghost"
                                icon={<RotateCcw className="h-3.5 w-3.5" />}
                                disabled={!online}
                                title={online ? `Khởi động lại các máy đang bật của ${room.roomName}` : 'Không có máy nào đang bật'}
                                onClick={() => setCmd({ command: 'REBOOT', targets: computers })}
                              />
                              <Button
                                size="xs"
                                variant="ghost"
                                className="text-crit hover:bg-crit/10 hover:text-crit"
                                icon={<Power className="h-3.5 w-3.5" />}
                                disabled={!online}
                                title={online ? `Tắt các máy đang bật của ${room.roomName}` : 'Không có máy nào đang bật'}
                                onClick={() => setCmd({ command: 'SHUTDOWN', targets: computers })}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>

        {/* Kiểm soát chặt chẽ & Tuân thủ */}
        <Card title="Cần rà soát" icon={<ShieldCheck className="h-4 w-4" />} bodyClassName="space-y-2.5">
          <ComplianceList
            items={[
              {
                tone: userStats.unassignedTeachers.length ? 'warn' : 'ok',
                title: 'Phân công giảng viên',
                detail: userStats.unassignedTeachers.length
                  ? `${userStats.unassignedTeachers.length} giảng viên chưa được giao phòng (${userStats.unassignedTeachers.map((u) => u.username).join(', ')}).`
                  : 'Mọi giảng viên đã được gán phòng.',
                actionLabel: 'Phân công',
                onClick: () => navigate('/admin?tab=matrix'),
              },
              {
                tone: unassignedRooms.length ? 'warn' : 'ok',
                title: 'Phòng có người phụ trách',
                detail: unassignedRooms.length
                  ? `${unassignedRooms.length} phòng chưa gắn giảng viên (${unassignedRooms.map((r) => r.roomName).join(', ')}).`
                  : 'Mọi phòng máy đều có giảng viên quản lý.',
                actionLabel: 'Xem phòng',
                onClick: () => navigate('/admin?tab=matrix'),
              },
              {
                tone: unackedAlerts.length ? 'crit' : 'ok',
                title: 'Cảnh báo tài nguyên',
                detail: unackedAlerts.length ? `${unackedAlerts.length} cảnh báo vượt ngưỡng đang chờ xác nhận.` : 'Không có cảnh báo nào bị bỏ sót.',
                actionLabel: 'Kiểm tra',
                onClick: () => navigate('/alerts'),
              },
              {
                tone: agentVersions.length > 1 ? 'info' : 'muted',
                title: 'Phiên bản Agent',
                detail: agentVersions.length ? agentVersions.map(([ver, cnt]) => `${ver}: ${cnt} máy`).join(' · ') : 'Chưa có dữ liệu phiên bản Agent.',
                actionLabel: 'Chi tiết',
                onClick: () => navigate('/admin?tab=computers'),
              },
            ]}
          />
        </Card>
      </div>

      {/* Tài nguyên toàn hệ thống */}
      <SectionTitle className="mt-8">Hiệu năng & Tài nguyên toàn hệ thống</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          title="Trung bình toàn hệ thống"
          subtitle={withMetrics.length ? `Tổng hợp trên ${withMetrics.length} máy đang hoạt động ở mọi phòng` : 'Chưa có máy nào gửi chỉ số'}
          icon={<Gauge className="h-4 w-4" />}
        >
          <div className="space-y-4">
            <AvgRow icon={<Cpu />} label="CPU" value={avgCpu} />
            <AvgRow icon={<MemoryStick />} label="RAM" value={avgRam} />
            <AvgRow icon={<HardDrive />} label="Ổ đĩa" value={avgDisk} />
          </div>
          <div
            className={cx(
              'mt-5 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs',
              hotComputers.length ? 'border-crit/30 bg-crit/[0.07] text-crit' : 'border-line bg-surface2/60 text-muted',
            )}
          >
            <Activity className="h-3.5 w-3.5" />
            {hotComputers.length ? (
              <>
                <b className="num">{hotComputers.length}</b> máy toàn hệ thống quá tải CPU (&gt; 85%)
              </>
            ) : (
              'Không có máy trạm nào quá tải CPU'
            )}
          </div>
        </Card>
        <TopGlobalList
          title="CPU cao nhất toàn hệ thống"
          icon={<Cpu className="h-4 w-4" />}
          list={withMetrics}
          pick={(c) => c.latestMetrics!.cpuPercent}
          roomNameOf={roomNameOf}
        />
        <TopGlobalList
          title="RAM cao nhất toàn hệ thống"
          icon={<MemoryStick className="h-4 w-4" />}
          list={withMetrics}
          pick={(c) => c.latestMetrics!.ramPercent}
          warnAt={80}
          critAt={90}
          roomNameOf={roomNameOf}
        />
      </div>

      {/* Điều hành quản trị toàn cục + Nhật ký hệ thống */}
      <SectionTitle className="mt-8">Điều hành hệ thống & Kiểm toán</SectionTitle>
      <div className="grid gap-4 pb-4 lg:grid-cols-3">
        <Card
          title="Tác vụ Quản trị toàn hệ thống"
          subtitle={`${rooms.length} phòng · ${counts.total} máy`}
          icon={<ShieldCheck className="h-4 w-4" />}
          bodyClassName="p-2"
        >
          <div className="space-y-1">
            <QuickAction
              icon={<Zap className="h-[18px] w-[18px]" />}
              tone="ok"
              title="Bật toàn bộ máy ngoại tuyến (WoL)"
              desc={
                wakingKey === 'all'
                  ? 'Đang gửi gói Wake-on-LAN...'
                  : offlineComputers.length
                    ? `Gửi gói bật máy tới ${offlineComputers.length} máy đang tắt ở mọi phòng`
                    : 'Mọi máy trạm đều đang bật'
              }
              disabled={!offlineComputers.length || wakingKey === 'all'}
              onClick={() => void wakeList('all', offlineComputers)}
            />
            <QuickAction
              icon={<MessageSquareText className="h-[18px] w-[18px]" />}
              tone="info"
              title="Thông báo toàn hệ thống"
              desc={totalOnline ? `Gửi thông báo kỹ thuật tới ${totalOnline} máy đang kết nối` : 'Chưa có máy nào trực tuyến'}
              disabled={!totalOnline}
              onClick={() => setMsgTargets(allComputers)}
            />
            <QuickAction
              icon={<Lock className="h-[18px] w-[18px]" />}
              tone="warn"
              title="Khóa tất cả máy trạm"
              desc={counts.total ? `Khóa màn hình toàn bộ ${counts.total} máy ở mọi phòng` : 'Chưa có máy trạm nào'}
              disabled={!counts.total}
              onClick={() => setCmd({ command: 'LOCK_SCREEN', targets: allComputers })}
            />
            <QuickAction
              icon={<RotateCcw className="h-[18px] w-[18px]" />}
              tone="crit"
              title="Khởi động lại toàn hệ thống"
              desc={totalOnline ? `Khởi động lại ${totalOnline} máy đang bật (bỏ qua máy đang thi)` : 'Chưa có máy nào đang bật'}
              disabled={!totalOnline}
              onClick={() => setCmd({ command: 'REBOOT', targets: allComputers })}
            />
            <QuickAction
              icon={<Power className="h-[18px] w-[18px]" />}
              tone="crit"
              title="Tắt nguồn toàn bộ phòng máy"
              desc={totalOnline ? `Tắt ${totalOnline} máy đang kết nối trên toàn hệ thống` : 'Chưa có máy nào đang bật'}
              disabled={!totalOnline}
              onClick={() => setCmd({ command: 'SHUTDOWN', targets: allComputers })}
            />
            <div className="my-1 h-px bg-line" />
            <QuickAction
              icon={<SlidersHorizontal className="h-[18px] w-[18px]" />}
              tone="accent"
              title="Cấu hình ngưỡng cảnh báo"
              desc="Điều chỉnh ngưỡng CPU, RAM, Ổ đĩa áp dụng cho mọi máy trạm"
              onClick={() => navigate('/alerts')}
            />
            <QuickAction
              icon={<AlarmClock className="h-[18px] w-[18px]" />}
              tone="accent"
              title="Lịch vận hành & Tắt máy tự động"
              desc="Hẹn giờ bật/tắt máy, khóa/mở khóa màn hình trên tất cả phòng"
              onClick={() => navigate('/schedules')}
            />
            <QuickAction
              icon={<GraduationCap className="h-[18px] w-[18px]" />}
              tone="accent"
              title="Giám sát đào tạo"
              desc="Xem phiên làm việc, bài kiểm tra, bài tập và lớp học của mọi phòng (chỉ xem)"
              onClick={() => navigate('/training')}
            />
          </div>
        </Card>

        <Card
          className="lg:col-span-2"
          title="Nhật ký hoạt động toàn hệ thống"
          subtitle="Mọi tài khoản"
          icon={<History className="h-4 w-4" />}
          bodyClassName="p-0"
          actions={
            <Button size="sm" variant="ghost" onClick={() => navigate('/audit')}>
              Xem đầy đủ <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          }
        >
          {!logs ? (
            <div className="space-y-3 p-5">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="skeleton h-9" />
              ))}
            </div>
          ) : !logs.length ? (
            <Empty compact icon={<History />} title="Chưa có nhật ký hoạt động" />
          ) : (
            <ul className="divide-y divide-line">
              {logs.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-5 py-2.5">
                  <Avatar name={l.username} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">{l.username}</span>
                      <Badge size="sm" tone={AUDIT_ACTION_TONE[l.action] ?? 'muted'}>
                        {AUDIT_ACTION_LABEL[l.action] ?? l.action}
                      </Badge>
                      {l.targetComputerName && <span className="font-mono text-xs text-ink/85">{l.targetComputerName}</span>}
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
      </div>

      <CommandDialog command={cmd?.command ?? null} targets={cmd?.targets ?? []} onClose={() => setCmd(null)} onDone={() => void refresh()} />
      <MessageDialog targets={msgTargets} onClose={() => setMsgTargets(null)} onDone={() => void refresh()} />
    </Page>
  );
}

type ComplianceEntry = { tone: Tone; title: string; detail: string; actionLabel: string; onClick: () => void };
const COMPLIANCE_ORDER: Record<string, number> = { crit: 0, warn: 1, info: 2, muted: 3, accent: 3, ok: 4 };
const COMPLIANCE_LABEL: Partial<Record<Tone, string>> = { ok: 'Đạt', crit: 'Cần xử lý', warn: 'Lưu ý', info: 'Thông tin', muted: 'Thông tin' };

/** Việc cần xử lý lên đầu (đỏ → vàng → thông tin); các mục "Đạt" gom thành 1 dòng cuối cho gọn. */
function ComplianceList({ items }: { items: ComplianceEntry[] }) {
  const open = [...items].filter((i) => i.tone !== 'ok').sort((a, b) => COMPLIANCE_ORDER[a.tone] - COMPLIANCE_ORDER[b.tone]);
  const passed = items.filter((i) => i.tone === 'ok');
  return (
    <>
      {open.map((it) => (
        <div key={it.title} className={cx('rounded-xl border p-3', it.tone === 'crit' ? 'border-crit/35 bg-crit/[0.06]' : 'border-line bg-surface2/50')}>
          <div className="flex items-center gap-2">
            <Badge tone={it.tone} size="sm" dot className="shrink-0">
              {COMPLIANCE_LABEL[it.tone]}
            </Badge>
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink" title={it.title}>
              {it.title}
            </span>
            <button type="button" onClick={it.onClick} className="link shrink-0 text-xs font-medium">
              {it.actionLabel}
            </button>
          </div>
          <div className="mt-1 text-xs leading-relaxed text-muted">{it.detail}</div>
        </div>
      ))}
      {passed.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-line px-3 py-2.5 text-xs text-muted" title={passed.map((p) => `${p.title}: ${p.detail}`).join('\n')}>
          <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0 text-ok" />
          <span>
            <b className="font-semibold text-ink/85">Đạt:</b> {passed.map((p) => p.title).join(' · ')}
          </span>
        </div>
      )}
    </>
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
        <span className={cx('num text-sm font-semibold', t === 'crit' ? 'text-crit' : t === 'warn' ? 'text-warn' : 'text-ink')}>
          {value == null ? '—' : `${Math.round(value)}%`}
        </span>
      </div>
      <ProgressBar value={value} tone={value == null ? 'muted' : t === 'ok' ? 'accent' : t} />
    </div>
  );
}

const RANK = ['text-crit', 'text-warn', 'text-warn'];

function TopGlobalList({
  title,
  icon,
  list,
  pick,
  warnAt = 70,
  critAt = 85,
  roomNameOf,
}: {
  title: string;
  icon: ReactNode;
  list: Computer[];
  pick: (c: Computer) => number;
  warnAt?: number;
  critAt?: number;
  roomNameOf: (roomId: number) => string | undefined;
}) {
  const rows = [...list].sort((a, b) => pick(b) - pick(a)).slice(0, 5);
  return (
    <Card title={title} subtitle="Top 5 · mọi phòng" icon={icon}>
      {!rows.length ? (
        <Empty compact icon={<Monitor />} title="Chưa có máy trực tuyến" />
      ) : (
        <ul className="space-y-1.5">
          {rows.map((c, i) => {
            const v = pick(c);
            const tone = usageTone(v, warnAt, critAt);
            const rn = c.roomId != null ? roomNameOf(c.roomId) : undefined;
            return (
              <li key={c.id}>
                <Link
                  to={`/computers/${c.id}`}
                  title={`Xem chi tiết ${c.computerName}`}
                  className="group -mx-2 block rounded-lg px-2 py-1 transition-colors hover:bg-accent/[0.05]"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cx('num w-4 shrink-0 text-2xs font-semibold', RANK[i] ?? 'text-muted')}>{i + 1}</span>
                      <span className="truncate font-medium group-hover:text-accent">{c.computerName}</span>
                      {rn && <span className="truncate rounded bg-surface3 px-1.5 py-0.5 text-xs text-muted">{rn}</span>}
                    </span>
                    <span className={cx('num shrink-0 font-semibold', tone === 'crit' ? 'text-crit' : tone === 'warn' ? 'text-warn' : 'text-ink')}>
                      {Math.round(v)}%
                    </span>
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

function QuickAction({
  icon,
  tone,
  title,
  desc,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  tone: Tone;
  title: string;
  desc: string;
  onClick: () => void;
  disabled?: boolean;
}) {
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
