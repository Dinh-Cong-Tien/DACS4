// Đổi mật khẩu (v1.3, POST /auth/change-password). Sai mật khẩu hiện tại → 400 hiện ngay trong hộp thoại
// (không đăng xuất – interceptor chỉ đăng xuất khi 401); thử sai quá nhiều → 429.
import { AlertCircle, Eye, EyeOff, KeyRound } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { mapPasswordError, PASSWORD_MAX, PASSWORD_MIN, passwordStrength, validatePasswordChange, type PasswordErrors, type PasswordField } from '../lib/password';
import { useAuth } from '../store/authStore';
import { Button, Modal, cx, toast } from './ui';

function PasswordInput({
  id,
  label,
  error,
  hint,
  show,
  onToggleShow,
  inputRef,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  label: string;
  error?: string;
  hint?: React.ReactNode;
  show: boolean;
  onToggleShow?: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const msgId = `${id}-msg`;
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <input
          {...rest}
          ref={inputRef}
          id={id}
          type={show ? 'text' : 'password'}
          className={cx('input', onToggleShow && 'pr-10', error && 'border-crit/70 focus:border-crit')}
          aria-invalid={!!error}
          aria-describedby={error || hint ? msgId : undefined}
          spellCheck={false}
        />
        {onToggleShow && (
          <button
            type="button"
            onClick={onToggleShow}
            className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-muted transition hover:bg-surface3 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            aria-pressed={show}
            title={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          >
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
      {error ? (
        <div id={msgId} className="mt-1.5 flex items-center gap-1.5 text-xs text-crit">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </div>
      ) : hint ? (
        <div id={msgId} className="mt-1.5">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

const STRENGTH = [
  { label: '', bar: 'bg-line' },
  { label: 'Quá ngắn', bar: 'bg-crit' },
  { label: 'Đạt yêu cầu', bar: 'bg-warn' },
  { label: 'Mạnh', bar: 'bg-ok' },
];

/**
 * `forced` (FT-01): lần đăng nhập đầu bằng mật khẩu mẫu / mật khẩu do quản trị viên đặt → không đóng được,
 * chỉ có Đổi mật khẩu hoặc Đăng xuất.
 */
export function ChangePasswordDialog({ open, onClose, forced = false }: { open: boolean; onClose: () => void; forced?: boolean }) {
  const uid = useId();
  const formId = `${uid}-form`;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const refs = { current: useRef<HTMLInputElement>(null), next: useRef<HTMLInputElement>(null), confirm: useRef<HTMLInputElement>(null) };

  useEffect(() => {
    if (open) {
      setCurrent('');
      setNext('');
      setConfirm('');
      setErrors({});
      setGeneral(null);
      setSubmitted(false);
      setBusy(false);
      setShow(false);
    }
  }, [open]);

  // Sau lần bấm đầu tiên: kiểm tra lại ngay khi gõ (lỗi biến mất khi đã sửa đúng).
  useEffect(() => {
    if (submitted) setErrors(validatePasswordChange(current, next, confirm));
  }, [submitted, current, next, confirm]);

  // Sửa ô đang báo lỗi từ Server → ẩn lỗi của ô đó.
  const edit = (f: PasswordField, set: (v: string) => void, v: string) => {
    set(v);
    if (!submitted) setErrors((e) => (e[f] ? { ...e, [f]: undefined } : e));
  };
  const focusField = (f: PasswordField) => setTimeout(() => refs[f].current?.focus(), 0);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setSubmitted(true);
    setGeneral(null);
    const v = validatePasswordChange(current, next, confirm);
    setErrors(v);
    const first = (['current', 'next', 'confirm'] as PasswordField[]).find((f) => v[f]);
    if (first) {
      focusField(first);
      return;
    }
    setBusy(true);
    try {
      await api.changePassword(current, next);
      useAuth.getState().setMustChangePassword(false);
      toast('success', 'Đã đổi mật khẩu', forced ? 'Từ giờ đăng nhập bằng mật khẩu mới.' : 'Dùng mật khẩu mới từ lần đăng nhập sau. Phiên đang mở vẫn tiếp tục hoạt động.');
      onClose();
    } catch (err) {
      const a = apiError(err);
      const m = mapPasswordError(a.status, a.message);
      setBusy(false);
      setSubmitted(false); // giữ lỗi Server tới khi người dùng bấm lại
      if (m.field) {
        setErrors({ [m.field]: m.message });
        if (m.field === 'current') setCurrent('');
        focusField(m.field);
      } else setGeneral(m.message);
    }
  };

  const strength = passwordStrength(next);

  return (
    <Modal
      open={open}
      onClose={() => !busy && !forced && onClose()}
      icon={<KeyRound />}
      title={forced ? 'Đặt mật khẩu mới' : 'Đổi mật khẩu'}
      subtitle={
        forced
          ? 'Tài khoản đang dùng mật khẩu mặc định hoặc mật khẩu do quản trị viên cấp. Đặt mật khẩu riêng để tiếp tục.'
          : 'Áp dụng từ lần đăng nhập sau; phiên đang mở vẫn hoạt động tới khi hết hạn.'
      }
      width="max-w-md"
      dismissable={!busy && !forced}
      footer={
        <>
          {forced ? (
            <Button onClick={() => useAuth.getState().logout('manual')} disabled={busy}>
              Đăng xuất
            </Button>
          ) : (
            <Button onClick={onClose} disabled={busy}>
              Hủy
            </Button>
          )}
          <Button type="submit" form={formId} variant="primary" loading={busy} icon={<KeyRound className="h-4 w-4" />}>
            Đổi mật khẩu
          </Button>
        </>
      }
    >
      <form id={formId} className="space-y-4" onSubmit={submit} noValidate>
        {general && (
          <div className="flex items-start gap-2 rounded-xl border border-crit/30 bg-crit/[0.07] px-3.5 py-2.5 text-sm text-crit" role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {general}
          </div>
        )}
        <PasswordInput
          id={`${uid}-cur`}
          label="Mật khẩu hiện tại"
          autoComplete="current-password"
          data-autofocus
          value={current}
          onChange={(e) => edit('current', setCurrent, e.target.value)}
          error={errors.current}
          show={show}
          onToggleShow={() => setShow((v) => !v)}
          inputRef={refs.current}
        />
        <PasswordInput
          id={`${uid}-new`}
          label="Mật khẩu mới"
          autoComplete="new-password"
          maxLength={PASSWORD_MAX}
          value={next}
          onChange={(e) => edit('next', setNext, e.target.value)}
          error={errors.next}
          show={show}
          inputRef={refs.next}
          hint={
            <div className="flex items-center gap-2">
              <div className="flex flex-1 gap-1" aria-hidden="true">
                {[1, 2, 3].map((i) => (
                  <span key={i} className={cx('h-1 flex-1 rounded-full transition-colors', strength >= i ? STRENGTH[strength].bar : 'bg-line')} />
                ))}
              </div>
              <span className="whitespace-nowrap text-2xs text-muted">
                {PASSWORD_MIN}–{PASSWORD_MAX} ký tự{strength ? ` · ${STRENGTH[strength].label}` : ''}
              </span>
            </div>
          }
        />
        <PasswordInput
          id={`${uid}-confirm`}
          label="Nhập lại mật khẩu mới"
          autoComplete="new-password"
          maxLength={PASSWORD_MAX}
          value={confirm}
          onChange={(e) => edit('confirm', setConfirm, e.target.value)}
          error={errors.confirm ?? (!submitted && confirm && next.startsWith(confirm) === false ? 'Chưa khớp với mật khẩu mới.' : undefined)}
          show={show}
          inputRef={refs.confirm}
        />
      </form>
    </Modal>
  );
}
