import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/common/Button'
import { Field, TextInput } from '../../components/common/Field'
import { authApi } from '../../services/api/authApi'
import { errorMessage } from '../../utils/errors'

export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ message: string; resetToken?: string } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setDone(await authApi.forgotPassword(identifier))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Quên mật khẩu</h2>
        <p className="mt-1 text-sm text-muted">Nhập tên đăng nhập hoặc email để nhận hướng dẫn đặt lại mật khẩu.</p>
      </div>
      {error && <div role="alert" className="rounded-lg border border-crit/40 bg-crit/10 px-3.5 py-2.5 text-sm text-crit">{error}</div>}
      {done ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-ok/40 bg-ok/10 px-3.5 py-2.5 text-sm text-ok">{done.message}</div>
          {done.resetToken && (
            <div className="rounded-lg border border-warn/40 bg-warn/10 p-3.5 text-sm">
              <p className="mb-2 text-warn">Chế độ phát triển (chưa cấu hình email): dùng token dưới đây để đặt lại mật khẩu.</p>
              <code className="num block break-all rounded bg-surface2 p-2 text-xs">{done.resetToken}</code>
              <Link to={`/reset-password?token=${done.resetToken}`} className="mt-3 inline-block text-accent hover:underline">Đặt lại mật khẩu ngay →</Link>
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <Field label="Tên đăng nhập hoặc Email"><TextInput value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoFocus required /></Field>
          <Button type="submit" variant="primary" className="w-full py-2.5" loading={busy} disabled={!identifier.trim()}>Gửi yêu cầu</Button>
        </form>
      )}
      <div className="text-center text-sm"><Link to="/login" className="text-accent hover:underline">← Quay lại đăng nhập</Link></div>
    </div>
  )
}
