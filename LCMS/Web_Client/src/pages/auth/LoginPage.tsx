import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../components/common/Button'
import { Callout } from '../../components/common/Callout'
import { Field, TextInput } from '../../components/common/Field'
import { Icon } from '../../components/common/Icon'
import { useAuth } from '../../hooks/useAuth'
import { errorMessage } from '../../utils/errors'
import { homeFor } from '../../routes/guards'

export function LoginPage() {
  const { user, login } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (user) return <Navigate to={homeFor(user.role)} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const u = await login(identifier, password)
      const from = (loc.state as { from?: string } | null)?.from
      const allowed = from && (u.role === 'ADMIN' ? from.startsWith('/admin') : true)
      nav(allowed ? from! : homeFor(u.role), { replace: true })
    } catch (err) {
      setError(errorMessage(err, 'Đăng nhập thất bại'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div>
        <div className="eyebrow mb-2">Chào mừng trở lại</div>
        <h2 className="text-2xl font-bold tracking-tight">Đăng nhập hệ thống</h2>
        <p className="mt-1.5 text-sm text-muted">Sử dụng tài khoản do quản trị viên cấp để truy cập Dashboard.</p>
      </div>

      {error && <Callout tone="crit" compact>{error}</Callout>}

      <Field label="Tên đăng nhập hoặc Email">
        <div className="relative">
          <Icon name="user" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <TextInput className="pl-10" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" autoFocus placeholder="admin hoặc admin@lcms.local" required />
        </div>
      </Field>
      <Field label="Mật khẩu">
        <div className="relative">
          <Icon name="lock" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <TextInput type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" className="pl-10 pr-11" required />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted transition hover:bg-surface3 hover:text-ink" aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
            <Icon name={show ? 'eyeOff' : 'eye'} size={17} />
          </button>
        </div>
      </Field>

      <div className="flex items-center justify-end gap-3 text-sm sm:justify-between">
        <span className="hidden items-center gap-2 text-xs text-muted sm:flex"><Icon name="shieldCheck" size={14} className="text-ok" /> Phiên đăng nhập được bảo vệ bằng JWT</span>
        <Link to="/forgot-password" className="link text-sm">Quên mật khẩu?</Link>
      </div>

      <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!identifier.trim() || !password} iconRight="arrowRight">
        Đăng nhập
      </Button>

      <p className="pt-1 text-center text-xs text-muted">Chưa có tài khoản? Liên hệ quản trị viên phòng máy để được cấp quyền.</p>
    </form>
  )
}
