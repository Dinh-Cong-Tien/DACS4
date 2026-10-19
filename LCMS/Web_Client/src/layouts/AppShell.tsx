import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { SIDEBAR_KEY } from '../constants'
import { Header } from './Header'
import { Sidebar, type NavItem } from './Sidebar'

/** Khung ứng dụng chung: sidebar (thu gọn được) + header + vùng nội dung. */
export function AppShell({ items, subtitle, base, maxWidth = 1500, banner }: {
  items: NavItem[]
  subtitle: string
  base: string
  maxWidth?: number
  banner?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === 'collapsed'
    } catch {
      return false
    }
  })
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])

  const toggleCollapse = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, c ? 'expanded' : 'collapsed')
      } catch {
        /* ignore */
      }
      return !c
    })
  }, [])

  return (
    <div className="flex min-h-full">
      <Sidebar items={items} subtitle={subtitle} open={open} onClose={() => setOpen(false)} collapsed={collapsed} onToggleCollapse={toggleCollapse} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onMenu={() => setOpen(true)} base={base} items={items} subtitle={subtitle} />
        {banner}
        <main className="mx-auto w-full flex-1 px-4 py-5 lg:px-8 lg:py-7" style={{ maxWidth }}>
          <div key={loc.pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
        <footer className="px-4 pb-5 pt-2 text-center text-2xs text-muted/70 lg:px-8">LCMS v1.0 · Hệ thống quản lý, giám sát và điều khiển máy tính từ xa qua mạng LAN · Mô hình Client–Server · Giao thức TCP</footer>
      </div>
    </div>
  )
}
