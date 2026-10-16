import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../components/common/Button'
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
        <h2 className="text-2xl font-semibold tracking-tight">Đăng nhập</h2>
        <p className="mt-1 text-sm text-muted">Dùng tài khoản do quản trị viên cấp.</p>
      </div>
      {error && <div role="alert" className="rounded-lg border border-crit/40 bg-crit/10 px-3.5 py-2.5 text-sm text-crit">{error}</div>}
      <Field label="Tên đăng nhập hoặc Email">
        <TextInput value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" autoFocus placeholder="admin" required />
      </Field>
      <Field label="Mật khẩu">
        <div className="relative">
          <TextInput type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" className="pr-10" required />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted hover:text-ink" aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
            <Icon name={show ? 'eyeOff' : 'eye'} size={17} />
          </button>
        </div>
      </Field>
      <Button type="submit" variant="primary" className="w-full py-2.5" loading={busy} disabled={!identifier.trim() || !password}>Đăng nhập</Button>
      <div className="text-center text-sm"><Link to="/forgot-password" className="text-accent hover:underline">Quên mật khẩu?</Link></div>
    </form>
  )
}
