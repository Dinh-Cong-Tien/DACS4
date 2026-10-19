import { useCallback, useState } from 'react'
import { THEME_KEY } from '../constants'
import type { Preferences } from '../types'

type Theme = Preferences['theme']

export function applyTheme(theme: Theme) {
  let resolved: 'light' | 'dark' = theme === 'light' ? 'light' : 'dark'
  if (theme === 'system') resolved = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  document.documentElement.setAttribute('data-theme', resolved)
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    /* ignore */
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(() => (localStorage.getItem(THEME_KEY) as Theme) || 'system')
  const setTheme = useCallback((t: Theme) => {
    applyTheme(t)
    setThemeState(t)
  }, [])
  const resolved = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
  const toggle = useCallback(() => setTheme(resolved === 'light' ? 'dark' : 'light'), [resolved, setTheme])
  return { theme, resolved, setTheme, toggle }
}
