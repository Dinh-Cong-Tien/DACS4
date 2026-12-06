// "Giám sát đào tạo" (ADMIN, chỉ xem): phiên làm việc, bài kiểm tra, bài tập, lớp học của MỌI phòng.
// ADMIN quản trị toàn hệ thống; thao tác giảng dạy do giảng viên phụ trách thực hiện (Server trả 403 nếu ADMIN gọi).
// Chỉ gọi GET: /rooms/{id}/sessions, /exams?roomId=, /workspaces (thiếu roomId = mọi phòng được phép), /classes.
import { CalendarCheck, ChevronRight, ClipboardList, Eye, FolderKanban, GraduationCap, RefreshCw, UserRound } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { ClassGroup, ClassSession, ExamSummary, WorkspaceSummary } from '../api/types';
import { EmptySessionBadge, EmptySessionsToggle, useShowEmptySessions } from '../components/EmptySessionsToggle';
import { RoomPicker } from '../components/RoomPicker';
import { ExamStatusPill } from '../components/StatusPill';
import { Badge, Button, Callout, Card, Empty, ErrorState, Loading, Page, PageHeader, StatCard, Tabs, cx } from '../components/ui';
import { fmtMinutes } from '../lib/attendance';
import { fmtDateTime } from '../lib/format';
import { isEmptySession, splitEmptySessions } from '../lib/sessionFilter';
import { countSince, filterTraining, mergeNewest, parseTrainingTab, teacherOptions, type TrainingFilter, type TrainingTab } from '../lib/training';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';
import { WorkspaceStatusPill } from './Workspaces';

const SESSION_LIMIT = 50;

/** null = đang tải; { error } = lỗi; mảng = dữ liệu. */
type Slot<T> = T[] | null | { error: string };
const rowsOf = <T,>(s: Slot<T>): T[] => (Array.isArray(s) ? s : []);
const errOf = <T,>(s: Slot<T>): string | null => (s && !Array.isArray(s) ? s.error : null);

/** Gọi `fn` cho từng phòng; phòng lỗi bỏ qua – chỉ báo lỗi khi mọi phòng đều lỗi. */
async function perRoom<T>(roomIds: number[], fn: (roomId: number) => Promise<T[]>): Promise<T[][]> {
  const res = await Promise.allSettled(roomIds.map(fn));
  const ok = res.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (roomIds.length && !ok.length) throw (res[0] as PromiseRejectedResult).reason;
  return ok;
}

