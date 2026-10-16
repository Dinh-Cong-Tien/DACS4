import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/common/Button'
import { Field, TextInput } from '../../components/common/Field'
import { authApi } from '../../services/api/authApi'
import { errorMessage } from '../../utils/errors'

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const [token, setToken] = useState(params.get('token') ?? '')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const mismatch = pw2.length > 0 && pw !== pw2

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
      <div className="space-y-4 text-center">
        <div className="rounded-lg border border-ok/40 bg-ok/10 px-4 py-3 text-sm text-ok">Đã đặt lại mật khẩu thành công.</div>
        <Link to="/login" className="inline-block rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-accent-ink">Đăng nhập</Link>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Đặt lại mật khẩu</h2>
        <p className="mt-1 text-sm text-muted">Mật khẩu mới tối thiểu 8 ký tự, gồm cả chữ và số.</p>
      </div>
      {error && <div role="alert" className="rounded-lg border border-crit/40 bg-crit/10 px-3.5 py-2.5 text-sm text-crit">{error}</div>}
      <Field label="Token đặt lại"><TextInput value={token} onChange={(e) => setToken(e.target.value)} className="num" required /></Field>
      <Field label="Mật khẩu mới"><TextInput type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required /></Field>
      <Field label="Nhập lại mật khẩu" error={mismatch ? 'Mật khẩu nhập lại không khớp' : null}><TextInput type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" required /></Field>
      <Button type="submit" variant="primary" className="w-full py-2.5" loading={busy} disabled={!token.trim() || pw.length < 8 || pw !== pw2}>Đặt lại mật khẩu</Button>
      <div className="text-center text-sm"><Link to="/login" className="text-accent hover:underline">← Quay lại đăng nhập</Link></div>
    </form>
  )
}
