import { useState, type FormEvent } from 'react'
import { Button } from '../../../components/common/Button'
import { Callout } from '../../../components/common/Callout'
import { Card } from '../../../components/common/Card'
import { Field, TextInput } from '../../../components/common/Field'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { useToast } from '../../../hooks/useToast'
import { authApi } from '../../../services/api/authApi'
import { cx } from '../../../utils/cx'
import { errorMessage } from '../../../utils/errors'
import { ProfileTabs } from './ProfileTabs'

const RULES = [
  { key: 'len', label: 'Ít nhất 8 ký tự', test: (p: string) => p.length >= 8 },
  { key: 'alpha', label: 'Có chữ cái', test: (p: string) => /[A-Za-z]/.test(p) },
  { key: 'digit', label: 'Có chữ số', test: (p: string) => /\d/.test(p) },
  { key: 'mix', label: 'Có chữ hoa hoặc ký tự đặc biệt', test: (p: string) => /[A-Z]/.test(p) || /[^A-Za-z0-9]/.test(p) },
]

function PasswordInput({ value, onChange, autoComplete, autoFocus }: { value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <TextInput type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} className="pr-11" />
      <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted transition hover:bg-surface3 hover:text-ink" aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
        <Icon name={show ? 'eyeOff' : 'eye'} size={16} />
      </button>
    </div>
  )
}

export function ChangePasswordPage() {
  const toast = useToast()
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const passed = RULES.filter((r) => r.test(pw)).length
  const strength = pw ? passed : 0
  const strengthLabel = ['', 'Yếu', 'Trung bình', 'Khá', 'Mạnh'][strength]
  const strengthCls = ['bg-line', 'bg-crit', 'bg-warn', 'bg-info', 'bg-ok'][strength]
  const valid = !!cur && RULES.slice(0, 3).every((r) => r.test(pw)) && pw === pw2 && pw !== cur

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    setError(null)
    try {
      await authApi.changePassword(cur, pw)
      toast.success('Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị đăng xuất.')
      setCur(''); setPw(''); setPw2('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader eyebrow="Tài khoản" title="Đổi mật khẩu" subtitle="Dùng mật khẩu mạnh và không dùng lại ở nơi khác để bảo vệ quyền giám sát phòng máy" />
      <ProfileTabs />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Mật khẩu mới" icon="key" className="lg:col-span-2">
          <form onSubmit={submit} className="space-y-5">
            {error && <Callout tone="crit" compact>{error}</Callout>}
            <Field label="Mật khẩu hiện tại" required><PasswordInput value={cur} onChange={setCur} autoComplete="current-password" autoFocus /></Field>
            <Field label="Mật khẩu mới" required error={pw && cur && pw === cur ? 'Mật khẩu mới phải khác mật khẩu hiện tại' : null}>
              <PasswordInput value={pw} onChange={setPw} autoComplete="new-password" />
              <div className="mt-2.5 flex items-center gap-3">
                <div className="flex flex-1 gap-1">{[1, 2, 3, 4].map((i) => <span key={i} className={cx('h-1.5 flex-1 rounded-full transition-colors', i <= strength ? strengthCls : 'bg-line')} />)}</div>
                <span className={cx('num w-20 text-right text-xs font-semibold', strength >= 3 ? 'text-ok' : strength === 2 ? 'text-warn' : strength === 1 ? 'text-crit' : 'text-muted')}>{strengthLabel || '—'}</span>
              </div>
            </Field>
            <Field label="Nhập lại mật khẩu mới" required error={pw2 && pw !== pw2 ? 'Mật khẩu nhập lại không khớp' : null}>
              <PasswordInput value={pw2} onChange={setPw2} autoComplete="new-password" />
            </Field>
            <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
              <span className="text-xs text-muted">Sau khi đổi, mọi phiên đăng nhập khác sẽ bị đăng xuất.</span>
              <Button type="submit" variant="primary" icon="check" loading={busy} disabled={!valid}>Đổi mật khẩu</Button>
            </div>
          </form>
        </Card>
        <Card title="Yêu cầu mật khẩu" icon="shieldCheck">
          <ul className="space-y-2.5">
            {RULES.map((r, i) => {
              const ok = r.test(pw)
              return (
                <li key={r.key} className={cx('flex items-center gap-2.5 text-sm transition', ok ? 'text-ok' : 'text-muted')}>
                  <span className={cx('grid h-5 w-5 shrink-0 place-items-center rounded-full border', ok ? 'border-ok bg-ok/[0.12]' : 'border-line')}><Icon name="check" size={11} strokeWidth={3} className={ok ? '' : 'opacity-0'} /></span>
                  {r.label}{i === 3 && <span className="text-2xs text-muted">(khuyến nghị)</span>}
                </li>
              )
            })}
          </ul>
          <p className="mt-4 border-t border-line pt-3 text-xs text-muted">Mật khẩu được băm trước khi lưu; hệ thống không thể khôi phục mật khẩu cũ.</p>
        </Card>
      </div>
    </>
  )
}
