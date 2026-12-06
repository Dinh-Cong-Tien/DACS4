// Trang "Lớp học" (v1.8, docs/03 Mục 14.1–14.2): danh sách lớp (`/classes`) và chi tiết lớp (`/classes/:id`) – danh sách
// người dùng, thêm / nhập hàng loạt (dán từ Excel, file .csv / .xlsx), đặt lại PIN, mã kích hoạt + hướng dẫn kích hoạt (sao chép / in).
// TEACHER chỉ thấy lớp mình tạo; lớp của người khác → Server trả 404.
import { ArrowLeft, BarChart3, CalendarCheck, ChevronRight, FileUp, GraduationCap, KeyRound, Pencil, Plus, Printer, RefreshCw, RotateCcw, Search, Trash2, Upload, UserPlus, Users, X } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import { apiError, errorMessage } from '../api/http';
import type { ClassAttendance, ClassGroup, ClassStats, Student, StudentImportResult } from '../api/types';
import { ClassAttendanceTab } from '../components/ClassAttendanceTab';
import { ClassStatsTab } from '../components/ClassStatsTab';
import { CopyButton, copyText } from '../components/CopyButton';
import { OversightCallout, useOversight } from '../components/Oversight';
import { listPathFor } from '../lib/training';
import { Badge, Button, Callout, Card, ConfirmDialog, Empty, ErrorState, Loading, Modal, Page, PageHeader, ProgressBar, Segmented, Tabs, cx, toast } from '../components/ui';
import { fmtDateTime } from '../lib/format';
import {
  CLASS_NAME_MAX,
  FULL_NAME_MAX,
  IMPORT_MAX,
  activationGuideText,
  formatActivationCode,
  mergeRosterParses,
  normCode,
  normHeader,
  normName,
  parseRosterFile,
  parseRosterText,
  removedByReplace,
  studentRowError,
  type RosterParse,
} from '../lib/roster';
import { isAdmin, useAuth } from '../store/authStore';
import { useTerms } from '../store/termsStore';

// ------------------------------------------------------------------ dùng chung

function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <label className="grid gap-1">
      <span className="text-xs font-semibold text-muted">{label}</span>
      {children}
      {error ? <span className="text-2xs text-crit">{error}</span> : hint ? <span className="text-2xs text-muted">{hint}</span> : null}
    </label>
  );
}

function FormError({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-crit/30 bg-crit/[0.08] px-3 py-2 text-xs text-crit" role="alert">
      {children}
    </div>
  );
}

/** Đã kích hoạt x/y + thanh tiến độ mảnh. */
function ActivationProgress({ activated, total }: { activated: number; total: number }) {
  const pct = total ? Math.round((activated / total) * 100) : 0;
  return (
    <div className="w-36">
      <div className="flex items-baseline justify-between text-xs">
        <span>
          <span className="num font-semibold">{activated}</span>
          <span className="num text-muted">/{total}</span>
        </span>
        <span className="num text-2xs text-muted">{total ? `${pct}%` : ''}</span>
      </div>
      <ProgressBar value={pct} tone={total && activated === total ? 'ok' : 'accent'} thin className="mt-1" />
    </div>
  );
}

/** Đổi mã kích hoạt (xác nhận) – dùng ở danh sách và chi tiết lớp. */
function RotateCodeDialog({ cls, onClose, onDone }: { cls: ClassGroup | null; onClose: () => void; onDone: (c: ClassGroup) => void }) {
  const tm = useTerms();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!cls) return;
    setBusy(true);
    try {
      const c = await api.rotateClassCode(cls.id);
      toast('success', 'Đã đổi mã kích hoạt', `${c.name}: ${formatActivationCode(c.activationCode)}`);
      onDone(c);
    } catch (e) {
      toast('error', 'Không đổi được mã kích hoạt', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog open={!!cls} title="Đổi mã kích hoạt?" confirmText="Đổi mã" loading={busy} onCancel={onClose} onConfirm={() => void run()}>
      Mã <b className="font-mono">{formatActivationCode(cls?.activationCode)}</b> của lớp <b>{cls?.name}</b> sẽ hết dùng ngay. {tm.User} đã kích hoạt vẫn vào {tm.session}{' '}
      bằng {tm.userCode} + PIN như cũ; người chưa kích hoạt cần mã mới.
    </ConfirmDialog>
  );
}

/** Tạo lớp / đổi tên lớp. */
function ClassNameDialog({ cls, onClose, onSaved }: { cls: ClassGroup | null; onClose: () => void; onSaved: (c: ClassGroup) => void }) {
  const tm = useTerms();
  const formId = useId();
  const [name, setName] = useState(cls?.name ?? '');
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (busy) return;
    const n = normName(name);
    if (!n) return setFieldErr('Vui lòng nhập tên lớp.');
    if (n.length > CLASS_NAME_MAX) return setFieldErr(`Tên lớp tối đa ${CLASS_NAME_MAX} ký tự.`);
    setBusy(true);
    setErr(null);
    try {
      const c = cls ? await api.updateClass(cls.id, n) : await api.createClass(n);
      toast('success', cls ? 'Đã đổi tên lớp' : 'Đã tạo lớp', c.name);
      onSaved(c);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title={cls ? `Đổi tên lớp ${cls.name}` : 'Tạo lớp'}
      subtitle={!cls ? `Sau khi tạo, nhập danh sách ${tm.user} và đưa mã kích hoạt của lớp cho họ.` : undefined}
      icon={<GraduationCap />}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {cls ? 'Lưu' : 'Tạo lớp'}
          </Button>
        </>
      }
    >
      <form id={formId} className="grid gap-4 text-sm" onSubmit={save} noValidate>
        <Field label="Tên lớp" error={fieldErr}>
          <input
            className={cx('field', fieldErr && 'border-crit/70')}
            value={name}
            maxLength={CLASS_NAME_MAX}
            placeholder="vd. DACS4 – Nhóm 1"
            onChange={(e) => {
              setName(e.target.value);
              setFieldErr(null);
            }}
            data-autofocus
            aria-invalid={!!fieldErr}
          />
        </Field>
        {err && <FormError>{err}</FormError>}
      </form>
    </Modal>
  );
}

