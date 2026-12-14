// Bộ thành phần giao diện dùng chung: token màu qua CSS variables, bo góc nhỏ, phẳng; màu trạng thái chỉ dùng cho trạng thái.
import { AlertCircle, AlertTriangle, ArrowUpRight, CheckCircle2, Info, Loader2, RefreshCw, X, XCircle } from 'lucide-react';
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ElementType,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

export const cx = (...c: (string | false | null | undefined | 0)[]) => c.filter(Boolean).join(' ');

export type Tone = 'ok' | 'warn' | 'crit' | 'info' | 'accent' | 'muted';

/** Nền nhạt + chữ màu theo tông (ô biểu tượng, chip). */
export const TONE_SOFT: Record<Tone, string> = {
  ok: 'bg-ok/[0.12] text-ok',
  warn: 'bg-warn/[0.12] text-warn',
  crit: 'bg-crit/[0.12] text-crit',
  info: 'bg-info/[0.12] text-info',
  accent: 'bg-accent/[0.12] text-accent',
  muted: 'bg-muted/[0.12] text-muted',
};
export const TONE_TEXT: Record<Tone, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  crit: 'text-crit',
  info: 'text-info',
  accent: 'text-accent',
  muted: 'text-muted',
};
export const TONE_BG: Record<Tone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  crit: 'bg-crit',
  info: 'bg-info',
  accent: 'bg-accent',
  muted: 'bg-muted',
};

/** Đóng menu/popover khi bấm ra ngoài hoặc nhấn Escape. */
export function useDismiss(ref: RefObject<HTMLElement>, open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [ref, open, onClose]);
}

// ---------------- Button ----------------
type Variant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'outline' | 'danger' | 'danger-outline' | 'success';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent font-medium text-accent-ink hover:brightness-110 disabled:hover:brightness-100',
  secondary: 'border border-line-strong bg-surface2 text-ink hover:bg-surface3',
  soft: 'border border-accent/30 bg-accent/[0.08] text-accent hover:bg-accent/[0.14]',
  ghost: 'text-muted hover:bg-surface3/70 hover:text-ink',
  outline: 'border border-line-strong/70 text-ink hover:border-line-strong hover:bg-surface3/60',
  danger: 'bg-crit text-white hover:brightness-110',
  'danger-outline': 'border border-crit/40 bg-crit/[0.06] text-crit hover:bg-crit/[0.12]',
  success: 'bg-ok text-white hover:brightness-110',
};
type Size = 'xs' | 'sm' | 'md' | 'lg';
const SIZE: Record<Size, string> = {
  xs: 'h-6 gap-1 px-2 text-xs',
  sm: 'h-7 gap-1.5 px-2.5 text-xs',
  md: 'h-8 gap-1.5 px-3 text-sm',
  lg: 'h-10 gap-2 px-4 text-sm',
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  block?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, icon, block, children, className, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors duration-100',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:cursor-not-allowed disabled:opacity-50',
        SIZE[size],
        block && 'w-full',
        VARIANT[variant],
        className,
      )}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

/** Nút chỉ có biểu tượng (header, thanh công cụ). */
export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }>(function IconButton(
  { className, active, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      {...rest}
      className={cx(
        'relative grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface3 hover:text-ink disabled:opacity-40',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        active && 'bg-surface3 text-ink',
        className,
      )}
    />
  );
});

// ---------------- Badge / dot ----------------
const BADGE_SOFT: Record<Tone, string> = {
  ok: 'border border-ok/30 bg-ok/[0.08] text-ok',
  warn: 'border border-warn/30 bg-warn/[0.08] text-warn',
  crit: 'border border-crit/35 bg-crit/[0.09] text-crit',
  info: 'border border-info/30 bg-info/[0.08] text-info',
  accent: 'border border-accent/30 bg-accent/[0.08] text-accent',
  muted: 'border border-line-strong/70 bg-surface3/60 text-muted',
};
const BADGE_SOLID: Record<Tone, string> = {
  ok: 'bg-ok text-[#04150d]',
  warn: 'bg-warn text-[#1a1200]',
  crit: 'bg-crit text-white',
  info: 'bg-info text-[#031320]',
  accent: 'bg-accent text-accent-ink',
  muted: 'bg-muted text-bg',
};

