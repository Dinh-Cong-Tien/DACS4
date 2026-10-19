import { useEffect, useRef, type ReactNode } from 'react'
import { cx } from '../../utils/cx'
import { Icon, type IconName } from './Icon'

export function Modal({ title, description, icon, onClose, children, footer, size = 'md', bodyClassName }: {
  title: ReactNode
  description?: ReactNode
  icon?: IconName
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  bodyClassName?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // Đưa focus vào hộp thoại để bàn phím hoạt động đúng
    const first = panel.current?.querySelector<HTMLElement>('input:not([type=checkbox]), select, textarea')
    first?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const width = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size]
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4 sm:p-6" role="dialog" aria-modal="true">
      <div className="absolute inset-0 animate-fadeIn bg-[#030712]/60 backdrop-blur-sm" onClick={onClose} />
      <div ref={panel} className={cx('card relative z-10 flex max-h-[90vh] w-full animate-scaleIn flex-col shadow-pop', width)}>
        <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="flex min-w-0 items-start gap-3">
            {icon && (
              <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
                <Icon name={icon} size={18} />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-semibold leading-6">{title}</h2>
              {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
            </div>
          </div>
          <button onClick={onClose} className="-mr-1.5 -mt-1 rounded-lg p-1.5 text-muted transition hover:bg-surface3 hover:text-ink" aria-label="Đóng">
            <Icon name="x" />
          </button>
        </header>
        <div className={cx('overflow-y-auto px-6 py-5', bodyClassName)}>{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line bg-surface2/50 px-6 py-4">{footer}</footer>}
      </div>
    </div>
  )
}
