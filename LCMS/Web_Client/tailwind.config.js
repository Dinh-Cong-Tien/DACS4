/** Màu lấy từ CSS variables (src/index.css) để hỗ trợ giao diện sáng/tối. */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: token('bg'),
        surface: token('surface'),
        surface2: token('surface-2'),
        surface3: token('surface-3'),
        line: token('line'),
        'line-strong': token('line-strong'),
        ink: token('ink'),
        muted: token('muted'),
        accent: token('accent'),
        'accent-ink': token('accent-ink'),
        'accent-strong': token('accent-strong'),
        ok: token('ok'),
        warn: token('warn'),
        crit: token('crit'),
        info: token('info'),
      },
      fontFamily: {
        sans: ['"Inter"', '"Segoe UI"', 'system-ui', '-apple-system', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Cascadia Mono"', 'Consolas', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      borderRadius: {
        xl: '0.875rem',
        '2xl': '1.125rem',
      },
      boxShadow: {
        card: '0 1px 2px rgb(var(--shadow) / 0.06), 0 1px 0 rgb(var(--line) / 0.4)',
        raised: '0 1px 2px rgb(var(--shadow) / 0.08), 0 8px 24px -12px rgb(var(--shadow) / 0.35)',
        pop: '0 2px 6px rgb(var(--shadow) / 0.12), 0 24px 48px -16px rgb(var(--shadow) / 0.45)',
        glow: '0 0 0 1px rgb(var(--accent) / 0.35), 0 8px 24px -8px rgb(var(--accent) / 0.45)',
        btn: '0 1px 0 rgb(255 255 255 / 0.08) inset, 0 1px 2px rgb(var(--shadow) / 0.2)',
      },
      keyframes: {
        pulseRing: { '0%': { boxShadow: '0 0 0 0 rgb(var(--ok) / 0.55)' }, '100%': { boxShadow: '0 0 0 8px rgb(var(--ok) / 0)' } },
        fadeUp: { '0%': { opacity: 0, transform: 'translateY(6px)' }, '100%': { opacity: 1, transform: 'translateY(0)' } },
        fadeIn: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        scaleIn: { '0%': { opacity: 0, transform: 'translateY(8px) scale(.98)' }, '100%': { opacity: 1, transform: 'translateY(0) scale(1)' } },
        slideRight: { '0%': { opacity: 0, transform: 'translateX(16px)' }, '100%': { opacity: 1, transform: 'translateX(0)' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        toastBar: { '0%': { transform: 'scaleX(1)' }, '100%': { transform: 'scaleX(0)' } },
      },
      animation: {
        pulseRing: 'pulseRing 1.8s ease-out infinite',
        fadeUp: 'fadeUp .28s cubic-bezier(.2,.7,.2,1) both',
        fadeIn: 'fadeIn .2s ease-out both',
        scaleIn: 'scaleIn .22s cubic-bezier(.2,.7,.2,1) both',
        slideRight: 'slideRight .25s cubic-bezier(.2,.7,.2,1) both',
        shimmer: 'shimmer 1.6s linear infinite',
        toastBar: 'toastBar linear forwards',
      },
    },
  },
  plugins: [],
}
