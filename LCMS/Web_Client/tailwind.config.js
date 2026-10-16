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
        line: token('line'),
        ink: token('ink'),
        muted: token('muted'),
        accent: token('accent'),
        'accent-ink': token('accent-ink'),
        ok: token('ok'),
        warn: token('warn'),
        crit: token('crit'),
        info: token('info'),
      },
      fontFamily: {
        sans: ['"Inter"', '"Segoe UI"', 'system-ui', '-apple-system', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Cascadia Mono"', 'Consolas', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 0 rgb(var(--line) / 0.6), 0 8px 24px -16px rgb(0 0 0 / 0.35)',
      },
      keyframes: {
        pulseRing: { '0%': { boxShadow: '0 0 0 0 rgb(var(--ok) / 0.55)' }, '100%': { boxShadow: '0 0 0 8px rgb(var(--ok) / 0)' } },
        fadeUp: { '0%': { opacity: 0, transform: 'translateY(6px)' }, '100%': { opacity: 1, transform: 'translateY(0)' } },
      },
      animation: { pulseRing: 'pulseRing 1.8s ease-out infinite', fadeUp: 'fadeUp .25s ease-out both' },
    },
  },
  plugins: [],
}
