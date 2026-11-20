// Trang "Hẹn giờ" (v1.6 F3, docs/06 Mục 6.12): lịch tự động của phòng đang chọn – bật máy, tắt máy, khóa, ca thi,
// buổi học, chế độ tập trung. Server chạy lịch (ScheduleRunner); trang này chỉ quản lý + xem kết quả (/topic/schedules).
import {
  AlarmClock,
  CalendarCheck,
  CalendarX,
  ClipboardCheck,
  ClipboardX,
  Focus,
  Lock,
  Pencil,
  Play,
  Plus,
  Power,
  RefreshCw,
  ShieldOff,
  Trash2,
  Unlock,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { Schedule, ScheduleAction, ScheduleInput, ScheduleRunEvent } from '../api/types';
import { ScheduleFormModal } from '../components/ScheduleFormModal';
import { Badge, Button, Card, Callout, ConfirmDialog, Empty, ErrorState, Loading, Page, PageHeader, TONE_TEXT, Toggle, cx, toast } from '../components/ui';
import { fmtDateTime } from '../lib/format';
import { SCHEDULE_ACTIONS, formatNextRun, formatRecurrence, fmtScheduleResult } from '../lib/schedule';
import { isAdmin, useAuth } from '../store/authStore';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';

export const ACTION_ICON: Record<ScheduleAction, ReactNode> = {
  WAKE_ON_LAN: <Zap />,
  SHUTDOWN: <Power />,
  LOCK_SCREEN: <Lock />,
  UNLOCK_SCREEN: <Unlock />,
  START_EXAM: <ClipboardCheck />,
  END_EXAM: <ClipboardX />,
  START_SESSION: <CalendarCheck />,
  END_SESSION: <CalendarX />,
  FOCUS_ON: <Focus />,
  FOCUS_OFF: <ShieldOff />,
};

export function ActionChip({ action }: { action: ScheduleAction }) {
  useTerms(); // nhãn hành động đổi theo bộ từ
  const m = SCHEDULE_ACTIONS[action];
  return (
    <span className="inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-surface2 px-2 text-xs font-medium text-ink/90 [&>svg]:h-3.5 [&>svg]:w-3.5">
      <span className={cx('[&>svg]:h-3.5 [&>svg]:w-3.5', TONE_TEXT[m.tone])}>{ACTION_ICON[action]}</span>
      {m.label}
    </span>
  );
}

const toInput = (s: Schedule): ScheduleInput => ({
  roomId: s.roomId,
  name: s.name,
  action: s.action,
  daysOfWeek: s.daysOfWeek,
  runDate: s.runDate,
  runTime: s.runTime.slice(0, 5),
  examId: s.examId,
  params: s.params,
  enabled: s.enabled,
});

/** Kết quả lần chạy: "Bỏ lỡ…" / lỗi → vàng; còn lại xám. */
const resultTone = (r: string | null) => (!r ? 'muted' : /bỏ lỡ|lỗi|không|thất bại|từ chối/i.test(r) ? 'warn' : 'ok');

export default function Schedules() {
  const tm = useTerms();
  const roomId = useComputers((s) => s.roomId);
  const room = useComputers((s) => s.rooms.find((r) => r.id === s.roomId));
  const admin = isAdmin(useAuth((s) => s.user));
  const [list, setList] = useState<Schedule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<{ edit: Schedule | null; preset?: Partial<ScheduleInput> } | null>(null);
  const [confirm, setConfirm] = useState<{ s: Schedule; kind: 'run' | 'delete' } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const seq = useRef(0);
  const listRef = useRef(list);
  listRef.current = list;
  const load = useCallback(async () => {
    if (roomId == null) return;
    const my = ++seq.current;
    setLoading(true);
    try {
      const l = await api.schedules(roomId);
      if (my !== seq.current) return;
      setList(l.filter((x) => x.roomId === roomId));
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
    setRefreshError(null);
    const off = realtime.onConnected(load);
    if (!realtime.isConnected) void load();
    // Kết quả lần chạy (Server publish sau mỗi lần chạy) → cập nhật dòng + tải lại "lần chạy tới".
    let reloadTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = realtime.subscribe('/topic/schedules', (e: ScheduleRunEvent) => {
      if (e.roomId !== roomId) return;
      if (e.deleted) {
        setList((cur) => cur?.filter((x) => x.id !== e.scheduleId) ?? cur);
        return;
      }
      setList(
        (cur) =>
          cur?.map((x) => {
            if (x.id !== e.scheduleId) return x;
            const n = { ...x };
            if (e.lastRunAt !== undefined) n.lastRunAt = e.lastRunAt;
            if (e.lastResult !== undefined) n.lastResult = e.lastResult;
            if (e.enabled !== undefined) n.enabled = e.enabled;
            if (e.nextRunAt !== undefined) n.nextRunAt = e.nextRunAt;
            return n;
          }) ?? cur,
      );
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => void load(), 800);
    });
    return () => {
      off();
      unsub();
      if (reloadTimer) clearTimeout(reloadTimer);
    };
  }, [load, roomId]);

  const locked = (s: Schedule) => s.action === 'SHUTDOWN' && !admin;

  const toggle = async (s: Schedule) => {
    setBusy(s.id);
    try {
      const updated = await api.updateSchedule(s.id, { ...toInput(s), enabled: !s.enabled });
      setList((cur) => cur?.map((x) => (x.id === s.id ? { ...x, ...updated } : x)) ?? cur);
    } catch (e) {
      toast('error', 'Không đổi được trạng thái lịch', errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const runConfirmed = async () => {
    if (!confirm) return;
    const { s, kind } = confirm;
    setBusy(s.id);
    try {
      if (kind === 'run') {
        const r = await api.runScheduleNow(s.id);
        toast('success', `Đã chạy “${s.name}”`, r?.lastResult ? fmtScheduleResult(r.lastResult) : 'Lệnh đã được gửi tới các máy trong phòng.');
        if (r) setList((cur) => cur?.map((x) => (x.id === s.id ? { ...x, ...r } : x)) ?? cur);
      } else {
        await api.deleteSchedule(s.id);
        setList((cur) => cur?.filter((x) => x.id !== s.id) ?? cur);
        toast('success', 'Đã xóa lịch', s.name);
      }
      setConfirm(null);
    } catch (e) {
      toast('error', kind === 'run' ? 'Không chạy được lịch' : 'Không xóa được lịch', errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const enabled = list?.filter((s) => s.enabled).length ?? 0;

  return (
    <Page>
      <PageHeader
        title="Hẹn giờ"
        subtitle={`${room?.roomName ?? '—'} · Máy chủ tự gửi lệnh tới cả phòng đúng giờ hẹn; lịch trễ quá 5 phút sẽ được bỏ qua.`}
        meta={
          list && (
            <>
              <Badge tone="muted" size="sm">
                <span className="num">{list.length}</span> lịch
              </Badge>
              {list.length > 0 && (
                <Badge tone={enabled ? 'ok' : 'muted'} size="sm" dot={enabled > 0}>
                  {enabled ? (
                    <>
                      <span className="num">{enabled}</span> đang bật
                    </>
                  ) : (
                    'Tất cả đang tắt'
                  )}
                </Badge>
              )}
            </>
          )
        }
        actions={
          <>
            <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
              Làm mới
            </Button>
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ edit: null })} disabled={roomId == null} title={roomId == null ? 'Chọn phòng máy trước' : undefined}>
              Tạo lịch
            </Button>
          </>
        }
      />

      {refreshError && (
        <Callout tone="warn" className="mb-4">
          Không làm mới được danh sách lịch: {refreshError}
        </Callout>
      )}

      <Card title="Lịch tự động" subtitle="Dùng công tắc để tạm dừng / bật lại lịch · “Chạy ngay” không làm thay đổi lịch hẹn" icon={<AlarmClock className="h-4 w-4" />} bodyClassName="p-0">
        {error && !list ? (
          <ErrorState title="Không tải được danh sách lịch" message={error} onRetry={() => void load()} />
        ) : !list ? (
          <Loading />
        ) : !list.length ? (
          <Empty
            icon={<AlarmClock />}
            title="Chưa có lịch nào"
            action={
              <Button variant="primary" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setForm({ edit: null })}>
                Tạo lịch
              </Button>
            }
          >
            Ví dụ: bật máy lúc 6:45 sáng từ thứ Hai đến thứ Sáu, tắt máy lúc 17:30 cuối ngày, bật kiểm soát ứng dụng đầu giờ thực hành.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[780px]">
              <thead>
                <tr>
                  <th className="w-12">Bật</th>
                  <th>Tên lịch</th>
                  <th>Hành động</th>
                  <th>Lịch chạy</th>
                  <th>Kết quả lần trước</th>
                  <th className="w-[1%] text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id} className={cx(!s.enabled && 'opacity-60')}>
                    <td>
                      <span className="inline-flex" title={locked(s) ? 'Chỉ quản trị viên được bật/tắt lịch tắt máy' : s.enabled ? 'Tạm dừng lịch này' : 'Bật lại lịch này'}>
                        <Toggle
                          checked={s.enabled}
                          onChange={() => void toggle(s)}
                          disabled={busy === s.id || locked(s)}
                          label={s.enabled ? `Tắt lịch ${s.name}` : `Bật lịch ${s.name}`}
                        />
                      </span>
                    </td>
                    <td className="max-w-[200px]">
                      <div className="truncate font-medium text-ink" title={s.name}>
                        {s.name}
                      </div>
                      <div className="truncate text-2xs text-muted">
                        {s.examId != null && s.examTitle ? (
                          <>
                            {tm.Exam}:{' '}
                            <Link to={`/exams/${s.examId}`} className="text-ink/80 hover:text-accent hover:underline" title={`Mở ${tm.exam}`}>
                              {s.examTitle}
                            </Link>
                          </>
                        ) : s.params?.title ? (
                          `${tm.Session}: ${s.params.title}`
                        ) : s.createdByUsername ? (
                          `Tạo bởi ${s.createdByUsername}`
                        ) : (
                          ''
                        )}
                      </div>
                    </td>
                    <td>
                      <ActionChip action={s.action} />
                    </td>
                    <td className="whitespace-nowrap">
                      <div className="num text-sm font-semibold">{formatRecurrence(s)}</div>
                      <div className="text-2xs text-muted">{s.enabled ? (s.nextRunAt ? <>Lần tới: {formatNextRun(s.nextRunAt)}</> : 'Không còn lần chạy nào') : 'Đang tạm dừng'}</div>
                    </td>
                    <td className="max-w-[200px]">
                      {s.lastResult ? (
                        <>
                          <div className={cx('truncate text-xs', resultTone(s.lastResult) === 'warn' ? 'text-warn' : 'text-ink/85')} title={fmtScheduleResult(s.lastResult)}>
                            {fmtScheduleResult(s.lastResult)}
                          </div>
                          <div className="num text-2xs text-muted">{fmtDateTime(s.lastRunAt)}</div>
                        </>
                      ) : (
                        <span className="text-xs text-muted">Chưa chạy lần nào</span>
                      )}
                    </td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <Button
                          size="xs"
                          variant="soft"
                          icon={<Play className="h-3 w-3" />}
                          disabled={busy === s.id || locked(s)}
                          onClick={() => setConfirm({ s, kind: 'run' })}
                          title={locked(s) ? 'Chỉ quản trị viên chạy được lịch tắt máy' : 'Chạy lịch này ngay bây giờ'}
                          aria-label={`Chạy ngay ${s.name}`}
                        />
                        <Button
                          size="xs"
                          variant="ghost"
                          icon={<Pencil className="h-3 w-3" />}
                          disabled={locked(s)}
                          onClick={() => setForm({ edit: s })}
                          aria-label={`Sửa ${s.name}`}
                          title={locked(s) ? 'Chỉ quản trị viên sửa được lịch tắt máy' : 'Sửa lịch'}
                        />
                        <Button
                          size="xs"
                          variant="ghost"
                          className="hover:!text-crit"
                          icon={<Trash2 className="h-3 w-3" />}
                          disabled={busy === s.id || locked(s)}
                          onClick={() => setConfirm({ s, kind: 'delete' })}
                          aria-label={`Xóa ${s.name}`}
                          title={locked(s) ? 'Chỉ quản trị viên xóa được lịch tắt máy' : 'Xóa lịch'}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {roomId != null && form && (
        <ScheduleFormModal
          roomId={roomId}
          edit={form.edit}
          onClose={() => setForm(null)}
          onSaved={(saved) => {
            setForm(null);
            setList((cur) => {
              if (!cur) return cur;
              const i = cur.findIndex((x) => x.id === saved.id);
              return i >= 0 ? cur.map((x) => (x.id === saved.id ? saved : x)) : [...cur, saved];
            });
            void load();
          }}
        />
      )}

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === 'run' ? `Chạy “${confirm.s.name}” ngay?` : `Xóa lịch “${confirm?.s.name}”?`}
        confirmText={confirm?.kind === 'run' ? 'Chạy ngay' : 'Xóa lịch'}
        danger={confirm?.kind === 'delete' || confirm?.s.action === 'SHUTDOWN'}
        loading={busy != null && busy === confirm?.s.id}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void runConfirmed()}
      >
        {confirm?.kind === 'run' ? (
          <>
            Lệnh <b>{SCHEDULE_ACTIONS[confirm.s.action].label.toLowerCase()}</b> sẽ được gửi ngay tới mọi máy của <b>{room?.roomName}</b>
            {confirm.s.action === 'SHUTDOWN' && ' (máy đang thi được bỏ qua)'}. Lịch hẹn giờ không thay đổi.
          </>
        ) : (
          <>Lịch sẽ bị xóa vĩnh viễn và không chạy nữa. Nếu chỉ muốn tạm dừng, hãy tắt công tắc của lịch.</>
        )}
      </ConfirmDialog>
    </Page>
  );
}
