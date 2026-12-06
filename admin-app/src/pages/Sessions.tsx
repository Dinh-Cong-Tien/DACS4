// Trang "Buổi học" (v1.6 F4): danh sách buổi học của phòng đang chọn (mới nhất trước) → báo cáo từng buổi.
import { CalendarCheck, ChevronRight, CirclePlay, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { ClassSession } from '../api/types';
import { EmptySessionBadge, EmptySessionsToggle, useShowEmptySessions } from '../components/EmptySessionsToggle';
import { StartSessionDialog } from '../components/SessionBanner';
import { Badge, Button, Callout, Card, Empty, ErrorState, Loading, Page, PageHeader, cx } from '../components/ui';
import { fmtMinutes } from '../lib/attendance';
import { fmtDateTime } from '../lib/format';
import { isEmptySession, splitEmptySessions } from '../lib/sessionFilter';
import { useComputers } from '../store/computerStore';
import { useRoomExtras } from '../store/roomExtrasStore';
import { useTerms } from '../store/termsStore';

const LIMIT = 50;

export default function Sessions() {
  const tm = useTerms();
  const roomId = useComputers((s) => s.roomId);
  const room = useComputers((s) => s.rooms.find((r) => r.id === s.roomId));
  const active = useRoomExtras((s) => s.session);
  const navigate = useNavigate();
  const [list, setList] = useState<ClassSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [showEmpty, setShowEmpty] = useShowEmptySessions();
  const split = useMemo(() => (list ? splitEmptySessions(list, showEmpty) : null), [list, showEmpty]);
  const listRef = useRef(list);
  listRef.current = list;
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (roomId == null) return;
    const my = ++seq.current;
    setLoading(true);
    try {
      const l = await api.sessions(roomId, LIMIT);
      if (my !== seq.current) return;
      setList(l);
      setError(null);
      setRefreshError(null);
    } catch (e) {
      if (my !== seq.current) return;
      if (listRef.current) setRefreshError(errorMessage(e));
      else setError(errorMessage(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    seq.current++;
    setList(null);
    setError(null);
    const off = realtime.onConnected(load);
    if (!realtime.isConnected) void load();
    return off;
  }, [load]);
  // Buổi bắt đầu / kết thúc (banner, lịch hẹn giờ, máy khác) → làm mới.
  const activeId = active?.id ?? null;
  useEffect(() => {
    if (listRef.current) void load();
  }, [activeId, load]);

  return (
    <Page>
      <PageHeader
        title={tm.Session}
        subtitle={`${room?.roomName ?? '—'} · Điểm danh tự động theo máy và tài khoản Windows; báo cáo tổng kết xuất được Excel / PDF.`}
        meta={
          list &&
          split && (
            <Badge tone="muted" size="sm">
              <span className="num">{split.rows.length}</span> {list.length >= LIMIT ? `${tm.session} gần nhất` : tm.session}
            </Badge>
          )
        }
        actions={
          <>
            <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
              Làm mới
            </Button>
            <Button variant="primary" icon={<CirclePlay className="h-4 w-4" />} disabled={roomId == null || !!active} onClick={() => setStarting(true)} title={active ? `Phòng đang có ${tm.session} diễn ra – kết thúc ${tm.session} đó trước khi bắt đầu ${tm.session} mới` : 'Bắt đầu điểm danh cho phòng này'}>
              Bắt đầu {tm.session}
            </Button>
          </>
        }
      />
      {refreshError && (
        <Callout tone="warn" className="mb-4">
          Không làm mới được danh sách {tm.session}: {refreshError}
        </Callout>
      )}
      <Card title={`Danh sách ${tm.session}`} subtitle="Mới nhất ở trên · bấm vào một dòng để mở báo cáo điểm danh" icon={<CalendarCheck className="h-4 w-4" />} bodyClassName="p-0"
        actions={split && <EmptySessionsToggle count={split.emptyCount} show={showEmpty} onChange={setShowEmpty} />}>
        {error && !list ? (
          <ErrorState title={`Không tải được danh sách ${tm.session}`} message={error} onRetry={() => void load()} />
        ) : !list || !split ? (
          <Loading />
        ) : list.length && !split.rows.length ? (
          <Empty
            icon={<CalendarCheck />}
            title={`Chỉ có ${split.emptyCount} ${tm.session} trống`}
            action={
              <Button size="sm" onClick={() => setShowEmpty(true)}>
                Hiện {tm.session} trống
              </Button>
            }
          >
            Các {tm.session} này đã kết thúc mà không máy nào có mặt (thường do bấm nhầm hoặc kiểm thử) nên đang được ẩn.
          </Empty>
        ) : !list.length ? (
          <Empty icon={<CalendarCheck />} title={`Chưa có ${tm.session} nào`}>
            Bấm “Bắt đầu {tm.session}” (ở đây hoặc trên trang Giám sát) – hệ thống tự điểm danh các máy.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[820px]">
              <thead>
                <tr>
                  <th>{tm.Session}</th>
                  <th>Bắt đầu</th>
                  <th>Kết thúc</th>
                  <th>Thời lượng</th>
                  <th className="text-right">Có mặt</th>
                  <th>Người bắt đầu</th>
                  <th className="w-10">
                    <span className="sr-only">Mở báo cáo</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {split.rows.map((s) => {
                  const open = !s.endedAt;
                  const empty = isEmptySession(s);
                  const mins = s.durationMinutes ?? (open ? (Date.now() - Date.parse(s.startedAt)) / 60000 : null);
                  return (
                    <tr key={s.id} className={cx('group cursor-pointer', empty && 'opacity-60')} onClick={() => navigate(`/sessions/${s.id}`)} title={`Mở báo cáo ${tm.session}`}>
                      <td className="max-w-[340px]">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium text-ink transition group-hover:text-accent">{s.title}</span>
                          {open && (
                            <Badge tone="ok" size="sm" dot pulse>
                              Đang diễn ra
                            </Badge>
                          )}
                          {empty && <EmptySessionBadge />}
                        </div>
                        {s.className && <div className="truncate text-2xs text-muted">Lớp {s.className}</div>}
                      </td>
                      <td className="num whitespace-nowrap text-sm">{fmtDateTime(s.startedAt)}</td>
                      <td className="num whitespace-nowrap text-sm">{open ? '—' : fmtDateTime(s.endedAt)}</td>
                      <td className="whitespace-nowrap text-sm">{fmtMinutes(mins)}</td>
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
                      <td className="text-sm text-muted">{s.startedByUsername ?? '—'}</td>
                      <td className="text-right">
                        <ChevronRight className="ml-auto h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {roomId != null && <StartSessionDialog open={starting} onClose={() => setStarting(false)} roomId={roomId} />}
    </Page>
  );
}
