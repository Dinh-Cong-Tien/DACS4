import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon, type IconName } from '../components/common/Icon'
import { cx } from '../utils/cx'

type ToastType = 'success' | 'error' | 'info' | 'warn'
interface ToastItem {
  id: number
  type: ToastType
  message: string
  title?: string
  ttl: number
}

interface ToastApi {
  success: (m: string, title?: string) => void
  error: (m: string, title?: string) => void
  info: (m: string, title?: string) => void
  warn: (m: string, title?: string) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const META: Record<ToastType, { icon: IconName; color: string; bar: string; title: string }> = {
  success: { icon: 'checkCircle', color: 'text-ok', bar: 'bg-ok', title: 'Thành công' },
  error: { icon: 'xCircle', color: 'text-crit', bar: 'bg-crit', title: 'Có lỗi xảy ra' },
  info: { icon: 'info', color: 'text-info', bar: 'bg-info', title: 'Thông tin' },
  warn: { icon: 'alertCircle', color: 'text-warn', bar: 'bg-warn', title: 'Lưu ý' },
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const seq = useRef(0)

  const dismiss = useCallback((id: number) => setItems((cur) => cur.filter((t) => t.id !== id)), [])

  const push = useCallback((type: ToastType, message: string, title?: string) => {
    const id = ++seq.current
    const ttl = type === 'error' ? 7000 : 4500
    setItems((cur) => [...cur.slice(-4), { id, type, message, title, ttl }])
    window.setTimeout(() => dismiss(id), ttl)
  }, [dismiss])

  const api = useMemo<ToastApi>(
    () => ({
      success: (m, t) => push('success', m, t),
      error: (m, t) => push('error', m, t),
      info: (m, t) => push('info', m, t),
      warn: (m, t) => push('warn', m, t),
    }),
    [push],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(92vw,400px)] flex-col gap-2.5" aria-live="polite">
        {items.map((t) => {
          const m = META[t.type]
          return (
            <div key={t.id} role="status" className="card pointer-events-auto relative animate-slideRight overflow-hidden shadow-pop">
              <div className="flex items-start gap-3 px-4 py-3.5">
                <Icon name={m.icon} size={20} className={cx('mt-0.5 shrink-0', m.color)} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold leading-5">{t.title ?? m.title}</div>
                  <div className="mt-0.5 text-sm leading-5 text-muted">{t.message}</div>
                </div>
                <button onClick={() => dismiss(t.id)} className="-mr-1 -mt-0.5 rounded-md p-1 text-muted transition hover:bg-surface3 hover:text-ink" aria-label="Đóng thông báo">
                  <Icon name="x" size={14} />
                </button>
              </div>
              <span className={cx('absolute bottom-0 left-0 h-0.5 w-full origin-left animate-toastBar', m.bar)} style={{ animationDuration: `${t.ttl}ms` }} />
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToastContext(): ToastApi {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast phải nằm trong ToastProvider')
  return ctx
}
