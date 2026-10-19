import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/common/Button'
import { Callout } from '../../components/common/Callout'
import { Field, TextInput } from '../../components/common/Field'
import { Icon } from '../../components/common/Icon'
import { authApi } from '../../services/api/authApi'
import { cx } from '../../utils/cx'
import { errorMessage } from '../../utils/errors'

function strength(pw: string) {
  let s = 0
  if (pw.length >= 8) s++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++
  if (/\d/.test(pw)) s++
  if (/[^A-Za-z0-9]/.test(pw)) s++
  return s
}

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const [token, setToken] = useState(params.get('token') ?? '')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const mismatch = pw2.length > 0 && pw !== pw2
  const sc = strength(pw)
  const labels = ['', 'Yếu', 'Trung bình', 'Khá', 'Mạnh']
  const colors = ['', 'bg-crit', 'bg-warn', 'bg-info', 'bg-ok']

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await authApi.resetPassword(token.trim(), pw)
      setDone(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="space-y-5 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-ok/[0.12] text-ok"><Icon name="checkCircle" size={28} /></span>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Đã đặt lại mật khẩu</h2>
          <p className="mt-1.5 text-sm text-muted">Bạn có thể đăng nhập bằng mật khẩu mới ngay bây giờ.</p>
        </div>
        <Link to="/login" className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-accent-ink shadow-btn hover:bg-accent-strong">
          <Icon name="login" size={16} /> Đăng nhập
        </Link>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div>
        <Link to="/login" className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-ink"><Icon name="arrowLeft" size={14} /> Quay lại đăng nhập</Link>
        <h2 className="text-2xl font-bold tracking-tight">Đặt lại mật khẩu</h2>
        <p className="mt-1.5 text-sm text-muted">Mật khẩu mới tối thiểu 8 ký tự, gồm cả chữ và số.</p>
      </div>
      {error && <Callout tone="crit" compact>{error}</Callout>}
      <Field label="Token đặt lại"><TextInput value={token} onChange={(e) => setToken(e.target.value)} className="num" required /></Field>
      <Field label="Mật khẩu mới">
        <TextInput type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required />
        {pw && (
          <div className="mt-2">
            <div className="flex gap-1">
              {[1, 2, 3, 4].map((i) => <span key={i} className={cx('h-1 flex-1 rounded-full transition-colors', i <= sc ? colors[sc] : 'bg-line')} />)}
            </div>
            <div className="mt-1 text-2xs text-muted">Độ mạnh: <span className="font-semibold text-ink">{labels[sc] || 'Rất yếu'}</span></div>
          </div>
        )}
      </Field>
      <Field label="Nhập lại mật khẩu" error={mismatch ? 'Mật khẩu nhập lại không khớp' : null}>
        <TextInput type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" required />
      </Field>
      <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!token.trim() || pw.length < 8 || pw !== pw2} icon="key">Đặt lại mật khẩu</Button>
    </form>
  )
}