function DeleteClassDialog({ cls, onClose, onDone }: { cls: ClassGroup | null; onClose: () => void; onDone: () => void }) {
  const tm = useTerms();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!cls) return;
    setBusy(true);
    try {
      await api.deleteClass(cls.id);
      toast('success', 'Đã xóa lớp', cls.name);
      onDone();
    } catch (e) {
      toast('error', 'Không xóa được lớp', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog open={!!cls} danger title="Xóa lớp?" confirmText="Xóa lớp" loading={busy} onCancel={onClose} onConfirm={() => void run()}>
      Xóa lớp <b>{cls?.name}</b> cùng danh sách <b>{cls?.studentCount ?? 0}</b> {tm.user} (kể cả PIN đã đặt). Báo cáo các {tm.session} đã diễn ra vẫn giữ {tm.userCode} và họ tên
      người đã vào. Thao tác này không hoàn tác được.
    </ConfirmDialog>
  );
}

// ------------------------------------------------------------------ danh sách lớp

export default function Classes() {
  const tm = useTerms();
  const admin = isAdmin(useAuth((s) => s.user));
  const navigate = useNavigate();
  const [list, setList] = useState<ClassGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [edit, setEdit] = useState<ClassGroup | 'new' | null>(null);
  const [del, setDel] = useState<ClassGroup | null>(null);
  const [rotate, setRotate] = useState<ClassGroup | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setList(await api.classes());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const replace = (c: ClassGroup) => setList((l) => (l ? l.map((x) => (x.id === c.id ? c : x)) : l));

  return (
    <Page>
      <PageHeader
        title="Lớp học"
        subtitle={`Danh sách ${tm.user} theo lớp. Gắn lớp khi bắt đầu ${tm.session}: người trong danh sách đăng nhập bằng ${tm.userCode} + PIN sẽ vào thẳng, không cần duyệt.`}
        meta={
          list && (
            <Badge tone="muted" size="sm">
              <span className="num">{list.length}</span> lớp
            </Badge>
          )
        }
        actions={
          <>
            <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
              Làm mới
            </Button>
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit('new')}>
              Tạo lớp
            </Button>
          </>
        }
      />
      {error && list && (
        <Callout tone="warn" className="mb-4">
          Không làm mới được danh sách lớp: {error}
        </Callout>
      )}
      <Card title="Danh sách lớp" subtitle="Sắp theo tên · bấm vào một dòng để xem và nhập danh sách" icon={<GraduationCap className="h-4 w-4" />} bodyClassName="p-0">
        {error && !list ? (
          <ErrorState title="Không tải được danh sách lớp" message={error} onRetry={() => void load()} />
        ) : !list ? (
          <Loading />
        ) : !list.length ? (
          <Empty
            icon={<GraduationCap />}
            title="Chưa có lớp nào"
            action={
              <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEdit('new')}>
                Tạo lớp
              </Button>
            }
          >
            Tạo lớp, nhập danh sách ({tm.userCode} + họ tên) rồi đưa mã kích hoạt cho {tm.user} để họ tự đặt PIN trên máy trạm.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[920px]">
              <thead>
                <tr>
                  <th>Lớp</th>
                  <th className="text-right">Số người</th>
                  <th>Đã kích hoạt</th>
                  <th>Mã kích hoạt</th>
                  <th>Ngày tạo</th>
                  <th className="w-56 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id} className="group cursor-pointer" onClick={() => navigate(`/classes/${c.id}`)} title="Mở danh sách lớp">
                    <td className="max-w-[320px]">
                      <div className="truncate font-medium text-ink transition group-hover:text-accent">{c.name}</div>
                      {admin && c.ownerUsername && <div className="font-mono text-2xs text-muted">{c.ownerUsername}</div>}
                    </td>
                    <td className="num text-right text-sm">{c.studentCount}</td>
                    <td>
                      <ActivationProgress activated={c.activatedCount} total={c.studentCount} />
                    </td>
                    <td onClick={(e) => e.stopPropagation()} className="cursor-default">
                      <span className="inline-flex items-center gap-1">
                        <span className="selectable font-mono text-sm font-semibold tracking-wider">{formatActivationCode(c.activationCode)}</span>
                        <CopyButton text={formatActivationCode(c.activationCode)} label={`Sao chép mã kích hoạt lớp ${c.name}`} size="sm" />
                        <Button size="xs" variant="ghost" onClick={() => setRotate(c)} title="Sinh mã kích hoạt mới – mã cũ hết dùng">
                          Đổi mã
                        </Button>
                      </span>
                    </td>
                    <td className="num whitespace-nowrap text-sm text-muted">{fmtDateTime(c.createdAt)}</td>
                    <td className="text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit(c)}>
                          Đổi tên
                        </Button>
                        <Button size="sm" variant="ghost" className="text-crit hover:bg-crit/10 hover:text-crit" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDel(c)}>
                          Xóa
                        </Button>
                        <ChevronRight className="h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {edit && (
        <ClassNameDialog
          cls={edit === 'new' ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={(c) => {
            const isNew = edit === 'new';
            setEdit(null);
            if (isNew) navigate(`/classes/${c.id}`);
            else replace(c);
          }}
        />
      )}
      <DeleteClassDialog
        cls={del}
        onClose={() => setDel(null)}
        onDone={() => {
          setList((l) => l?.filter((x) => x.id !== del?.id) ?? l);
          setDel(null);
        }}
      />
      <RotateCodeDialog
        cls={rotate}
        onClose={() => setRotate(null)}
        onDone={(c) => {
          replace(c);
          setRotate(null);
        }}
      />
    </Page>
  );
}

