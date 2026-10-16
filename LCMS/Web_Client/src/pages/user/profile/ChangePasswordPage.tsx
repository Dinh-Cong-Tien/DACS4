import { useState, type FormEvent } from 'react'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { Field, TextInput } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { useToast } from '../../../hooks/useToast'
import { authApi } from '../../../services/api/authApi'
import { errorMessage } from '../../../utils/errors'
import { ProfileTabs } from './ProfileTabs'

export function ChangePasswordPage() {
  const toast = useToast()
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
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
      <PageHeader title="Đổi mật khẩu" />
      <ProfileTabs />
      <Card className="max-w-xl">
        <form onSubmit={submit} className="space-y-4">
          {error && <div role="alert" className="rounded-lg border border-crit/40 bg-crit/10 px-3.5 py-2.5 text-sm text-crit">{error}</div>}
          <Field label="Mật khẩu hiện tại"><TextInput type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" /></Field>
          <Field label="Mật khẩu mới" hint="Tối thiểu 8 ký tự, gồm cả chữ và số."><TextInput type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
          <Field label="Nhập lại mật khẩu mới" error={pw2 && pw !== pw2 ? 'Không khớp' : null}><TextInput type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></Field>
          <div className="flex justify-end"><Button type="submit" variant="primary" loading={busy} disabled={!cur || pw.length < 8 || pw !== pw2}>Đổi mật khẩu</Button></div>
        </form>
      </Card>
    </>
  )
}