export default function Training() {
  const tm = useTerms();
  const navigate = useNavigate();
  const rooms = useComputers((s) => s.rooms);
  const roomsLoaded = useComputers((s) => s.roomsLoaded);
  const [params, setParams] = useSearchParams();
  const tab = parseTrainingTab(params.get('tab'));
  const setTab = (t: TrainingTab) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set('tab', t);
        return n;
      },
      { replace: true },
    );

  const [sessions, setSessions] = useState<Slot<ClassSession>>(null);
  const [exams, setExams] = useState<Slot<ExamSummary>>(null);
  const [workspaces, setWorkspaces] = useState<Slot<WorkspaceSummary>>(null);
  const [classes, setClasses] = useState<Slot<ClassGroup>>(null);
  const [loading, setLoading] = useState(false);
  // v1.18: Server trả createdByUsername. Server cũ chỉ có id người tạo bài tập (createdBy: number) → tra từ /users.
  const [userNames, setUserNames] = useState<Map<number, string>>(new Map());
  const [filter, setFilter] = useState<TrainingFilter>({ roomId: null, teacher: null });

  const roomIds = useMemo(() => rooms.map((r) => r.id), [rooms]);
  const roomName = useCallback((id: number | null | undefined) => rooms.find((r) => r.id === id)?.roomName, [rooms]);
  const wsTeacher = useCallback(
    (w: WorkspaceSummary) => w.createdByUsername ?? (w.createdBy == null ? null : userNames.get(w.createdBy) ?? null),
    [userNames],
  );
  const roomTeachers = useCallback((id: number | null | undefined) => rooms.find((r) => r.id === id)?.teacherUsernames ?? [], [rooms]);

  // Chỉ kết quả của lần tải mới nhất được ghi.
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!roomsLoaded) return; // chờ danh sách phòng (tránh hiện "trống" giả)
    const my = ++seq.current;
    setLoading(true);
    const fail = (e: unknown) => ({ error: errorMessage(e) });
    await Promise.all([
      api
        .users()
        .then((us) => my === seq.current && setUserNames(new Map(us.map((u) => [u.id, u.username]))))
        .catch(() => undefined),
      perRoom(roomIds, (id) => api.sessions(id, SESSION_LIMIT))
        .then((ls) => my === seq.current && setSessions(mergeNewest(ls, (s) => s.startedAt)))
        .catch((e) => my === seq.current && setSessions(fail(e))),
      perRoom(roomIds, (id) => api.exams(id).then((l) => l.map((e) => ({ ...e, roomId: e.roomId ?? id }))))
        .then((ls) => my === seq.current && setExams(mergeNewest(ls, (e) => e.startedAt ?? e.createdAt)))
        .catch((e) => my === seq.current && setExams(fail(e))),
      api
        .workspaces()
        .then((l) => my === seq.current && setWorkspaces(mergeNewest([l], (w) => w.startedAt ?? w.createdAt)))
        .catch((e) => my === seq.current && setWorkspaces(fail(e))),
      api
        .classes()
        .then((l) => my === seq.current && setClasses(mergeNewest([l], (c) => c.createdAt)))
        .catch((e) => my === seq.current && setClasses(fail(e))),
    ]);
    if (my === seq.current) setLoading(false);
  }, [roomIds, roomsLoaded]);

  useEffect(() => {
    const off = realtime.onConnected(load);
    if (!realtime.isConnected) void load();
    return off;
  }, [load]);

  // ---- lọc ----
  const teachers = useMemo(
    () =>
      teacherOptions([
        ...rooms.flatMap((r) => r.teacherUsernames ?? []),
        ...rowsOf(sessions).map((s) => s.startedByUsername),
        ...rowsOf(exams).map((e) => e.createdByUsername),
        ...rowsOf(workspaces).map((w) => wsTeacher(w)),
        ...rowsOf(classes).map((c) => c.ownerUsername),
      ]),
    [rooms, sessions, exams, workspaces, classes, wsTeacher],
  );
  const [showEmpty, setShowEmpty] = useShowEmptySessions();
  const fSessionsAll = useMemo(() => filterTraining(rowsOf(sessions), filter, (s) => s.roomId, (s) => s.startedByUsername), [sessions, filter]);
  const sessionSplit = useMemo(() => splitEmptySessions(fSessionsAll, showEmpty), [fSessionsAll, showEmpty]);
  const fSessions = sessionSplit.rows;
  const fExams = useMemo(
    () => filterTraining(rowsOf(exams), filter, (e) => e.roomId, (e) => e.createdByUsername ?? roomTeachers(e.roomId)),
    [exams, filter, roomTeachers],
  );
  const fWorkspaces = useMemo(() => filterTraining(rowsOf(workspaces), filter, (w) => w.roomId, (w) => wsTeacher(w)), [workspaces, filter, wsTeacher]);
  const fClasses = useMemo(() => filterTraining(rowsOf(classes), filter, () => null, (c) => c.ownerUsername), [classes, filter]);
  const filtered = filter.roomId != null || filter.teacher != null;

  // ---- ô tổng hợp (theo bộ lọc) ----
  // Buổi trống (đã kết thúc, không ai có mặt) không tính vào ô tổng hợp.
  const recentSessions = countSince(
    fSessionsAll.filter((s) => !isEmptySession(s)),
    (s) => s.startedAt,
    7,
  );
  const runningExams = fExams.filter((e) => e.status === 'ACTIVE' || e.status === 'ENDING').length;
  const runningWs = fWorkspaces.filter((w) => w.status === 'RUNNING' || w.status === 'COLLECTING').length;
  const tile = <T,>(s: Slot<T>, v: number) => (s == null ? '—' : errOf(s) ? '—' : v);

  return (
    <Page>
      <PageHeader
        title="Giám sát đào tạo"
        subtitle={`Theo dõi hoạt động giảng dạy của mọi phòng máy – chỉ xem. ${tm.Session}, ${tm.exam}, bài tập và lớp học do ${tm.manager} phụ trách điều hành.`}
        meta={
          <Badge tone="info" size="sm" icon={<Eye className="h-3 w-3" />}>
            Chế độ giám sát – chỉ xem
          </Badge>
        }
        actions={
          <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
            Làm mới
          </Button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard
          label={`${tm.Session} 7 ngày qua`}
          value={tile(sessions, recentSessions)}
          icon={<CalendarCheck />}
          hint={`${fSessionsAll.filter((s) => !s.endedAt).length} đang diễn ra`}
          onClick={() => setTab('sessions')}
          actionLabel={`Xem danh sách ${tm.session}`}
        />
        <StatCard
          label={`${tm.Exam} đang diễn ra`}
          value={tile(exams, runningExams)}
          icon={<ClipboardList />}
          tone={runningExams ? 'info' : 'muted'}
          hint={`${fExams.length} ${tm.exam} tất cả`}
          onClick={() => setTab('exams')}
          actionLabel={`Xem danh sách ${tm.exam}`}
        />
        <StatCard
          label="Bài tập đang chạy"
          value={tile(workspaces, runningWs)}
          icon={<FolderKanban />}
          tone={runningWs ? 'ok' : 'muted'}
          hint={`${fWorkspaces.length} bài tập tất cả`}
          onClick={() => setTab('workspaces')}
          actionLabel="Xem danh sách bài tập"
        />
        <StatCard
          label="Lớp học"
          value={tile(classes, fClasses.length)}
          icon={<GraduationCap />}
          hint={`${fClasses.reduce((n, c) => n + (c.studentCount ?? 0), 0)} ${tm.user}`}
          onClick={() => setTab('classes')}
          actionLabel="Xem danh sách lớp"
        />
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <span className="text-xs font-semibold text-muted">Phòng máy</span>
          <RoomPicker
            className="w-56"
            rooms={rooms}
            value={filter.roomId}
            allLabel={`Tất cả phòng (${rooms.length})`}
            ariaLabel="Lọc theo phòng máy"
            onChange={(id) => setFilter((f) => ({ ...f, roomId: id }))}
          />
        </div>
        <label className="grid gap-1">
          <span className="text-xs font-semibold text-muted">{tm.Manager}</span>
          <select
            className="field w-56"
            value={filter.teacher ?? ''}
            onChange={(e) => setFilter((f) => ({ ...f, teacher: e.target.value || null }))}
            aria-label={`Lọc theo ${tm.manager}`}
          >
            <option value="">Tất cả {tm.manager} ({teachers.length})</option>
            {teachers.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        {filtered && (
          <Button size="sm" variant="ghost" onClick={() => setFilter({ roomId: null, teacher: null })}>
            Xóa bộ lọc
          </Button>
        )}
        {tab === 'classes' && filter.roomId != null && (
          <span className="pb-2 text-xs text-muted">Lớp học không gắn với phòng – chỉ lọc theo {tm.manager}.</span>
        )}
      </div>

      <Tabs<TrainingTab>
        className="mb-4"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'sessions', label: tm.Session, icon: <CalendarCheck />, count: Array.isArray(sessions) ? fSessions.length : undefined },
          { key: 'exams', label: tm.Exam, icon: <ClipboardList />, count: Array.isArray(exams) ? fExams.length : undefined },
          { key: 'workspaces', label: 'Bài tập', icon: <FolderKanban />, count: Array.isArray(workspaces) ? fWorkspaces.length : undefined },
          { key: 'classes', label: 'Lớp học', icon: <GraduationCap />, count: Array.isArray(classes) ? fClasses.length : undefined },
        ]}
      />

      {!rooms.length && tab !== 'classes' && (
        <Callout tone="muted" className="mb-4">
          Chưa có phòng máy nào – tạo phòng trong trang Quản trị hệ thống.
        </Callout>
      )}

      {tab === 'sessions' && (
        <ListCard
          title={`Danh sách ${tm.session}`}
          subtitle={`Mới nhất ở trên · tối đa ${SESSION_LIMIT} ${tm.session} gần nhất mỗi phòng · bấm một dòng để xem báo cáo`}
          icon={<CalendarCheck className="h-4 w-4" />}
          slot={sessions}
          count={fSessions.length}
          emptyIcon={<CalendarCheck />}
          emptyTitle={
            sessionSplit.emptyCount && !showEmpty
              ? `Chỉ có ${sessionSplit.emptyCount} ${tm.session} trống${filtered ? ' phù hợp bộ lọc' : ''}`
              : filtered
                ? `Không có ${tm.session} phù hợp bộ lọc`
                : `Chưa có ${tm.session} nào`
          }
          actions={<EmptySessionsToggle count={sessionSplit.emptyCount} show={showEmpty} onChange={setShowEmpty} />}
          onRetry={() => void load()}
        >
          <table className="table-base min-w-[960px]">
            <thead>
              <tr>
                <th>{tm.Session}</th>
                <th>Phòng</th>
                <th>Lớp</th>
                <th>Người bắt đầu</th>
                <th>Bắt đầu</th>
                <th>Kết thúc</th>
                <th className="text-right">Có mặt</th>
                <th className="w-10">
                  <span className="sr-only">Mở báo cáo</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {fSessions.map((s) => {
                const open = !s.endedAt;
                const empty = isEmptySession(s);
                return (
                  <tr key={s.id} className={cx('group cursor-pointer', empty && 'opacity-60')} onClick={() => navigate(`/sessions/${s.id}`)} title={`Mở báo cáo ${tm.session}`}>
                    <td className="max-w-[300px]">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium text-ink transition group-hover:text-accent">{s.title}</span>
                        {open && (
                          <Badge tone="ok" size="sm" dot pulse>
                            Đang diễn ra
                          </Badge>
                        )}
                        {empty && <EmptySessionBadge />}
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-sm">{s.roomName ?? roomName(s.roomId) ?? `#${s.roomId}`}</td>
                    <td className={cx('text-sm', !s.className && 'text-muted')}>{s.className ?? '—'}</td>
                    <td className="text-sm">
                      <Teacher name={s.startedByUsername} />
                    </td>
                    <td className="num whitespace-nowrap text-sm">{fmtDateTime(s.startedAt)}</td>
                    <td className="num whitespace-nowrap text-sm">
                      {open ? <span className="text-muted">—</span> : fmtDateTime(s.endedAt)}
                      {s.durationMinutes != null && <div className="text-2xs text-muted">{fmtMinutes(s.durationMinutes)}</div>}
                    </td>
                    <td className="num whitespace-nowrap text-right text-sm">
                      {s.presentCount != null ? (
                        <>
                          {s.presentCount}
                          {s.totalComputers ? <span className="text-muted">/{s.totalComputers}</span> : null}
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="text-right">
                      <ChevronRight className="ml-auto h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ListCard>
      )}

      {tab === 'exams' && (
        <ListCard
          title={`Danh sách ${tm.exam}`}
          subtitle="Mới nhất ở trên · bấm một dòng để xem bảng theo dõi và kết quả"
          icon={<ClipboardList className="h-4 w-4" />}
          slot={exams}
          count={fExams.length}
          emptyIcon={<ClipboardList />}
          emptyTitle={filtered ? `Không có ${tm.exam} phù hợp bộ lọc` : `Chưa có ${tm.exam} nào`}
          onRetry={() => void load()}
        >
          <table className="table-base min-w-[860px]">
            <thead>
              <tr>
                <th className="w-14 text-right">Mã</th>
                <th className="min-w-[240px]">Tiêu đề</th>
                <th>Phòng</th>
                <th className="w-32">Trạng thái</th>
                <th>Người tạo</th>
                <th>Bắt đầu</th>
                <th className="w-20 text-right">Bài nộp</th>
                <th className="w-10">
                  <span className="sr-only">Mở</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {fExams.map((e) => {
                const assigned = roomTeachers(e.roomId);
                return (
                  <tr key={e.id} className="group cursor-pointer" onClick={() => navigate(`/exams/${e.id}`)} title="Mở bảng theo dõi và kết quả">
                    <td className="num text-right text-xs text-muted">#{e.id}</td>
                    <td>
                      <span className="font-semibold text-ink transition group-hover:text-accent">{e.title}</span>
                      <div className="text-2xs text-muted">{e.durationMinutes} phút</div>
                    </td>
                    <td className="whitespace-nowrap text-sm">{roomName(e.roomId) ?? (e.roomId != null ? `#${e.roomId}` : '—')}</td>
                    <td>
                      <ExamStatusPill status={e.status} />
                    </td>
                    <td className="text-sm">
                      {e.createdByUsername ? (
                        <Teacher name={e.createdByUsername} />
                      ) : assigned.length ? (
                        <span className="text-muted" title={`${tm.Manager} được phân công phòng`}>
                          {assigned.join(', ')}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="num whitespace-nowrap text-xs text-muted">{e.startedAt ? fmtDateTime(e.startedAt) : 'Chưa bắt đầu'}</td>
                    <td className={cx('num text-right', e.status === 'DRAFT' || !e.submissionCount ? 'text-muted' : 'font-semibold')}>
                      {e.status === 'DRAFT' ? '—' : e.submissionCount}
                    </td>
                    <td className="text-right">
                      <ChevronRight className="ml-auto h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ListCard>
      )}

      {tab === 'workspaces' && (
        <ListCard
          title="Danh sách bài tập"
          subtitle="Mới nhất ở trên · bấm một dòng để xem tiến độ từng máy và tải bài nộp"
          icon={<FolderKanban className="h-4 w-4" />}
          slot={workspaces}
          count={fWorkspaces.length}
          emptyIcon={<FolderKanban />}
          emptyTitle={filtered ? 'Không có bài tập phù hợp bộ lọc' : 'Chưa có bài tập nào'}
          onRetry={() => void load()}
        >
          <table className="table-base min-w-[860px]">
            <thead>
              <tr>
                <th className="w-14 text-right">Mã</th>
                <th className="min-w-[220px]">Tên bài</th>
                <th>Phòng</th>
                <th className="w-32">Trạng thái</th>
                <th>Người tạo</th>
                <th>Phát lúc</th>
                <th className="w-24 text-right">Đã nộp</th>
                <th className="w-10">
                  <span className="sr-only">Mở</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {fWorkspaces.map((w) => (
                <tr key={w.id} className="group cursor-pointer" onClick={() => navigate(`/workspaces/${w.id}`)} title="Mở chi tiết bài tập">
                  <td className="num text-right text-xs text-muted">#{w.id}</td>
                  <td>
                    <span className="font-semibold text-ink transition group-hover:text-accent">{w.title}</span>
                    <div className="text-2xs text-muted">{w.durationMinutes} phút</div>
                  </td>
                  <td className="whitespace-nowrap text-sm">{roomName(w.roomId) ?? `#${w.roomId}`}</td>
                  <td>
                    <WorkspaceStatusPill status={w.status} />
                  </td>
                  <td className="text-sm">
                    <Teacher name={wsTeacher(w)} />
                  </td>
                  <td className="num whitespace-nowrap text-xs text-muted">{w.startedAt ? fmtDateTime(w.startedAt) : 'Chưa phát'}</td>
                  <td className={cx('num whitespace-nowrap text-right', w.status === 'DRAFT' || !w.counts?.submitted ? 'text-muted' : 'font-semibold')}>
                    {w.status === 'DRAFT' ? (
                      '—'
                    ) : (
                      <>
                        {w.counts?.submitted ?? 0}
                        <span className="font-normal text-muted">/{w.counts?.total ?? 0}</span>
                      </>
                    )}
                  </td>
                  <td className="text-right">
                    <ChevronRight className="ml-auto h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ListCard>
      )}

      {tab === 'classes' && (
        <ListCard
          title="Danh sách lớp học"
          subtitle={`Mọi lớp trong hệ thống · bấm một dòng để xem danh sách ${tm.user}, chuyên cần và thống kê`}
          icon={<GraduationCap className="h-4 w-4" />}
          slot={classes}
          count={fClasses.length}
          emptyIcon={<GraduationCap />}
          emptyTitle={filtered ? 'Không có lớp phù hợp bộ lọc' : 'Chưa có lớp học nào'}
          onRetry={() => void load()}
        >
          <table className="table-base min-w-[760px]">
            <thead>
              <tr>
                <th>Tên lớp</th>
                <th>{tm.Manager} phụ trách</th>
                <th className="text-right">Số người</th>
                <th className="text-right">Đã kích hoạt</th>
                <th>Ngày tạo</th>
                <th className="w-10">
                  <span className="sr-only">Mở</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {fClasses.map((c) => (
                <tr key={c.id} className="group cursor-pointer" onClick={() => navigate(`/classes/${c.id}`)} title="Mở chi tiết lớp">
                  <td>
                    <span className="font-semibold text-ink transition group-hover:text-accent">{c.name}</span>
                  </td>
                  <td className="text-sm">
                    <Teacher name={c.ownerUsername} />
                  </td>
                  <td className="num text-right text-sm">{c.studentCount}</td>
                  <td className="num text-right text-sm">
                    {c.activatedCount}
                    <span className="text-muted">/{c.studentCount}</span>
                  </td>
                  <td className="num whitespace-nowrap text-xs text-muted">{c.createdAt ? fmtDateTime(c.createdAt) : '—'}</td>
                  <td className="text-right">
                    <ChevronRight className="ml-auto h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ListCard>
      )}
    </Page>
  );
}

function Teacher({ name }: { name: string | null | undefined }) {
  if (!name) return <span className="text-muted">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-ink/90">
      <UserRound className="h-3.5 w-3.5 text-muted" />
      {name}
    </span>
  );
}

function ListCard<T>({
  title,
  subtitle,
  icon,
  slot,
  count,
  emptyIcon,
  emptyTitle,
  onRetry,
  actions,
  children,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  slot: Slot<T>;
  count: number;
  emptyIcon: ReactNode;
  emptyTitle: string;
  onRetry: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const err = errOf(slot);
  return (
    <Card title={title} subtitle={subtitle} icon={icon} bodyClassName="p-0" actions={actions}>
      {err ? (
        <ErrorState title="Không tải được dữ liệu" message={err} onRetry={onRetry} />
      ) : slot == null ? (
        <Loading />
      ) : !count ? (
        <Empty icon={emptyIcon} title={emptyTitle} />
      ) : (
        <div className="overflow-x-auto">{children}</div>
      )}
    </Card>
  );
}
