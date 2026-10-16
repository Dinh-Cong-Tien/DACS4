import type { ReactNode, SVGProps } from 'react'

const P = (d: string) => <path d={d} />

const ICONS: Record<string, ReactNode> = {
  dashboard: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="5" rx="1.5" /><rect x="13" y="10" width="8" height="11" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /></>,
  monitor: <><rect x="3" y="4" width="18" height="12" rx="2" />{P('M8 20h8M12 16v4')}</>,
  rooms: <>{P('M3 21V8l9-5 9 5v13')}{P('M9 21v-6h6v6')}</>,
  users: <><circle cx="9" cy="8" r="3.5" />{P('M2.5 20v-1a5.5 5.5 0 0 1 5.5-5.5h2a5.5 5.5 0 0 1 5.5 5.5v1')}{P('M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14a5 5 0 0 1 3 4.5V20')}</>,
  user: <><circle cx="12" cy="8" r="4" />{P('M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1')}</>,
  agent: <><rect x="6" y="6" width="12" height="12" rx="2" />{P('M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4')}</>,
  alert: <>{P('M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z')}{P('M12 9v4M12 17h.01')}</>,
  bell: <>{P('M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9')}{P('M10.3 21a1.9 1.9 0 0 0 3.4 0')}</>,
  broadcast: <><circle cx="12" cy="12" r="2" />{P('M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5')}</>,
  sessions: <>{P('M22 12h-4l-3 9L9 3l-3 9H2')}</>,
  audit: <><rect x="5" y="3" width="14" height="18" rx="2" />{P('M9 8h6M9 12h6M9 16h4')}</>,
  settings: <><circle cx="12" cy="12" r="3" />{P('M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z')}</>,
  lock: <><rect x="4" y="11" width="16" height="10" rx="2" />{P('M8 11V7a4 4 0 0 1 8 0v4')}</>,
  unlock: <><rect x="4" y="11" width="16" height="10" rx="2" />{P('M8 11V7a4 4 0 0 1 7.5-2')}</>,
  logout: <>{P('M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9')}</>,
  eye: <>{P('M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z')}<circle cx="12" cy="12" r="3" /></>,
  eyeOff: <>{P('M17.9 17.9A10 10 0 0 1 12 19c-6.4 0-10-7-10-7a18 18 0 0 1 5-5.7M9.9 5.2A9 9 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-2.2 3.2M1 1l22 22')}</>,
  play: <>{P('M6 4l14 8-14 8z')}</>,
  stop: <rect x="5" y="5" width="14" height="14" rx="2" />,
  search: <><circle cx="11" cy="11" r="7" />{P('m21 21-4.3-4.3')}</>,
  plus: <>{P('M12 5v14M5 12h14')}</>,
  edit: <>{P('M12 20h9')}{P('M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z')}</>,
  trash: <>{P('M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6')}</>,
  refresh: <>{P('M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12A9 9 0 0 1 18.5 5.8L21 8M21 3v5h-5M3 21v-5h5')}</>,
  check: <>{P('M20 6 9 17l-5-5')}</>,
  x: <>{P('M18 6 6 18M6 6l12 12')}</>,
  chevronRight: <>{P('m9 18 6-6-6-6')}</>,
  chevronDown: <>{P('m6 9 6 6 6-6')}</>,
  sun: <><circle cx="12" cy="12" r="4" />{P('M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4')}</>,
  moon: <>{P('M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z')}</>,
  cpu: <><rect x="5" y="5" width="14" height="14" rx="2" /><rect x="9" y="9" width="6" height="6" /></>,
  ram: <><rect x="2" y="7" width="20" height="9" rx="1.5" />{P('M6 16v3M10 16v3M14 16v3M18 16v3M6 11h2M11 11h2M16 11h2')}</>,
  disk: <><ellipse cx="12" cy="6" rx="8" ry="3" />{P('M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6')}</>,
  network: <>{P('M12 20v-6M8 20h8M5 10a10 10 0 0 1 14 0M8 13a6 6 0 0 1 8 0')}<circle cx="12" cy="16" r="0.8" /></>,
  fullscreen: <>{P('M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3')}</>,
  mouse: <><rect x="6" y="3" width="12" height="18" rx="6" />{P('M12 7v4')}</>,
  keyboard: <><rect x="2" y="6" width="20" height="12" rx="2" />{P('M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10')}</>,
  key: <><circle cx="8" cy="15" r="4" />{P('m10.8 12.2 9.2-9.2M16 7l3 3')}</>,
  shield: <>{P('M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6z')}</>,
  info: <><circle cx="12" cy="12" r="9" />{P('M12 11v5M12 8h.01')}</>,
  clock: <><circle cx="12" cy="12" r="9" />{P('M12 7v5l3 2')}</>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  list: <>{P('M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01')}</>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" />{P('M5 15V6a2 2 0 0 1 2-2h9')}</>,
  menu: <>{P('M3 6h18M3 12h18M3 18h18')}</>,
  activity: <>{P('M22 12h-4l-3 9L9 3l-3 9H2')}</>,
  power: <>{P('M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0')}</>,
  camera: <>{P('M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z')}<circle cx="12" cy="13" r="4" /></>,
}

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 18, ...rest }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {ICONS[name] ?? ICONS.info}
    </svg>
  )
}
