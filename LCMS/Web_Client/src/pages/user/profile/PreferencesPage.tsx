import { useEffect, useState } from 'react'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { Field, Select, Toggle } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { applyTheme } from '../../../hooks/useTheme'
import { useToast } from '../../../hooks/useToast'
import { userApi } from '../../../services/api/userApi'
import type { Preferences } from '../../../types'
import { errorMessage } from '../../../utils/errors'
import { ProfileTabs } from './ProfileTabs'

export function PreferencesPage() {
  const toast = useToast()
  const [p, setP] = useState<Preferences | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    userApi.preferences().then(setP).catch((e) => toast.error(errorMessage(e)))
  }, [toast])

  if (!p) return <PageLoader />
  const set = <K extends keyof Preferences>(k: K, v: Preferences[K]) => setP({ ...p, [k]: v })

  async function save() {
    setBusy(true)
    try {
      const saved = await userApi.setPreferences(p!)
      setP(saved)
      applyTheme(saved.theme)
      toast.success('Đã lưu tùy chọn')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="Tùy chọn" />
      <ProfileTabs />
      <Card className="max-w-xl">
        <div className="space-y-5">
          <Field label="Giao diện">
            <Select value={p.theme} onChange={(e) => set('theme', e.target.value as Preferences['theme'])}>
              <option value="system">Theo hệ thống</option><option value="dark">Tối</option><option value="light">Sáng</option>
            </Select>
          </Field>
          <Field label="Ngôn ngữ" hint="Hiện giao diện hiển thị bằng tiếng Việt.">
            <Select value={p.language} onChange={(e) => set('language', e.target.value as Preferences['language'])}>
              <option value="vi">Tiếng Việt</option><option value="en">English</option>
            </Select>
          </Field>
          <Field label="Chu kỳ làm mới dữ liệu (giây)" hint="2 – 60 giây.">
            <Select value={p.refreshSeconds} onChange={(e) => set('refreshSeconds', Number(e.target.value))}>
              {[2, 5, 10, 15, 30, 60].map((s) => <option key={s} value={s}>{s} giây</option>)}
            </Select>
          </Field>
          <div className="flex items-center justify-between"><span className="text-sm">Bảng gọn (compact)</span><Toggle checked={p.compactTables} onChange={(v) => set('compactTables', v)} label="Bảng gọn" /></div>
          <div className="flex items-center justify-between"><span className="text-sm">Âm báo khi có thông báo mới</span><Toggle checked={p.notificationSound} onChange={(v) => set('notificationSound', v)} label="Âm báo" /></div>
          <div className="flex justify-end"><Button variant="primary" loading={busy} onClick={save}>Lưu tùy chọn</Button></div>
        </div>
      </Card>
    </>
  )
}
