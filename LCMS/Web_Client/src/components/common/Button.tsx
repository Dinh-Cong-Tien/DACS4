import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cx } from '../../utils/cx'
import { Icon, type IconName } from './Icon'
import { Spinner } from './Spinner'

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'outline' | 'danger' | 'warn' | 'success'
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg'

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-accent-ink shadow-btn hover:bg-accent-strong active:translate-y-px disabled:hover:bg-accent',
  secondary:
    'border border-line bg-surface text-ink shadow-card hover:border-line-strong hover:bg-surface2 active:translate-y-px',
  soft: 'bg-accent/10 text-accent hover:bg-accent/15 active:translate-y-px',
  ghost: 'text-muted hover:bg-surface3/70 hover:text-ink',
  outline: 'border border-line-strong text-ink hover:border-accent/60 hover:text-accent',
  danger: 'bg-crit text-white shadow-btn hover:brightness-110 active:translate-y-px',
  warn: 'bg-warn text-[#1a1200] shadow-btn hover:brightness-105 active:translate-y-px',
  success: 'bg-ok text-[#04150d] shadow-btn hover:brightness-105 active:translate-y-px',
}

const SIZE: Record<ButtonSize, { btn: string; icon: number; only: string }> = {
  xs: { btn: 'h-7 gap-1.5 px-2.5 text-xs', icon: 13, only: 'h-7 w-7' },
  sm: { btn: 'h-8 gap-1.5 px-3 text-xs', icon: 14, only: 'h-8 w-8' },
  md: { btn: 'h-10 gap-2 px-4 text-sm', icon: 16, only: 'h-10 w-10' },
  lg: { btn: 'h-11 gap-2 px-5 text-sm', icon: 18, only: 'h-11 w-11' },
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: IconName
  iconRight?: IconName
  loading?: boolean
  block?: boolean
  children?: ReactNode
}

export function Button({ variant = 'secondary', size = 'md', icon, iconRight, loading, block, children, className, disabled, type = 'button', ...rest }: Props) {
  const s = SIZE[size]
  const iconOnly = !children && (icon || loading)
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-xl font-semibold transition-all duration-150',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:active:translate-y-0',
        iconOnly ? cx(s.only, 'p-0') : s.btn,
        block && 'w-full',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={s.icon} className="text-current" /> : icon ? <Icon name={icon} size={s.icon} /> : null}
      {children}
      {iconRight && !loading && <Icon name={iconRight} size={s.icon} />}
    </button>
  )
}

/** Nhóm nút dính liền nhau (segmented). */
export function ButtonGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('inline-flex items-center gap-1 rounded-xl border border-line bg-surface2 p-1', className)}>{children}</div>
}
