import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/common/Button'
import { Callout } from '../../components/common/Callout'
import { Field, TextInput } from '../../components/common/Field'
import { Icon } from '../../components/common/Icon'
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
        <Link to="/login" className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-ink"><Icon name="arrowLeft" size={14} /> Quay lại đăng nhập</Link>
        <h2 className="text-2xl font-bold tracking-tight">Quên mật khẩu</h2>
        <p className="mt-1.5 text-sm text-muted">Nhập tên đăng nhập hoặc email để nhận hướng dẫn đặt lại mật khẩu.</p>
      </div>
      {error && <Callout tone="crit" compact>{error}</Callout>}
      {done ? (
        <div className="space-y-3">
          <Callout tone="ok" title="Đã gửi yêu cầu">{done.message}</Callout>
          {done.resetToken && (
            <Callout tone="warn" title="Chế độ phát triển (chưa cấu hình email)">
              <p className="mb-2">Dùng token dưới đây để đặt lại mật khẩu.</p>
              <code className="num block break-all rounded-lg border border-line bg-surface2 p-2.5 text-xs text-ink">{done.resetToken}</code>
              <Link to={`/reset-password?token=${done.resetToken}`} className="link mt-3 inline-flex items-center gap-1 text-sm">Đặt lại mật khẩu ngay <Icon name="arrowRight" size={14} /></Link>
            </Callout>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <Field label="Tên đăng nhập hoặc Email">
            <div className="relative">
              <Icon name="mail" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <TextInput className="pl-10" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoFocus required placeholder="user@lcms.local" />
            </div>
          </Field>
          <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!identifier.trim()} icon="send">Gửi yêu cầu</Button>
        </form>
      )}
    </div>
  )
}
