/** Màu lấy từ CSS variables (src/index.css) để hỗ trợ giao diện tối / sáng (data-theme trên <html>). */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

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
        // Inter Variable đóng gói kèm app (@fontsource-variable/inter, có bộ ký tự tiếng Việt) – không tải CDN (CSP).
        sans: ['"Inter Variable"', '"Inter"', '"Segoe UI Variable Text"', '"Segoe UI"', 'system-ui', '-apple-system', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', '"JetBrains Mono"', '"Cascadia Mono"', '"Cascadia Code"', 'Consolas', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        // Chữ phụ nhỏ nhất 12px (trước 11px ở ~235 chỗ – khó đọc trên màn chiếu / máy phòng lab)
        '2xs': ['0.75rem', { lineHeight: '1rem' }],
        // Thân chữ 13px kiểu công cụ quản trị (mật độ cao, dễ quét)
        sm: ['0.8125rem', { lineHeight: '1.25rem' }],
      },
      // Bo góc nhỏ, đồng đều (6 / 8 / 10px) – trông như phần mềm quản trị thay vì landing page
      borderRadius: {
        lg: '0.375rem',
        xl: '0.5rem',
        '2xl': '0.625rem',
      },
      boxShadow: {
        card: '0 1px 2px rgb(var(--shadow) / 0.04)',
        raised: '0 1px 2px rgb(var(--shadow) / 0.06), 0 4px 12px -6px rgb(var(--shadow) / 0.2)',
        pop: '0 0 0 1px rgb(var(--line-strong) / 0.4), 0 12px 32px -8px rgb(var(--shadow) / 0.35)',
        glow: '0 0 0 1px rgb(var(--accent) / 0.7)',
        btn: 'none',
      },
      keyframes: {
        pulseRing: { '0%': { boxShadow: '0 0 0 0 rgb(var(--ok) / 0.55)' }, '100%': { boxShadow: '0 0 0 8px rgb(var(--ok) / 0)' } },
        fadeUp: { '0%': { opacity: 0, transform: 'translateY(6px)' }, '100%': { opacity: 1, transform: 'translateY(0)' } },
        fadeIn: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        scaleIn: { '0%': { opacity: 0, transform: 'translateY(8px) scale(.98)' }, '100%': { opacity: 1, transform: 'translateY(0) scale(1)' } },
        slideRight: { '0%': { opacity: 0, transform: 'translateX(16px)' }, '100%': { opacity: 1, transform: 'translateX(0)' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        toastBar: { '0%': { transform: 'scaleX(1)' }, '100%': { transform: 'scaleX(0)' } },
        // Thẻ máy vi phạm: viền đỏ nhấp nháy (docs/06 Mục 3).
        alarm: {
          '0%,100%': { boxShadow: '0 0 0 1px rgb(var(--crit) / 0.9), 0 0 0 0 rgb(var(--crit) / 0)' },
          '50%': { boxShadow: '0 0 0 1px rgb(var(--crit) / 1), 0 0 0 5px rgb(var(--crit) / 0.35)' },
        },
      },
      animation: {
        pulseRing: 'pulseRing 1.8s ease-out infinite',
        fadeUp: 'fadeUp .28s cubic-bezier(.2,.7,.2,1) both',
        fadeIn: 'fadeIn .2s ease-out both',
        scaleIn: 'scaleIn .22s cubic-bezier(.2,.7,.2,1) both',
        slideRight: 'slideRight .25s cubic-bezier(.2,.7,.2,1) both',
        shimmer: 'shimmer 1.6s linear infinite',
        toastBar: 'toastBar linear forwards',
        // Nhấp nháy có giới hạn: báo động 4 nhịp rồi đứng yên (viền + vạch đỏ vẫn giữ) – không làm phân tán mãi mãi.
        alarm: 'alarm 1s ease-in-out 4',
        // Gây chú ý ngắn (3 nhịp) thay cho animate-pulse vô hạn.
        attention: 'pulse 1.6s cubic-bezier(.4,0,.6,1) 3',
      },
    },
  },
  plugins: [],
};
