import { useEffect, useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { Select, SettingRow, Toggle } from '../../../components/common/Field'
import { Icon, type IconName } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { applyTheme } from '../../../hooks/useTheme'
import { useToast } from '../../../hooks/useToast'
import { userApi } from '../../../services/api/userApi'
import type { Preferences } from '../../../types'
import { cx } from '../../../utils/cx'
import { errorMessage } from '../../../utils/errors'
import { ProfileTabs } from './ProfileTabs'

const THEMES: { key: Preferences['theme']; label: string; desc: string; icon: IconName; preview: string }[] = [
  { key: 'system', label: 'Theo hệ thống', desc: 'Tự đổi theo thiết bị', icon: 'monitor', preview: 'bg-gradient-to-br from-[#f4f6fa] to-[#0f1523]' },
  { key: 'light', label: 'Sáng', desc: 'Nền trắng, chữ tối', icon: 'sun', preview: 'bg-[#f4f6fa]' },
  { key: 'dark', label: 'Tối', desc: 'Dịu mắt khi trực đêm', icon: 'moon', preview: 'bg-[#0f1523]' },
]

export function PreferencesPage() {
  const toast = useToast()
  const [p, setP] = useState<Preferences | null>(null)
  const [saved, setSaved] = useState<Preferences | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    userApi.preferences().then((v) => { setP(v); setSaved(v) }).catch((e) => toast.error(errorMessage(e)))
  }, [toast])

  if (!p) return <PageLoader />
  const set = <K extends keyof Preferences>(k: K, v: Preferences[K]) => setP({ ...p, [k]: v })
  const dirty = JSON.stringify(p) !== JSON.stringify(saved)

  async function save() {
    setBusy(true)
    try {
      const v = await userApi.setPreferences(p!)
      setP(v)
      setSaved(v)
      applyTheme(v.theme)
      toast.success('Đã lưu tùy chọn')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const revert = () => { if (saved) { setP(saved); applyTheme(saved.theme) } }

  return (
    <>
      <PageHeader eyebrow="Tài khoản" title="Tùy chọn giao diện" subtitle="Cá nhân hóa cách hiển thị. Tùy chọn được lưu trên máy chủ và áp dụng ở mọi thiết bị bạn đăng nhập."
        actions={dirty ? <Badge tone="accent" dot>Có thay đổi chưa lưu</Badge> : undefined} />
      <ProfileTabs />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Giao diện" icon="sun" subtitle="Xem trước ngay khi chọn, lưu để áp dụng vĩnh viễn">
            <div className="grid gap-3 sm:grid-cols-3">
              {THEMES.map((t) => {
                const active = p.theme === t.key
                return (
                  <button key={t.key} type="button" onClick={() => { set('theme', t.key); applyTheme(t.key) }} className={cx('group rounded-2xl border p-3 text-left transition', active ? 'border-accent bg-accent/[0.06] ring-2 ring-accent/20' : 'border-line hover:border-line-strong')} aria-pressed={active}>
                    <div className={cx('relative mb-3 h-20 overflow-hidden rounded-xl border border-line', t.preview)}>
                      <span className="absolute left-2 top-2 h-2 w-12 rounded bg-black/20" /><span className="absolute left-2 top-6 h-10 w-8 rounded bg-white/40" /><span className="absolute left-12 top-6 h-10 w-16 rounded bg-black/15" />
                      {active && <span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-accent text-accent-ink"><Icon name="check" size={12} strokeWidth={3} /></span>}
                    </div>
                    <div className="flex items-center gap-2 text-sm font-semibold"><Icon name={t.icon} size={15} className={active ? 'text-accent' : 'text-muted'} />{t.label}</div>
                    <div className="mt-0.5 text-xs text-muted">{t.desc}</div>
                  </button>
                )
              })}
            </div>
          </Card>
          <Card title="Hiển thị & dữ liệu" icon="sliders">
            <div className="divide-y divide-line">
              <SettingRow label="Ngôn ngữ" description="Hiện giao diện chỉ hỗ trợ tiếng Việt.">
                <Select className="w-40" value={p.language} onChange={(e) => set('language', e.target.value as Preferences['language'])}>
                  <option value="vi">Tiếng Việt</option><option value="en">English</option>
                </Select>
              </SettingRow>
              <SettingRow label="Chu kỳ làm mới dữ liệu" description="Khoảng thời gian tải lại số liệu khi không có sự kiện realtime.">
                <Select className="num w-32" value={p.refreshSeconds} onChange={(e) => set('refreshSeconds', Number(e.target.value))}>
                  {[2, 5, 10, 15, 30, 60].map((s) => <option key={s} value={s}>{s} giây</option>)}
                </Select>
              </SettingRow>
              <SettingRow label="Bảng gọn (compact)" description="Giảm khoảng cách dòng để hiển thị nhiều thiết bị hơn.">
                <Toggle checked={p.compactTables} onChange={(v) => set('compactTables', v)} label="Bảng gọn" />
              </SettingRow>
              <SettingRow label="Âm báo thông báo mới" description="Phát âm thanh ngắn khi có cảnh báo hoặc sự kiện thiết bị.">
                <Toggle checked={p.notificationSound} onChange={(v) => set('notificationSound', v)} label="Âm báo" />
              </SettingRow>
            </div>
          </Card>
          <div className="flex items-center justify-end gap-2">
            {dirty && <Button variant="ghost" icon="rotate" onClick={revert}>Hoàn tác</Button>}
            <Button variant="primary" icon="check" loading={busy} disabled={!dirty} onClick={save}>Lưu tùy chọn</Button>
          </div>
        </div>
        <Card title="Phím tắt" icon="keyboard">
          <ul className="space-y-2.5 text-sm">
            {[['Esc', 'Đóng hộp thoại'], ['Tab', 'Di chuyển giữa các điều khiển'], ['F11', 'Toàn màn hình khi xem máy trạm']].map(([k, v]) => (
              <li key={k} className="flex items-center justify-between gap-3"><span className="text-muted">{v}</span><kbd className="kbd">{k}</kbd></li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  )
}
