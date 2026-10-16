import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../utils/cx'

type ToastType = 'success' | 'error' | 'info' | 'warn'
interface ToastItem {
  id: number
  type: ToastType
  message: string
}

interface ToastApi {
  success: (m: string) => void
  error: (m: string) => void
  info: (m: string) => void
  warn: (m: string) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const TONE: Record<ToastType, string> = {
  success: 'border-ok/50 text-ok',
  error: 'border-crit/50 text-crit',
  info: 'border-info/50 text-info',
  warn: 'border-warn/50 text-warn',
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const seq = useRef(0)

  const push = useCallback((type: ToastType, message: string) => {
    const id = ++seq.current
    setItems((cur) => [...cur.slice(-4), { id, type, message }])
    window.setTimeout(() => setItems((cur) => cur.filter((t) => t.id !== id)), type === 'error' ? 7000 : 4500)
  }, [])

  const api = useMemo<ToastApi>(
    () => ({
      success: (m) => push('success', m),
      error: (m) => push('error', m),
      info: (m) => push('info', m),
      warn: (m) => push('warn', m),
    }),
    [push],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            role="status"
            className={cx('pointer-events-auto animate-fadeUp rounded-lg border bg-surface px-4 py-3 text-sm shadow-card', TONE[t.type])}
          >
            <span className="text-ink">{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToastContext(): ToastApi {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast phải nằm trong ToastProvider')
  return ctx
}