export function Badge({
  tone = 'muted',
  children,
  dot,
  pulse,
  solid,
  size = 'md',
  icon,
  className,
  title,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
  pulse?: boolean;
  solid?: boolean;
  size?: 'sm' | 'md';
  icon?: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md font-medium leading-none',
        size === 'sm' ? 'h-[18px] px-1.5 text-2xs' : 'h-[22px] px-2 text-xs',
        solid ? BADGE_SOLID[tone] : BADGE_SOFT[tone],
        className,
      )}
    >
      {dot && (
        <span className="relative flex h-1.5 w-1.5">
          {pulse && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" />}
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" />
        </span>
      )}
      {icon}
      {children}
    </span>
  );
}

export function LiveDot({ tone = 'ok', pulse, size = 8, className }: { tone?: Tone; pulse?: boolean; size?: number; className?: string }) {
  return (
    <span className={cx('relative inline-flex shrink-0', className)} style={{ width: size, height: size }}>
      {pulse && <span className={cx('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', TONE_BG[tone])} />}
      <span className={cx('relative inline-flex h-full w-full rounded-full', TONE_BG[tone])} />
    </span>
  );
}

/** Ô vuông chứa biểu tượng: nền trung tính, biểu tượng mang màu theo tông. */
export function IconTile({ tone = 'accent', children, size = 'md', className }: { tone?: Tone; children: ReactNode; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return (
    <span
      className={cx(
        'grid shrink-0 place-items-center border border-line bg-surface2',
        size === 'sm' ? 'h-7 w-7 rounded-lg [&>svg]:h-3.5 [&>svg]:w-3.5' : size === 'lg' ? 'h-10 w-10 rounded-xl [&>svg]:h-5 [&>svg]:w-5' : 'h-8 w-8 rounded-lg [&>svg]:h-4 [&>svg]:w-4',
        TONE_TEXT[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

// ---------------- Avatar ----------------
const AVATAR = ['bg-accent/[0.16] text-accent', 'bg-surface3 text-ink/85', 'bg-ok/[0.14] text-ok', 'bg-info/[0.14] text-info'];
export const initials = (name?: string | null) => {
  // Chỉ lấy các từ bắt đầu bằng chữ cái: "Nguyễn Văn Nam (K22)" → "NN" (bỏ "(K22)")
  const w = (name ?? '').trim().split(/\s+/).filter((x) => /^\p{L}/u.test(x));
  return ((w[0]?.[0] ?? '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase() || '?';
};
export function Avatar({ name, size = 36, status, className }: { name?: string | null; size?: number; status?: Tone; className?: string }) {
  let h = 0;
  for (const c of name ?? '') h = (h * 31 + c.charCodeAt(0)) % 9973;
  return (
    <span className={cx('relative inline-block shrink-0', className)} style={{ width: size, height: size }}>
      <span
        className={cx('grid h-full w-full place-items-center rounded-full font-semibold', AVATAR[h % AVATAR.length])}
        style={{ fontSize: Math.max(10, size * 0.36) }}
      >
        {initials(name)}
      </span>
      {status && (
        <span
          className={cx('absolute bottom-0 right-0 block rounded-full ring-2 ring-surface', TONE_BG[status])}
          style={{ width: Math.max(8, size * 0.28), height: Math.max(8, size * 0.28) }}
        />
      )}
    </span>
  );
}

// ---------------- Card / Page ----------------
export function Card({
  title,
  subtitle,
  icon,
  tone = 'accent',
  actions,
  footer,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  tone?: Tone;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cx('card flex flex-col overflow-hidden', className)}>
      {(title || actions) && (
        <header className="flex min-h-[48px] items-center justify-between gap-3 border-b border-line bg-gradient-to-r from-accent/[0.06] via-transparent to-transparent px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && <span className={cx('shrink-0 [&>svg]:h-4 [&>svg]:w-4', tone === 'accent' ? 'text-muted' : TONE_TEXT[tone])}>{icon}</span>}
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold">{title}</h2>
              {subtitle && <p className="mt-0.5 truncate text-xs text-muted">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('flex-1', bodyClassName ?? 'p-4')}>{children}</div>
      {footer && <footer className="border-t border-line bg-surface2/60 px-4 py-2.5">{footer}</footer>}
    </section>
  );
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('mb-2.5 flex items-center justify-between gap-3', className)}>
      <h3 className="text-sm font-semibold text-ink">{children}</h3>
      {action}
    </div>
  );
}

/** Khung nội dung của 1 trang (vùng cuộn là <main> của AppShell). */
export function Page({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return <div className={cx('page-enter mx-auto w-full px-5 py-5 lg:px-7 lg:py-6', wide ? 'max-w-[1920px]' : 'max-w-[1600px]', className)}>{children}</div>;
}

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
  meta,
  crumbs,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  crumbs?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('mb-5', className)}>
      {crumbs && <nav className="mb-2 flex flex-wrap items-center gap-1 text-xs text-muted">{crumbs}</nav>}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          {eyebrow && <div className="eyebrow mb-1.5">{eyebrow}</div>}
          <h1 className="text-xl font-semibold leading-7 tracking-tight">{title}</h1>
          {subtitle && <p className="mt-0.5 max-w-3xl text-sm text-muted">{subtitle}</p>}
          {meta && <div className="mt-2.5 flex flex-wrap items-center gap-2">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

// ---------------- Stat card ----------------
/** Ô chỉ số: nhãn nhỏ + biểu tượng mảnh, con số lớn, dòng gợi ý. */
export function StatCard({
  label,
  value,
  icon,
  tone = 'accent',
  hint,
  onClick,
  actionLabel,
  className,
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  tone?: Tone;
  hint?: ReactNode;
  onClick?: () => void;
  /** Mô tả hành động khi bấm (tooltip + trình đọc màn hình), vd. "Lọc máy ngoại tuyến". */
  actionLabel?: string;
  className?: string;
}) {
  const Tag: ElementType = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      type={onClick ? 'button' : undefined}
      title={onClick ? actionLabel : undefined}
      aria-label={onClick && actionLabel ? `${label}: ${typeof value === 'string' || typeof value === 'number' ? value : ''}. ${actionLabel}` : undefined}
      className={cx('card group flex min-w-0 flex-col gap-1.5 overflow-hidden px-4 py-3.5 text-left', onClick && 'card-hover cursor-pointer focus-visible:outline-accent', className)}
    >
      <div className="flex w-full items-center justify-between gap-3">
        <span className="truncate text-xs font-medium text-muted">{label}</span>
        <span className={cx('shrink-0 [&>svg]:h-4 [&>svg]:w-4', tone === 'muted' ? 'text-muted/70' : TONE_TEXT[tone])}>{icon}</span>
      </div>
      <div className="w-full min-w-0">
        <div
          className={cx(
            'truncate font-semibold leading-8',
            // Số → font terminal cỡ lớn; chữ (vd. "Đang phát", "Không có") → font thường, nhỏ hơn
            typeof value === 'string' && value !== '—' ? 'text-xl tracking-tight' : 'num text-2xl',
            // Số 0 = không có gì cần nhìn → mờ; chỉ số > 0 mới mang màu cảnh báo
            value === 0 ? 'text-muted' : tone === 'warn' || tone === 'crit' ? TONE_TEXT[tone] : 'text-ink',
          )}
        >
          {value}
        </div>
        <div className="mt-0.5 flex min-h-[16px] items-start gap-2 text-xs text-muted">
          {/* Xuống tối đa 2 dòng thay vì cắt "…" khi ô hẹp (màn hình 1280 px) */}
          <span className="line-clamp-2 min-w-0 flex-1 leading-snug" title={typeof hint === 'string' ? hint : undefined}>
            {hint}
          </span>
          {onClick && (
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-accent opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
          )}
        </div>
      </div>
    </Tag>
  );
}

// ---------------- Progress ----------------
const TONE_GRAD: Record<Tone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  crit: 'bg-crit',
  info: 'bg-info',
  accent: 'bg-accent',
  muted: 'bg-muted/60',
};
export const usageTone = (v: number | null | undefined, warnAt = 70, critAt = 85): Tone =>
  v == null ? 'muted' : v > critAt ? 'crit' : v > warnAt ? 'warn' : 'ok';

/** UX-09: vạch chéo trên thanh vượt ngưỡng – không chỉ dựa vào màu đỏ / vàng. */
const STRIPES = 'repeating-linear-gradient(135deg, rgb(255 255 255 / 0.28) 0 3px, transparent 3px 6px)';

export function ProgressBar({ value, tone, thin, striped, className }: { value: number | null | undefined; tone?: Tone; thin?: boolean; striped?: boolean; className?: string }) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  const t = tone ?? usageTone(value);
  return (
    <div className={cx('w-full overflow-hidden rounded-full bg-surface3', thin ? 'h-1' : 'h-1.5', className)}>
      <div
        className={cx('h-full rounded-full transition-[width] duration-500 ease-out', TONE_GRAD[t])}
        style={{ width: `${v}%`, backgroundImage: striped ? STRIPES : undefined }}
      />
    </div>
  );
}

/** Thanh chỉ số CPU/RAM/Đĩa trên thẻ máy. CPU > 85% → đỏ (docs/06 Mục 3). */
export function Meter({ label, value, warnAt = 85 }: { label: string; value: number | null | undefined; warnAt?: number }) {
  const t: Tone = value == null ? 'muted' : value > warnAt ? 'crit' : value > 70 ? 'warn' : 'accent';
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-8 shrink-0 text-2xs font-medium text-muted">{label}</span>
      <ProgressBar value={value} tone={t} striped={t === 'crit' || t === 'warn'} className="flex-1" />
      <span className={cx('num w-9 shrink-0 text-right text-xs', t === 'crit' ? 'font-semibold text-crit' : t === 'warn' ? 'text-warn' : 'text-ink/85')}>
        {value == null ? '–' : `${Math.round(value)}%`}
      </span>
    </div>
  );
}

// ---------------- Tabs / segmented ----------------
export interface TabItem<K extends string = string> {
  key: K;
  label: ReactNode;
  icon?: ReactNode;
  count?: number;
  tone?: Tone;
}

/** Tab gạch chân. */
export function Tabs<K extends string>({ items, value, onChange, className }: { items: TabItem<K>[]; value: K; onChange: (k: K) => void; className?: string }) {
  return (
    <div className={cx('flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line', className)} role="tablist">
      {items.map((t) => {
        const active = value === t.key;
        return (
          <button
            key={t.key}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.key)}
            className={cx(
              'relative -mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
              active ? 'border-accent text-accent' : 'border-transparent text-muted hover:border-line-strong hover:text-ink',
            )}
          >
            {t.icon && <span className={cx('[&>svg]:h-[15px] [&>svg]:w-[15px]', active && 'text-accent')}>{t.icon}</span>}
            {t.label}
            {t.count != null && (
              <span
                className={cx(
                  'num rounded-md px-1.5 py-0.5 text-2xs',
                  t.tone && t.count > 0 ? TONE_SOFT[t.tone] : active ? 'bg-accent/[0.12] text-accent' : 'bg-surface3 text-muted',
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const SEG_ACTIVE: Record<Tone, string> = {
  accent: 'bg-accent/[0.14] text-accent ring-1 ring-accent/40',
  muted: 'bg-surface text-ink shadow-card ring-1 ring-line-strong/60',
  ok: 'bg-ok/[0.14] text-ok',
  warn: 'bg-warn/[0.14] text-warn',
  crit: 'bg-crit/[0.14] text-crit',
  info: 'bg-info/[0.14] text-info',
};

/** Nhóm nút viên (bộ lọc, chuyển chế độ xem). */
export function Segmented<K extends string>({
  items,
  value,
  onChange,
  className,
  label,
  iconOnly,
}: {
  items: (TabItem<K> & { title?: string })[];
  value: K;
  onChange: (k: K) => void;
  className?: string;
  label?: string;
  /** Màn hình hẹp (< 1536 px) chỉ hiện biểu tượng, chữ vẫn có cho trình đọc màn hình và trong tooltip. */
  iconOnly?: boolean;
}) {
  return (
    <div className={cx('inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-line bg-surface2 p-0.5', className)} role="group" aria-label={label}>
      {items.map((it) => {
        const active = it.key === value;
        return (
          <button
            key={it.key}
            type="button"
            aria-pressed={active}
            title={it.title}
            onClick={() => onChange(it.key)}
            className={cx(
              'inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
              active ? SEG_ACTIVE[it.tone ?? 'accent'] : 'text-muted hover:text-ink',
              // Mục đếm = 0 (vd. "Đang thi 0") làm mờ để mắt bỏ qua; vẫn bấm được
              !active && it.count === 0 && 'opacity-55',
            )}
          >
            {it.icon && <span className="[&>svg]:h-3.5 [&>svg]:w-3.5">{it.icon}</span>}
            {iconOnly && it.icon ? <span className="sr-only 2xl:not-sr-only">{it.label}</span> : it.label}
            {it.count != null && <span className={cx('num text-2xs', active ? 'text-muted' : 'text-muted/70')}>{it.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

// ---------------- Callout ----------------
const CALLOUT: Record<Tone, string> = {
  ok: 'border-ok/30 bg-ok/[0.07]',
  warn: 'border-warn/30 bg-warn/[0.07]',
  crit: 'border-crit/30 bg-crit/[0.07]',
  info: 'border-info/30 bg-info/[0.07]',
  accent: 'border-accent/30 bg-accent/[0.07]',
  muted: 'border-line bg-surface2/60',
};
export function Callout({ tone = 'info', icon, title, children, action, className }: { tone?: Tone; icon?: ReactNode; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-start gap-3 rounded-lg border px-3.5 py-2.5 text-sm', CALLOUT[tone], className)} role={tone === 'crit' ? 'alert' : undefined}>
      {icon && <span className={cx('mt-0.5 shrink-0 [&>svg]:h-4 [&>svg]:w-4', TONE_TEXT[tone])}>{icon}</span>}
      <div className="min-w-0 flex-1">
        {title && <div className={cx('font-semibold', TONE_TEXT[tone])}>{title}</div>}
        {children && <div className={cx('text-ink/85', title && 'mt-0.5 text-xs')}>{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

// ---------------- Modal ----------------
// Ngăn xếp modal đang mở (theo thứ tự mở) + 1 listener Escape dùng chung: chỉ modal trên cùng xử lý.
// Modal không cho đóng (dismissable=false) ở trên cùng thì Escape không đóng gì cả.
interface ModalEntry {
  onEscape: (() => void) | null;
}
const modalStack: ModalEntry[] = [];
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !modalStack.length) return;
    modalStack[modalStack.length - 1].onEscape?.();
  });
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function focusables(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hidden && el.offsetParent !== null);
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  tone = 'accent',
  children,
  footer,
  width = 'max-w-lg',
  dismissable = true,
  bodyClassName,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  tone?: Tone;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
  dismissable?: boolean;
  bodyClassName?: string;
}) {
  // Escape chỉ đóng modal trên cùng (vd. ConfirmDialog mở trên ProcessModal → chỉ đóng ConfirmDialog).
  const entry = useRef<ModalEntry>({ onEscape: null });
  entry.current.onEscape = dismissable ? onClose : null;
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const e = entry.current;
    modalStack.push(e);
    // Focus: ô có autoFocus / phần tử đầu tiên trong thân hộp thoại; đóng → trả focus về nút đã mở hộp thoại.
    const opener = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const el = panel.current;
      if (!el || el.contains(document.activeElement)) return;
      const body = el.querySelector('[data-modal-body]') ?? el;
      const target = el.querySelector<HTMLElement>('[data-autofocus]') ?? focusables(body)[0] ?? el;
      target.focus();
    }, 0);
    return () => {
      clearTimeout(t);
      const i = modalStack.lastIndexOf(e);
      if (i >= 0) modalStack.splice(i, 1);
      if (opener && opener !== document.body && document.contains(opener)) opener.focus();
    };
  }, [open]);
  if (!open) return null;
  // Giữ Tab / Shift+Tab trong hộp thoại (focus trap).
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !panel.current) return;
    const f = focusables(panel.current);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  // Portal ra <body>: modal mở từ trong header (backdrop-filter tạo khối chứa mới) vẫn phủ toàn màn hình.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto px-4 pb-8 pt-[8vh]" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={trap}>
      <div className="fixed inset-0 animate-fadeIn bg-[#01060b]/70 backdrop-blur-[3px]" onMouseDown={() => dismissable && onClose()} />
      <div ref={panel} tabIndex={-1} className={cx('card relative z-10 flex w-full animate-scaleIn flex-col shadow-pop outline-none', width)}>
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
          <div className="flex min-w-0 items-start gap-3">
            {icon && (
              <IconTile tone={tone} size="sm" className="mt-0.5">
                {icon}
              </IconTile>
            )}
            <div className="min-w-0">
              <h2 id={titleId} className="text-[15px] font-semibold leading-7">
                {title}
              </h2>
              {subtitle && <div className="mt-0.5 text-sm text-muted">{subtitle}</div>}
            </div>
          </div>
          {dismissable && (
            <button
              type="button"
              onClick={onClose}
              className="-mr-1.5 -mt-0.5 rounded-lg p-1.5 text-muted transition hover:bg-surface3 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              aria-label="Đóng"
            >
              <X className="h-[18px] w-[18px]" />
            </button>
          )}
        </header>
        <div className={cx('px-5 py-4', bodyClassName)} data-modal-body>
          {children}
        </div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-line bg-surface2/60 px-5 py-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmText = 'Xác nhận',
  danger,
  loading,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmText?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) setTimeout(() => ref.current?.focus(), 0);
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onCancel}
      dismissable={!loading}
      title={title}
      icon={danger ? <AlertCircle /> : <Info />}
      tone={danger ? 'crit' : 'accent'}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onCancel} disabled={loading}>
            Hủy
          </Button>
          <Button ref={ref} variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
            {confirmText}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-muted [&_b]:text-ink">{children}</div>
    </Modal>
  );
}

// ---------------- Misc ----------------
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('animate-spin text-muted', className ?? 'h-4 w-4')} />;
}

export function Loading({ text = 'Đang tải...' }: { text?: string }) {
  return (
    <div className="flex h-40 items-center justify-center gap-2 text-sm text-muted">
      <Spinner /> {text}
    </div>
  );
}

export function Empty({ icon, title, children, action, compact }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cx('flex flex-col items-center justify-center gap-3 px-6 text-center', compact ? 'py-8' : 'py-14')}>
      {icon && (
        <span className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface2 text-muted [&>svg]:h-5 [&>svg]:w-5">
          {icon}
        </span>
      )}
      <div>
        <div className="text-sm font-semibold text-ink">{title}</div>
        {children && <div className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">{children}</div>}
      </div>
      {action}
    </div>
  );
}

/** Trạng thái lỗi tải dữ liệu (thay cho bảng / biểu đồ) kèm nút Thử lại. */
export function ErrorState({ title, message, onRetry, className }: { title: string; message: string; onRetry?: () => void; className?: string }) {
  return (
    <div className={cx('flex flex-col items-center justify-center gap-3 px-6 py-10 text-center', className)} role="alert">
      <span className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface2 text-crit">
        <AlertTriangle className="h-5 w-5" />
      </span>
      <div>
        <div className="text-sm font-semibold text-ink">{title}</div>
        <div className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted">{message}</div>
      </div>
      {onRetry && (
        <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={onRetry}>
          Thử lại
        </Button>
      )}
    </div>
  );
}

/** Công tắc bật/tắt (role="switch"); có `children` → bọc trong nhãn bấm được. */
export function Toggle({
  checked,
  onChange,
  label,
  disabled,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  /** Nhãn cho trình đọc màn hình khi không có `children`. */
  label?: string;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const sw = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={children ? undefined : label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-5 w-9 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        checked ? 'bg-accent' : 'bg-line-strong',
      )}
    >
      <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  );
  if (!children) return sw;
  return (
    <label className={cx('inline-flex cursor-pointer select-none items-center gap-2 text-xs font-medium text-muted hover:text-ink', disabled && 'pointer-events-none opacity-60')}>
      {sw}
      {children}
    </label>
  );
}

// ---------------- Toast ----------------
export type ToastKind = 'info' | 'success' | 'error' | 'warning';
interface ToastAction {
  label: string;
  onClick: () => void;
}
interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
  ms: number;
  action?: ToastAction;
}
const useToasts = create<{ items: Toast[] }>(() => ({ items: [] }));
let toastId = 1;
export const dismissToast = (id: number) => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) }));
/** Thông báo nổi góc dưới phải. `opts.action`: 1 nút hành động (vd. "Hủy lệnh"); bấm xong thông báo tự đóng. */
export function toast(kind: ToastKind, title: string, body?: string, opts?: { action?: ToastAction; ms?: number }): number {
  const id = toastId++;
  const ms = opts?.ms ?? (kind === 'error' ? 7000 : kind === 'warning' ? 9000 : opts?.action ? 8000 : 4000);
  useToasts.setState((s) => ({ items: [...s.items, { id, kind, title, body, ms, action: opts?.action }].slice(-4) }));
  setTimeout(() => dismissToast(id), ms);
  return id;
}

const TOAST_TONE: Record<ToastKind, Tone> = { success: 'ok', error: 'crit', info: 'accent', warning: 'warn' };
const TOAST_ICON: Record<ToastKind, ReactNode> = {
  success: <CheckCircle2 className="h-[18px] w-[18px]" />,
  error: <XCircle className="h-[18px] w-[18px]" />,
  info: <Info className="h-[18px] w-[18px]" />,
  warning: <AlertTriangle className="h-[18px] w-[18px]" />,
};

export function ToastHost() {
  const items = useToasts((s) => s.items);
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[380px] max-w-[calc(100vw-2.5rem)] flex-col gap-2.5">
      {items.map((t) => {
        const tone = TOAST_TONE[t.kind];
        return (
          <div key={t.id} className="card pointer-events-auto relative flex animate-slideRight items-start gap-3 overflow-hidden px-3.5 py-3 shadow-pop" role="status">
            <IconTile tone={tone} size="sm">
              {TOAST_ICON[t.kind]}
            </IconTile>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="text-sm font-semibold">{t.title}</div>
              {t.body && <div className="mt-0.5 break-words text-xs leading-relaxed text-muted">{t.body}</div>}
              {t.action && (
                <button
                  className="mt-2 rounded-md border border-line-strong bg-surface2 px-2.5 py-1 text-xs font-medium text-ink transition hover:bg-surface3"
                  onClick={() => {
                    dismissToast(t.id);
                    t.action!.onClick();
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button
              className="-mr-1 rounded-lg p-1 text-muted transition hover:bg-surface3 hover:text-ink"
              onClick={() => dismissToast(t.id)}
              aria-label="Đóng"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <span
              className={cx('absolute inset-x-0 bottom-0 h-0.5 origin-left animate-toastBar opacity-70', TONE_BG[tone])}
              style={{ animationDuration: `${t.ms}ms` }}
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * Cắt chữ ở GIỮA khi thiếu chỗ: "DESKTOP-93QR…RENQ" thay vì "DESKTOP-93QRE…" (hai máy cùng tiền tố vẫn phân biệt được).
 * Giữ nguyên `tail` ký tự cuối, phần đầu tự co lại bằng CSS. Đủ chỗ → hiện đầy đủ, không có dấu …
 */
export function MiddleTruncate({ text, tail = 6, className }: { text: string; tail?: number; className?: string }) {
  if (text.length <= tail + 4) return <span className={cx('block truncate', className)}>{text}</span>;
  return (
    <span className={cx('flex min-w-0', className)} aria-label={text}>
      <span className="min-w-0 truncate" aria-hidden>
        {text.slice(0, -tail)}
      </span>
      <span className="shrink-0" aria-hidden>
        {text.slice(-tail)}
      </span>
    </span>
  );
}