// ------------------------------------------------------------------ chi tiết lớp

function Back() {
  const admin = useOversight();
  return (
    <Link to={listPathFor('classes', admin)} className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-accent">
      <ArrowLeft className="h-3.5 w-3.5" /> Danh sách lớp
    </Link>
  );
}

type RosterView = 'ALL' | 'ACTIVATED' | 'NOT_ACTIVATED';
type DetailTab = 'roster' | 'attendance' | 'stats';
const unsupported = (status: number) => status === 404 || status === 405;

export function ClassDetail() {
  const tm = useTerms();
  // ADMIN: chỉ xem (đổi tên / xóa lớp, mã kích hoạt, danh sách, PIN, điểm danh do giảng viên phụ trách thực hiện).
  const readOnly = useOversight();
  const { id: idParam } = useParams();
  const id = Number(idParam);
  const navigate = useNavigate();
  const [cls, setCls] = useState<ClassGroup | null>(null);
  const [students, setStudents] = useState<Student[] | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<RosterView>('ALL');
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [guide, setGuide] = useState(false);
  const [resetPin, setResetPin] = useState<Student | null>(null);
  const [remove, setRemove] = useState<Student | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  // v1.13 (docs/03 Mục 18): tab Chuyên cần / Thống kê – Server cũ (404/405) → ẩn 2 tab.
  const [tab, setTab] = useState<DetailTab>('roster');
  const [att, setAtt] = useState<ClassAttendance | null>(null);
  const [attErr, setAttErr] = useState<string | null>(null);
  const [attSupported, setAttSupported] = useState<boolean | null>(null);
  const [stats, setStats] = useState<ClassStats | null>(null);
  const [statsErr, setStatsErr] = useState<string | null>(null);
  const [statsSupported, setStatsSupported] = useState<boolean | null>(null);
  const attSeq = useRef(0);
  const loadAttendance = useCallback(async () => {
    const my = ++attSeq.current;
    try {
      const d = await api.classAttendance(id);
      if (my !== attSeq.current) return;
      setAtt(d);
      setAttErr(null);
      setAttSupported(true);
    } catch (e) {
      if (my !== attSeq.current) return;
      const a = apiError(e);
      if (unsupported(a.status)) {
        setAttSupported(false);
        setTab((t) => (t === 'attendance' ? 'roster' : t));
      } else {
        // Lỗi khác (mất kết nối, 500…) → vẫn hiện tab, báo lỗi + nút thử lại trong tab.
        setAttErr(a.message);
        setAttSupported((x) => x ?? true);
      }
    }
  }, [id]);
  const loadStats = useCallback(async () => {
    try {
      const d = await api.classStats(id);
      setStats(d);
      setStatsErr(null);
      setStatsSupported(true);
    } catch (e) {
      const a = apiError(e);
      if (unsupported(a.status)) {
        setStatsSupported(false);
        setTab((t) => (t === 'stats' ? 'roster' : t));
      } else setStatsErr(a.message);
    }
  }, [id]);
  useEffect(() => {
    setTab('roster');
    setAtt(null);
    setAttErr(null);
    setAttSupported(null);
    setStats(null);
    setStatsErr(null);
    setStatsSupported(null);
    if (/^\d+$/.test(idParam ?? '')) void loadAttendance();
  }, [idParam, loadAttendance]);
  const openTab = (t: DetailTab) => {
    setTab(t);
    if (t === 'attendance') void loadAttendance();
    if (t === 'stats') {
      void loadStats();
      if (!att) void loadAttendance();
    }
  };
  const updateAtt = useCallback((fn: (d: ClassAttendance) => ClassAttendance) => setAtt((d) => (d ? fn(d) : d)), []);

  const load = useCallback(async () => {
    const my = ++seq.current;
    if (!/^\d+$/.test(idParam ?? '')) return setError({ status: 404, message: '' });
    setLoading(true);
    try {
      // Không có GET /classes/{id}: lấy từ danh sách (đã lọc theo quyền) + danh sách người của lớp.
      const [all, list] = await Promise.all([api.classes(), api.students(id)]);
      if (my !== seq.current) return;
      const c = all.find((x) => x.id === id);
      if (!c) return setError({ status: 404, message: '' });
      setCls(c);
      setStudents(list);
      setError(null);
    } catch (e) {
      if (my !== seq.current) return;
      const a = apiError(e);
      setError({ status: a.status, message: a.message });
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [id, idParam]);
  useEffect(() => {
    setCls(null);
    setStudents(null);
    setError(null);
    void load();
  }, [load]);

  const reloadStudents = async () => {
    try {
      setStudents(await api.students(id));
    } catch (e) {
      toast('error', 'Không tải lại được danh sách', errorMessage(e));
    }
  };

  const total = students?.length ?? cls?.studentCount ?? 0;
  const activated = students ? students.filter((s) => s.activated).length : cls?.activatedCount ?? 0;
  const visible = useMemo(() => {
    const q = normHeader(query);
    return (students ?? []).filter(
      (s) =>
        (view === 'ALL' || (view === 'ACTIVATED') === s.activated) && (!q || normHeader(s.studentCode).includes(q) || normHeader(s.fullName).includes(q)),
    );
  }, [students, query, view]);

  const doResetPin = async () => {
    if (!resetPin) return;
    setBusy(true);
    try {
      const s = await api.resetStudentPin(id, resetPin.id);
      setStudents((l) => l?.map((x) => (x.id === s.id ? s : x)) ?? l);
      toast('success', 'Đã đặt lại PIN', `${s.studentCode} · ${s.fullName} cần kích hoạt lại bằng mã kích hoạt lớp.`);
      setResetPin(null);
    } catch (e) {
      toast('error', 'Không đặt lại được PIN', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const doRemove = async () => {
    if (!remove) return;
    setBusy(true);
    try {
      await api.deleteStudent(id, remove.id);
      setStudents((l) => l?.filter((x) => x.id !== remove.id) ?? l);
      toast('success', 'Đã xóa khỏi lớp', `${remove.studentCode} · ${remove.fullName}`);
      setRemove(null);
    } catch (e) {
      toast('error', 'Không xóa được', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !cls) {
    return (
      <Page>
        <PageHeader crumbs={<Back />} title="Lớp học" />
        <div className="card">
          {error.status === 404 ? (
            <Empty icon={<GraduationCap />} title="Không tìm thấy lớp">
              Lớp #{idParam} không tồn tại, đã bị xóa hoặc do {tm.manager} khác tạo.
            </Empty>
          ) : (
            <ErrorState title="Không tải được lớp" message={error.message} onRetry={() => void load()} />
          )}
        </div>
      </Page>
    );
  }
  if (!cls) {
    return (
      <Page>
        <PageHeader crumbs={<Back />} title="Lớp học" />
        <Loading />
      </Page>
    );
  }

  const code = formatActivationCode(cls.activationCode);
  return (
    <Page>
      <PageHeader
        crumbs={<Back />}
        eyebrow={`Lớp #${cls.id}${cls.ownerUsername ? ` · tạo bởi ${cls.ownerUsername}` : ''}`}
        title={cls.name}
        meta={
          <>
            <Badge tone="muted" size="sm">
              <span className="num">{total}</span> người
            </Badge>
            <Badge tone={total && activated === total ? 'ok' : 'muted'} size="sm">
              Đã kích hoạt <span className="num">{activated}/{total}</span>
            </Badge>
          </>
        }
        actions={
          <>
            <Button
              icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />}
              onClick={() => {
                void load();
                if (tab === 'attendance') void loadAttendance();
                if (tab === 'stats') void Promise.all([loadStats(), loadAttendance()]);
              }}
              disabled={loading}
            >
              Làm mới
            </Button>
            {!readOnly && (
              <>
                <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setRenaming(true)}>
                  Đổi tên
                </Button>
                <Button variant="danger-outline" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(true)}>
                  Xóa lớp
                </Button>
              </>
            )}
          </>
        }
      />
      {readOnly && <OversightCallout />}
      {error && (
        <Callout tone="warn" className="mb-4">
          Không làm mới được: {error.message}. Đang hiển thị dữ liệu lần tải trước.
        </Callout>
      )}

      {attSupported && (
        <Tabs
          className="mb-5"
          value={tab}
          onChange={openTab}
          items={[
            { key: 'roster', label: `Danh sách ${tm.user}`, icon: <Users />, count: total },
            { key: 'attendance', label: 'Chuyên cần', icon: <CalendarCheck />, count: att?.summary.atRisk || undefined, tone: 'crit' },
            ...(statsSupported === false ? [] : [{ key: 'stats' as const, label: 'Thống kê', icon: <BarChart3 /> }]),
          ]}
        />
      )}

      {tab === 'attendance' && (
        <Card
          title="Chuyên cần"
          subtitle={readOnly ? `${tm.User} × ${tm.session} · bấm tên để xem hồ sơ` : `${tm.User} × ${tm.session} · bấm ô để sửa (vd. vắng có phép) · bấm tên để xem hồ sơ`}
          icon={<CalendarCheck className="h-4 w-4" />}
          bodyClassName="p-0"
        >
          <ClassAttendanceTab classId={id} className={cls.name} data={att} error={attErr} onData={updateAtt} onRetry={() => void loadAttendance()} readOnly={readOnly} />
        </Card>
      )}
      {tab === 'stats' && (
        <Card title="Thống kê lớp" subtitle={`Số liệu theo ${tm.session}, cũ → mới`} icon={<BarChart3 className="h-4 w-4" />} bodyClassName="p-0">
          <ClassStatsTab stats={stats} error={statsErr} attendance={att} onRetry={() => void loadStats()} />
        </Card>
      )}

      {tab === 'roster' && (
        <>
          <Card className="mb-5" title="Mã kích hoạt" subtitle={`Đưa mã này cho ${tm.user} trong lớp để kích hoạt lần đầu trên máy trạm`} icon={<KeyRound className="h-4 w-4" />}>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="flex items-center gap-1.5">
                <span className="selectable font-mono text-2xl font-semibold tracking-[0.14em] text-ink">{code}</span>
                <CopyButton text={code} label="Sao chép mã kích hoạt" />
              </div>
              <p className="min-w-[240px] flex-1 text-xs leading-relaxed text-muted">
                Mỗi {tm.user} kích hoạt một lần: nhập {tm.userCode} + mã kích hoạt rồi tự đặt PIN 4–6 số. Các {tm.session} sau chỉ cần {tm.userCode} + PIN. Đổi mã không ảnh
                hưởng người đã kích hoạt.
              </p>
              <div className="flex flex-wrap gap-2">
                {!readOnly && (
                  <Button size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setRotating(true)}>
                    Đổi mã
                  </Button>
                )}
                <Button size="sm" variant="soft" icon={<Printer className="h-3.5 w-3.5" />} onClick={() => setGuide(true)}>
                  Hướng dẫn kích hoạt
                </Button>
              </div>
            </div>
          </Card>

          <Card
            title={`Danh sách ${tm.user}`}
            subtitle={`Sắp theo ${tm.userCode}`}
            icon={<Users className="h-4 w-4" />}
            bodyClassName="p-0"
            actions={
              readOnly ? undefined : (
                <>
                  <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => setImporting(true)}>
                    Nhập danh sách
                  </Button>
                  <Button size="sm" variant="primary" icon={<UserPlus className="h-3.5 w-3.5" />} onClick={() => setAdding(true)}>
                    Thêm người
                  </Button>
                </>
              )
            }
          >
            {students && students.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-5 py-3">
                <Segmented
                  label="Lọc theo kích hoạt"
                  value={view}
                  onChange={setView}
                  items={[
                    { key: 'ALL', label: 'Tất cả', count: total },
                    { key: 'ACTIVATED', label: 'Đã kích hoạt', count: activated, tone: 'ok' },
                    { key: 'NOT_ACTIVATED', label: 'Chưa kích hoạt', count: total - activated, tone: 'muted' },
                  ]}
                />
                <div className="relative ml-auto w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <input className="field pl-9" placeholder={`Tìm ${tm.userCode}, họ tên...`} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Tìm trong danh sách lớp" />
                </div>
              </div>
            )}
            {!students ? (
              <Loading />
            ) : !students.length ? (
              <Empty
                icon={<Users />}
                title="Lớp chưa có ai"
                action={
                  readOnly ? undefined : (
                  <div className="flex gap-2">
                    <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => setImporting(true)}>
                      Nhập danh sách
                    </Button>
                    <Button size="sm" variant="primary" icon={<UserPlus className="h-3.5 w-3.5" />} onClick={() => setAdding(true)}>
                      Thêm người
                    </Button>
                  </div>
                  )
                }
              >
                {readOnly ? `${tm.Manager} phụ trách chưa nhập danh sách ${tm.user}.` : `Dán danh sách từ Excel (${tm.userCode} và họ tên) hoặc chọn file .csv / .xlsx.`}
              </Empty>
            ) : !visible.length ? (
              <Empty
                compact
                icon={<Search />}
                title="Không có dòng phù hợp"
                action={
                  <Button
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setView('ALL');
                    }}
                  >
                    Xóa bộ lọc
                  </Button>
                }
              />
            ) : (
              <div className="max-h-[620px] overflow-auto">
                <table className="table-base min-w-[760px]">
                  <thead>
                    <tr>
                      <th className="w-44">{tm.UserCode}</th>
                      <th>Họ tên</th>
                      <th>Kích hoạt</th>
                      <th>Ngày kích hoạt</th>
                      {!readOnly && <th className="w-56 text-right">Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((s) => (
                      <tr key={s.id}>
                        <td className="selectable font-mono text-sm">{s.studentCode}</td>
                        <td className="selectable font-medium">{s.fullName}</td>
                        <td>
                          {s.activated ? (
                            <Badge tone="ok" size="sm" dot>
                              Đã kích hoạt
                            </Badge>
                          ) : (
                            <Badge tone="muted" size="sm">
                              Chưa kích hoạt
                            </Badge>
                          )}
                        </td>
                        <td className={cx('num whitespace-nowrap text-sm', !s.activatedAt && 'text-muted')}>{s.activated ? fmtDateTime(s.activatedAt) : '—'}</td>
                        {!readOnly && (
                        <td className="text-right">
                          <div className="inline-flex gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={<RotateCcw className="h-3.5 w-3.5" />}
                              disabled={!s.activated}
                              title={s.activated ? 'Xóa PIN hiện tại – người này kích hoạt lại bằng mã kích hoạt lớp' : 'Chưa kích hoạt nên chưa có PIN'}
                              onClick={() => setResetPin(s)}
                            >
                              Đặt lại PIN
                            </Button>
                            <Button size="sm" variant="ghost" className="text-crit hover:bg-crit/10 hover:text-crit" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setRemove(s)}>
                              Xóa
                            </Button>
                          </div>
                        </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {renaming && (
        <ClassNameDialog
          cls={cls}
          onClose={() => setRenaming(false)}
          onSaved={(c) => {
            setCls(c);
            setRenaming(false);
          }}
        />
      )}
      <DeleteClassDialog cls={deleting ? { ...cls, studentCount: total } : null} onClose={() => setDeleting(false)} onDone={() => navigate('/classes', { replace: true })} />
      <RotateCodeDialog
        cls={rotating ? cls : null}
        onClose={() => setRotating(false)}
        onDone={(c) => {
          setCls(c);
          setRotating(false);
        }}
      />
      {adding && (
        <AddStudentDialog
          classId={id}
          onClose={() => setAdding(false)}
          onAdded={(s) => setStudents((l) => (l ? [...l, s].sort((a, b) => a.studentCode.localeCompare(b.studentCode, 'vi', { numeric: true })) : l))}
        />
      )}
      {importing && <ImportDialog cls={cls} existing={students ?? []} onClose={() => setImporting(false)} onImported={() => void reloadStudents()} />}
      {guide && <GuideDialog cls={cls} onClose={() => setGuide(false)} />}
      <ConfirmDialog open={!!resetPin} title="Đặt lại PIN?" confirmText="Đặt lại PIN" loading={busy} onCancel={() => setResetPin(null)} onConfirm={() => void doResetPin()}>
        PIN của <b>{resetPin?.fullName}</b> ({resetPin?.studentCode}) sẽ bị xóa. Người này kích hoạt lại trên máy trạm bằng mã kích hoạt lớp <b className="font-mono">{code}</b> và đặt PIN
        mới.
      </ConfirmDialog>
      <ConfirmDialog open={!!remove} danger title="Xóa khỏi lớp?" confirmText="Xóa" loading={busy} onCancel={() => setRemove(null)} onConfirm={() => void doRemove()}>
        Xóa <b>{remove?.fullName}</b> ({remove?.studentCode}) khỏi lớp <b>{cls.name}</b>. Lần sau người này vào {tm.session} sẽ phải chờ duyệt như người ngoài danh sách.
      </ConfirmDialog>
    </Page>
  );
}

// ------------------------------------------------------------------ thêm 1 người

function AddStudentDialog({ classId, onClose, onAdded }: { classId: number; onClose: () => void; onAdded: (s: Student) => void }) {
  const tm = useTerms();
  const formId = useId();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [fieldErr, setFieldErr] = useState<{ code?: string; name?: string }>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  const save = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (busy) return;
    const c = normCode(code);
    const n = normName(name);
    const e = studentRowError(c, n);
    if (e) {
      setFieldErr(e.startsWith('Mã') || e === 'Thiếu mã' ? { code: e === 'Thiếu mã' ? `Vui lòng nhập ${tm.userCode}.` : e } : { name: e === 'Thiếu họ tên' ? 'Vui lòng nhập họ tên.' : e });
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const s = await api.addStudent(classId, { studentCode: c, fullName: n });
      onAdded(s);
      toast('success', 'Đã thêm vào lớp', `${s.studentCode} · ${s.fullName}`);
      // Giữ hộp thoại để thêm tiếp người khác
      setCount((x) => x + 1);
      setCode('');
      setName('');
      setFieldErr({});
      codeRef.current?.focus();
    } catch (e) {
      const a = apiError(e);
      if (a.status === 409) setFieldErr({ code: `${tm.UserCode} ${c} đã có trong lớp.` });
      else setErr(a.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title="Thêm người vào lớp"
      subtitle={count ? `Đã thêm ${count} người – nhập tiếp hoặc bấm Xong.` : 'Hộp thoại giữ nguyên sau khi thêm để bạn nhập tiếp.'}
      icon={<UserPlus />}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {count ? 'Xong' : 'Hủy'}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            Thêm
          </Button>
        </>
      }
    >
      <form id={formId} className="grid gap-4 text-sm" onSubmit={save} noValidate>
        <Field label={tm.UserCode} error={fieldErr.code} hint="Chữ, số, dấu . _ - (tối đa 20 ký tự)">
          <input
            ref={codeRef}
            className={cx('field font-mono', fieldErr.code && 'border-crit/70')}
            value={code}
            maxLength={20}
            placeholder="2251220001"
            spellCheck={false}
            onChange={(e) => {
              setCode(e.target.value);
              setFieldErr((f) => ({ ...f, code: undefined }));
            }}
            data-autofocus
            aria-invalid={!!fieldErr.code}
          />
        </Field>
        <Field label="Họ tên" error={fieldErr.name}>
          <input
            className={cx('field', fieldErr.name && 'border-crit/70')}
            value={name}
            maxLength={FULL_NAME_MAX}
            placeholder="Nguyễn Văn An"
            onChange={(e) => {
              setName(e.target.value);
              setFieldErr((f) => ({ ...f, name: undefined }));
            }}
            aria-invalid={!!fieldErr.name}
          />
        </Field>
        {err && <FormError>{err}</FormError>}
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ nhập danh sách

const PREVIEW_MAX = 300;
const EMPTY_PARSE: RosterParse = { rows: [], invalid: [], duplicates: [], headerLine: null };

function ImportDialog({ cls, existing, onClose, onImported }: { cls: ClassGroup; existing: Student[]; onClose: () => void; onImported: () => void }) {
  const tm = useTerms();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState<{ name: string; parse: RosterParse } | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<StudentImportResult | null>(null);

  const textParse = useMemo(() => (text.trim() ? parseRosterText(text) : EMPTY_PARSE), [text]);
  const merged = useMemo(
    () => mergeRosterParses({ label: 'Nội dung dán', parse: textParse }, ...(file ? [{ label: file.name, parse: file.parse }] : [])),
    [textParse, file],
  );
  const problems = [...merged.invalid, ...merged.duplicates];
  const removed = useMemo(() => (replace ? removedByReplace(existing, merged.rows) : []), [replace, existing, merged.rows]);
  const existingCodes = useMemo(() => new Set(existing.map((s) => normCode(s.studentCode))), [existing]);
  const updates = merged.rows.filter((r) => existingCodes.has(r.studentCode)).length;
  const tooMany = merged.rows.length > IMPORT_MAX;
  const twoSources = !!file && !!text.trim();

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    setFileErr(null);
    setReading(true);
    try {
      const parse = await parseRosterFile(f);
      if (!parse.rows.length && !parse.invalid.length) setFileErr(`Không đọc được dòng nào trong ${f.name}.`);
      setFile({ name: f.name, parse });
    } catch (e) {
      setFile(null);
      setFileErr((e as Error).message || `Không đọc được file ${f.name}.`);
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const submit = async () => {
    if (!merged.rows.length || tooMany) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.importStudents(
        cls.id,
        merged.rows.map((x) => ({ studentCode: x.studentCode, fullName: x.fullName })),
        replace,
      );
      setResult(r);
      onImported();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    const box = (label: string, v: number, tone?: string) => (
      <div className="rounded-lg border border-line bg-surface2/60 px-3 py-2.5">
        <div className="text-xs text-muted">{label}</div>
        <div className={cx('num mt-0.5 text-xl font-semibold', tone)}>{v}</div>
      </div>
    );
    return (
      <Modal open onClose={onClose} title="Kết quả nhập danh sách" subtitle={cls.name} icon={<FileUp />} width="max-w-xl" footer={<Button variant="primary" onClick={onClose}>Đóng</Button>}>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {box('Thêm mới', result.added, result.added ? 'text-ok' : undefined)}
          {box('Cập nhật họ tên', result.updated)}
          {box('Đã xóa', result.removed, result.removed ? 'text-crit' : undefined)}
          {box('Bỏ qua', result.skipped.length + problems.length, result.skipped.length + problems.length ? 'text-warn' : undefined)}
        </div>
        {problems.length > 0 && (
          <p className="mt-3 text-xs text-muted">
            {problems.length} dòng sai hoặc trùng đã được bỏ qua trước khi gửi (xem lại nội dung nguồn nếu cần).
          </p>
        )}
        {result.skipped.length > 0 && (
          <div className="mt-3 max-h-60 overflow-auto rounded-lg border border-line">
            <table className="table-base">
              <thead>
                <tr>
                  <th>{tm.UserCode}</th>
                  <th>Lý do máy chủ bỏ qua</th>
                </tr>
              </thead>
              <tbody>
                {result.skipped.map((s, i) => (
                  <tr key={i}>
                    <td className="font-mono text-xs">{s.studentCode || '—'}</td>
                    <td className="text-sm text-warn">{s.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    );
  }

  const previewRows = [
    ...merged.rows.map((r) => ({ ...r, reason: null as string | null, src: merged.sourceOf.get(r) })),
    ...problems.map((r) => ({ ...r, src: merged.sourceOf.get(r) })),
  ]
    .sort((a, b) => (a.src === b.src ? a.line - b.line : a.src === 'Nội dung dán' ? -1 : 1))
    .slice(0, PREVIEW_MAX);

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title="Nhập danh sách lớp"
      subtitle={cls.name}
      icon={<Upload />}
      width="max-w-3xl"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button variant="primary" loading={busy} disabled={!merged.rows.length || tooMany || reading} onClick={() => void submit()}>
            {merged.rows.length ? `Nhập ${merged.rows.length} người` : 'Nhập danh sách'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 text-sm">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <label className="text-xs font-semibold text-muted" htmlFor="roster-paste">
              Dán danh sách
            </label>
            <div className="flex items-center gap-2">
              {file && (
                <span className="inline-flex max-w-[260px] items-center gap-1 rounded-md border border-line bg-surface2 py-0.5 pl-2 pr-0.5 text-xs">
                  <span className="truncate" title={file.name}>
                    {file.name}
                  </span>
                  <span className="num text-muted">· {file.parse.rows.length}</span>
                  <button type="button" className="grid h-5 w-5 place-items-center rounded text-muted hover:bg-surface3 hover:text-ink" onClick={() => setFile(null)} aria-label="Bỏ file đã chọn">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              <input ref={fileRef} type="file" accept=".csv,.txt,.xlsx" className="hidden" onChange={(e) => void pickFile(e.target.files?.[0])} />
              <Button size="sm" icon={<FileUp className="h-3.5 w-3.5" />} loading={reading} onClick={() => fileRef.current?.click()}>
                {file ? 'Chọn file khác' : 'Chọn file .csv / .xlsx'}
              </Button>
            </div>
          </div>
          <textarea
            id="roster-paste"
            data-autofocus
            className="field h-36 resize-y font-mono text-xs"
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'MSSV\tHọ tên\n2251220001\tNguyễn Văn An\n2251220002\tTrần Thị Bình'}
          />
          <p className="mt-1.5 text-2xs leading-relaxed text-muted">
            Mỗi dòng một người: {tm.userCode} và họ tên cách nhau bằng Tab (copy thẳng từ Excel), dấu phẩy hoặc dấu chấm phẩy. Dòng tiêu đề, cột STT và cột “Họ đệm” + “Tên” tách
            rời được tự nhận ra. Người đã có trong lớp được cập nhật họ tên, giữ nguyên PIN.
          </p>
          {fileErr && <p className="mt-1.5 text-xs text-crit">{fileErr}</p>}
        </div>

        {(merged.rows.length > 0 || problems.length > 0) && (
          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-muted">Xem trước</span>
              <Badge tone="ok" size="sm">
                <span className="num">{merged.rows.length}</span> hợp lệ
              </Badge>
              {updates > 0 && (
                <Badge tone="muted" size="sm">
                  <span className="num">{updates}</span> đã có trong lớp (cập nhật họ tên)
                </Badge>
              )}
              {merged.invalid.length > 0 && (
                <Badge tone="crit" size="sm">
                  <span className="num">{merged.invalid.length}</span> dòng sai
                </Badge>
              )}
              {merged.duplicates.length > 0 && (
                <Badge tone="warn" size="sm">
                  <span className="num">{merged.duplicates.length}</span> dòng trùng mã
                </Badge>
              )}
            </div>
            <div className="max-h-56 overflow-auto rounded-lg border border-line">
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="w-16">Dòng</th>
                    <th className="w-40">{tm.UserCode}</th>
                    <th>Họ tên</th>
                    <th>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((r, i) => (
                    <tr key={i} className={cx(r.reason && 'bg-crit/[0.03]')}>
                      <td className="num text-xs text-muted" title={r.src}>
                        {twoSources && r.src !== 'Nội dung dán' ? `F${r.line}` : r.line}
                      </td>
                      <td className={cx('font-mono text-xs', !r.studentCode && 'text-muted')}>{r.studentCode || '—'}</td>
                      <td className={cx('text-sm', !r.fullName && 'text-muted')}>{r.fullName || '—'}</td>
                      <td className="text-xs">
                        {r.reason ? (
                          <span className="text-crit">Bỏ qua: {r.reason}</span>
                        ) : existingCodes.has(r.studentCode) ? (
                          <span className="text-muted">Đã có – cập nhật họ tên</span>
                        ) : (
                          <span className="text-ok">Thêm mới</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {merged.rows.length + problems.length > PREVIEW_MAX && <p className="mt-1 text-2xs text-muted">Chỉ hiện {PREVIEW_MAX} dòng đầu.</p>}
            {twoSources && <p className="mt-1 text-2xs text-muted">“F12” = dòng 12 trong file {file?.name}.</p>}
          </div>
        )}

        <label className="flex cursor-pointer items-start gap-2.5">
          <input type="checkbox" className="mt-0.5" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          <span>
            <span className="font-medium text-ink">Thay thế toàn bộ danh sách</span>
            <span className="block text-xs text-muted">Xóa người hiện có trong lớp mà không có trong danh sách mới.</span>
          </span>
        </label>
        {replace && removed.length > 0 && (
          <Callout tone="warn">
            Sẽ xóa <b className="num">{removed.length}</b> người hiện có (kể cả PIN đã đặt): <span className="font-mono text-xs">{removed.slice(0, 12).join(', ')}</span>
            {removed.length > 12 ? ` và ${removed.length - 12} người khác` : ''}.
          </Callout>
        )}
        {tooMany && <Callout tone="crit">Mỗi lần nhập tối đa {IMPORT_MAX} người – hãy chia danh sách thành nhiều lần.</Callout>}
        {err && <FormError>{err}</FormError>}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ hướng dẫn kích hoạt

function GuideDialog({ cls, onClose }: { cls: ClassGroup; onClose: () => void }) {
  const tm = useTerms();
  const text = activationGuideText(cls, tm);
  const code = formatActivationCode(cls.activationCode);
  const lines = text.split('\n');
  return (
    <>
      <Modal
        open
        onClose={onClose}
        title="Hướng dẫn kích hoạt"
        subtitle={`Gửi cho ${tm.user} lớp ${cls.name} (qua nhóm lớp, email) hoặc in ra phát tại lớp.`}
        icon={<KeyRound />}
        width="max-w-xl"
        footer={
          <>
            <Button onClick={onClose}>Đóng</Button>
            <Button icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
              In
            </Button>
            <Button
              variant="primary"
              onClick={() => void copyText(text).then((ok) => ok && toast('success', 'Đã sao chép hướng dẫn', 'Dán vào nhóm lớp hoặc email gửi cho cả lớp.'))}
            >
              Sao chép
            </Button>
          </>
        }
      >
        <pre className="selectable max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-surface2/60 px-4 py-3 font-sans text-sm leading-relaxed text-ink">{text}</pre>
      </Modal>
      {createPortal(
        <div className="print-root" aria-hidden>
          <h1>HƯỚNG DẪN KÍCH HOẠT</h1>
          <p style={{ textAlign: 'center', marginTop: -4 }}>Lớp {cls.name}</p>
          <div style={{ margin: '14px auto', padding: '10px 0', border: '1.5px solid #333', textAlign: 'center', maxWidth: '60%' }}>
            <div style={{ fontSize: '9pt', color: '#555' }}>Mã kích hoạt</div>
            <div style={{ fontSize: '26pt', fontWeight: 700, letterSpacing: '0.16em', fontFamily: 'Consolas, monospace' }}>{code}</div>
          </div>
          {lines.slice(3).map((l, i) =>
            l ? (
              <p key={i} style={{ margin: '3px 0', fontWeight: l.endsWith(':') ? 700 : 400 }}>
                {l}
              </p>
            ) : (
              <div key={i} style={{ height: 8 }} />
            ),
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
