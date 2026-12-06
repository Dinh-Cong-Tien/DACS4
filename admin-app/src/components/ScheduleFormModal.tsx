// Form tạo / sửa lịch hẹn giờ (v1.6 F3). Tham số theo hành động: ca thi, lời nhắn khóa, tiêu đề buổi học,
// chính sách tập trung (dùng chung FocusPolicyForm của F5). SHUTDOWN ẩn với giảng viên.
import { AlarmClock, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { ExamSummary, Schedule, ScheduleAction, ScheduleInput } from '../api/types';
import { DAYS, DAY_SHORT, SCHEDULE_ACTIONS, SCHEDULE_TEMPLATES, actionsFor, formatRecurrence, paramsFor, validateSchedule } from '../lib/schedule';
import { isAdmin, useAuth } from '../store/authStore';
import { useComputers } from '../store/computerStore';
import { useTerms, type TermsView } from '../store/termsStore';
import { FocusPolicyForm } from './FocusMode';
import { Button, Modal, Segmented, cx, toast } from './ui';

const pad = (n: number) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function blank(roomId: number): ScheduleInput {
  return { roomId, name: '', action: 'WAKE_ON_LAN', daysOfWeek: [1, 2, 3, 4, 5], runDate: null, runTime: '07:00', examId: null, params: null, enabled: true };
}

function Field({ label, error, children, hint }: { label: string; error?: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold text-ink">{label}</div>
      {children}
      {error ? <p className="mt-1 text-xs text-crit">{error}</p> : hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

/** Giải thích ngắn từng hành động – mô tả đúng việc hệ thống làm, dùng từ theo "Môi trường sử dụng". */
function actionExplanation(a: ScheduleAction, t: TermsView): string {
  switch (a) {
    case 'WAKE_ON_LAN':
      return 'Gửi gói Wake-on-LAN bật các máy đang tắt của phòng (máy cần bật Wake-on-LAN trong BIOS, tắt bằng Shutdown – không rút điện, cùng mạng LAN với máy chủ). Máy đang bật được bỏ qua.';
    case 'SHUTDOWN':
      return 'Tắt các máy đang bật của phòng (vd. cuối ngày để tiết kiệm điện). Máy đang làm bài được bỏ qua. Chỉ quản trị viên tạo được lịch này.';
    case 'LOCK_SCREEN':
      return `Khóa màn hình, bàn phím và chuột mọi máy của phòng, hiện lời nhắn bên dưới. Máy đang tắt sẽ bị khóa ngay khi bật lên. ${t.User} không tự mở được – chờ ${t.manager} mở khóa hoặc lịch "Mở khóa máy".`;
    case 'UNLOCK_SCREEN':
      return `Mở khóa mọi máy của phòng để ${t.user} dùng lại bình thường.`;
    case 'START_SESSION':
      return `Bắt đầu ${t.session} mới cho phòng: hệ thống tự điểm danh máy đang bật và máy kết nối sau đó. Không chạy nếu phòng đang có ${t.session} khác.`;
    case 'END_SESSION':
      return `Kết thúc ${t.session} đang mở của phòng: chốt thời gian trực tuyến từng máy và tạo báo cáo tổng kết (điểm danh, cảnh báo, lệnh).`;
    case 'START_EXAM':
      return `Bắt đầu ${t.exam} đã chọn: máy hiện đề toàn màn hình (Kiosk), chặn phím chuyển cửa sổ / phím Windows và ghi vi phạm. Đề gửi xuống không kèm đáp án. ${t.Exam} phải còn ở trạng thái Nháp.`;
    case 'END_EXAM':
      return `Kết thúc ${t.exam} đã chọn: máy tự nộp bài, máy chủ chấm điểm. Không cần nếu ${t.exam} tự kết thúc khi hết giờ.`;
    case 'FOCUS_ON':
      return `Bật kiểm soát ứng dụng: tự tắt các ứng dụng (file .exe) bị cấm, hoặc chỉ cho chạy các ứng dụng được phép. Chặn theo ứng dụng, không chặn trang web.`;
    case 'FOCUS_OFF':
      return `Tắt kiểm soát ứng dụng – ${t.user} chạy được mọi ứng dụng như bình thường.`;
  }
}

export function ScheduleFormModal({
  roomId,
  edit,
  onClose,
  onSaved,
}: {
  roomId: number;
  edit: Schedule | null;
  onClose: () => void;
  onSaved: (s: Schedule) => void;
}) {
  const tm = useTerms();
  const admin = isAdmin(useAuth((s) => s.user));
  const rooms = useComputers((s) => s.rooms);
  const [targetRoom, setTargetRoom] = useState<number | 'ALL'>(roomId);
  const effectiveRoomId = targetRoom === 'ALL' ? roomId : targetRoom;
  const roomName = targetRoom === 'ALL' ? `Tất cả ${rooms.length} phòng máy` : rooms.find((r) => r.id === effectiveRoomId)?.roomName;
  const [f, setF] = useState<ScheduleInput>(() =>
    edit
      ? {
          roomId: edit.roomId,
          name: edit.name,
          action: edit.action,
          daysOfWeek: edit.daysOfWeek,
          runDate: edit.runDate,
          runTime: edit.runTime.slice(0, 5),
          examId: edit.examId,
          params: edit.params,
          enabled: edit.enabled,
        }
      : blank(roomId),
  );
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [exams, setExams] = useState<ExamSummary[] | null>(null);
  const needsExam = !!SCHEDULE_ACTIONS[f.action].needsExam;

  useEffect(() => {
    if (needsExam && targetRoom === 'ALL') setTargetRoom(roomId);
  }, [needsExam, targetRoom, roomId]);

  useEffect(() => {
    if (!needsExam) return;
    setExams(null);
    api
      .exams(effectiveRoomId)
      .then((l) => setExams(l.filter((e) => e.status !== 'FINISHED')))
      .catch(() => setExams([]));
  }, [needsExam, effectiveRoomId]);

  // Bỏ trống tên → dùng tên của hành động (đúng chữ mờ đang hiện trong ô), không bắt nhập lại.
  const name = f.name.trim() || SCHEDULE_ACTIONS[f.action].label;
  const errors = useMemo(() => validateSchedule({ ...f, name }), [f, name]);
  const shown = touched ? errors : {};
  const weekly = f.runDate == null;
  const set = (patch: Partial<ScheduleInput>) => setF((x) => ({ ...x, ...patch }));
  const setAction = (action: ScheduleAction) => {
    const params =
      action === 'FOCUS_ON'
        ? { mode: f.params?.mode === 'WHITELIST' ? 'WHITELIST' : 'BLACKLIST', processes: f.params?.processes ?? [], message: f.params?.message ?? '' }
        : f.params;
    // Tên đang trống hoặc vẫn là tên mặc định của hành động cũ → đổi theo hành động mới.
    const autoName = !f.name.trim() || f.name === SCHEDULE_ACTIONS[f.action].label;
    set({
      action,
      params: params as ScheduleInput['params'],
      examId: SCHEDULE_ACTIONS[action].needsExam ? f.examId : null,
      ...(autoName && !edit ? { name: SCHEDULE_ACTIONS[action].label } : {}),
    });
  };

  const save = async () => {
    setTouched(true);
    if (Object.keys(errors).length) return;
    setSaving(true);
    setErr(null);
    const body: ScheduleInput = {
      ...f,
      name,
      daysOfWeek: weekly ? [...(f.daysOfWeek ?? [])].sort((a, b) => a - b) : null,
      runDate: weekly ? null : f.runDate,
      params: paramsFor(f),
    };
    try {
      if (!edit && targetRoom === 'ALL') {
        const created = await Promise.all(rooms.map((r) => api.createSchedule({ ...body, roomId: r.id })));
        toast('success', `Đã tạo lịch cho ${created.length} phòng`, `${body.name} · ${formatRecurrence(body)}`);
        onSaved(created[0]);
      } else {
        const s = edit ? await api.updateSchedule(edit.id, body) : await api.createSchedule({ ...body, roomId: effectiveRoomId });
        toast('success', edit ? 'Đã lưu lịch' : 'Đã tạo lịch', `${body.name} · ${formatRecurrence(body)}`);
        onSaved(s);
      }
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const actions = actionsFor(admin);
  // Lịch SHUTDOWN có sẵn mà người sửa không phải ADMIN → vẫn hiện để không đổi nhầm hành động.
  if (!actions.includes(f.action)) actions.push(f.action);

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      dismissable={!saving}
      title={edit ? 'Sửa lịch hẹn giờ' : 'Tạo lịch hẹn giờ'}
      subtitle={`${roomName ?? ''} · lệnh áp cho mọi máy của phòng`}
      icon={<AlarmClock />}
      width="max-w-2xl"
      footer={
        <>
          {err && <p className="mr-auto max-w-sm text-sm text-crit">{err}</p>}
          <Button onClick={onClose} disabled={saving}>
            Hủy
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {edit ? 'Lưu lịch' : 'Tạo lịch'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!edit && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-muted">
              <Sparkles className="h-3.5 w-3.5" /> Mẫu nhanh:
            </span>
            {SCHEDULE_TEMPLATES.filter((t) => admin || !t.adminOnly).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setF({ ...blank(roomId), ...t.input })}
                className="h-7 rounded-full border border-line bg-surface2 px-3 text-xs font-semibold text-muted transition hover:border-accent/50 hover:text-accent"
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {!edit && admin && rooms.length > 1 && (
          <Field label="Phạm vi áp dụng">
            <select
              className="field"
              value={targetRoom}
              onChange={(e) => setTargetRoom(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
            >
              {!needsExam && <option value="ALL">Tất cả phòng máy ({rooms.length} phòng)</option>}
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.roomName}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tên lịch" error={shown.name}>
            <input className="field" maxLength={100} data-autofocus value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={SCHEDULE_ACTIONS[f.action].label} />
          </Field>
          <Field label="Hành động" hint={actionExplanation(f.action, tm)}>
            <select className="field" value={f.action} onChange={(e) => setAction(e.target.value as ScheduleAction)}>
              {actions.map((a) => (
                <option key={a} value={a}>
                  {SCHEDULE_ACTIONS[a].label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
          <Field label="Kiểu lặp">
            <Segmented
              label="Kiểu lặp"
              value={weekly ? 'weekly' : 'once'}
              onChange={(k) => set(k === 'weekly' ? { runDate: null, daysOfWeek: f.daysOfWeek?.length ? f.daysOfWeek : [1, 2, 3, 4, 5] } : { runDate: today(), daysOfWeek: null })}
              items={[
                { key: 'weekly', label: 'Hằng tuần' },
                { key: 'once', label: 'Một lần' },
              ]}
            />
          </Field>
          <div className="grid grid-cols-[1fr_auto] gap-4">
            {weekly ? (
              <Field label="Các ngày" error={shown.days}>
                <div className="flex flex-wrap gap-1" role="group" aria-label="Ngày trong tuần">
                  {DAYS.map((d) => {
                    const on = f.daysOfWeek?.includes(d) ?? false;
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set({ daysOfWeek: on ? (f.daysOfWeek ?? []).filter((x) => x !== d) : [...(f.daysOfWeek ?? []), d] })}
                        className={cx(
                          'h-8 w-10 rounded-lg border text-xs font-semibold transition',
                          on ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface2 text-muted hover:border-line-strong hover:text-ink',
                        )}
                      >
                        {DAY_SHORT[d]}
                      </button>
                    );
                  })}
                </div>
              </Field>
            ) : (
              <Field label="Ngày" error={shown.runDate}>
                <input type="date" className="field" min={today()} value={f.runDate ?? ''} onChange={(e) => set({ runDate: e.target.value })} />
              </Field>
            )}
            <Field label="Giờ" error={shown.runTime}>
              <input type="time" className="field w-32" value={f.runTime} onChange={(e) => set({ runTime: e.target.value })} />
            </Field>
          </div>
        </div>

        {needsExam && (
          <Field label={tm.Exam} error={shown.examId} hint={`Chỉ các ${tm.exam} của phòng này và chưa kết thúc. Tạo ${tm.exam} mới ở trang ${tm.Exam}.`}>
            <select className="field" value={f.examId ?? ''} onChange={(e) => set({ examId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{exams == null ? 'Đang tải...' : exams.length ? `— Chọn ${tm.exam} —` : `Phòng chưa có ${tm.exam} nào`}</option>
              {exams?.map((e) => (
                <option key={e.id} value={e.id}>
                  #{e.id} · {e.title} ({e.durationMinutes} phút)
                </option>
              ))}
            </select>
          </Field>
        )}
        {f.action === 'LOCK_SCREEN' && (
          <Field label="Lời nhắn khi khóa (tùy chọn)" error={shown.params}>
            <input className="field" maxLength={200} value={f.params?.message ?? ''} onChange={(e) => set({ params: { ...f.params, message: e.target.value } })} placeholder="Ví dụ: Hết giờ thực hành" />
          </Field>
        )}
        {f.action === 'START_SESSION' && (
          <Field label={`Tiêu đề ${tm.session} (tùy chọn)`} error={shown.params} hint="Để trống → máy chủ tự đặt theo phòng và ngày.">
            <input className="field" maxLength={150} value={f.params?.title ?? ''} onChange={(e) => set({ params: { ...f.params, title: e.target.value } })} placeholder={`Thực hành ${roomName ?? ''}`} />
          </Field>
        )}
        {f.action === 'FOCUS_ON' && (
          <div className="rounded-xl border border-line p-4">
            <FocusPolicyForm
              allowOff={false}
              value={{ mode: f.params?.mode ?? 'BLACKLIST', processes: f.params?.processes ?? [], message: f.params?.message ?? '' }}
              onChange={(v) => set({ params: { mode: v.mode, processes: v.processes, message: v.message } })}
            />
            {shown.params && <p className="mt-2 text-xs text-crit">{shown.params}</p>}
          </div>
        )}
        {f.action === 'SHUTDOWN' && <p className="text-xs text-warn">Máy đang trong {tm.exam} sẽ được bỏ qua. Lịch trễ quá 5 phút (máy chủ tắt) sẽ không chạy bù.</p>}
        {f.action === 'WAKE_ON_LAN' && <p className="text-xs text-muted">Gửi gói Wake-on-LAN tới các máy đang ngoại tuyến (máy cần bật Wake-on-LAN trong BIOS).</p>}
      </div>
    </Modal>
  );
}
