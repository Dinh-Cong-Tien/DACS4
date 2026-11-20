// Giao diện tối / sáng / theo hệ thống (docs/06 Mục 6). Lưu trong settings; public/theme-init.js
// áp cùng quy tắc trước lần vẽ đầu tiên để không nháy màu.
import { create } from 'zustand';
import { loadSettings, saveSettings, type ThemePref } from './settings';

export type ResolvedTheme = 'dark' | 'light';

const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref === 'system') return media && !media.matches ? 'light' : 'dark';
  return pref === 'light' ? 'light' : 'dark';
}

function apply(resolved: ResolvedTheme) {
  if (typeof document !== 'undefined') document.documentElement.setAttribute('data-theme', resolved);
}

interface ThemeState {
  pref: ThemePref;
  resolved: ResolvedTheme;
  setPref: (p: ThemePref) => void;
}

const initial = loadSettings().theme;

export const useTheme = create<ThemeState>((set) => ({
  pref: initial,
  resolved: resolveTheme(initial),
  setPref: (pref) => {
    saveSettings({ theme: pref });
    const resolved = resolveTheme(pref);
    apply(resolved);
    set({ pref, resolved });
  },
}));

apply(useTheme.getState().resolved);

// Đang chọn "Theo hệ thống" mà Windows đổi chế độ màu → đổi theo ngay.
media?.addEventListener?.('change', () => {
  const { pref } = useTheme.getState();
  if (pref !== 'system') return;
  const resolved = resolveTheme(pref);
  apply(resolved);
  useTheme.setState({ resolved });
});

export const THEME_LABEL: Record<ThemePref, string> = { dark: 'Tối', light: 'Sáng', system: 'Theo hệ thống' };
