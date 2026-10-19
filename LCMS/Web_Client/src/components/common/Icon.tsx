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
  alertCircle: <><circle cx="12" cy="12" r="9" />{P('M12 8v5M12 16.5h.01')}</>,
  bell: <>{P('M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9')}{P('M10.3 21a1.9 1.9 0 0 0 3.4 0')}</>,
  broadcast: <><circle cx="12" cy="12" r="2" />{P('M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5')}</>,
  sessions: <>{P('M22 12h-4l-3 9L9 3l-3 9H2')}</>,
  audit: <><rect x="5" y="3" width="14" height="18" rx="2" />{P('M9 8h6M9 12h6M9 16h4')}</>,
  settings: <><circle cx="12" cy="12" r="3" />{P('M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z')}</>,
  sliders: <>{P('M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6')}</>,
  lock: <><rect x="4" y="11" width="16" height="10" rx="2" />{P('M8 11V7a4 4 0 0 1 8 0v4')}</>,
  unlock: <><rect x="4" y="11" width="16" height="10" rx="2" />{P('M8 11V7a4 4 0 0 1 7.5-2')}</>,
  logout: <>{P('M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9')}</>,
  login: <>{P('M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3')}</>,
  eye: <>{P('M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z')}<circle cx="12" cy="12" r="3" /></>,
  eyeOff: <>{P('M17.9 17.9A10 10 0 0 1 12 19c-6.4 0-10-7-10-7a18 18 0 0 1 5-5.7M9.9 5.2A9 9 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-2.2 3.2M1 1l22 22')}</>,
  play: <>{P('M6 4l14 8-14 8z')}</>,
  stop: <rect x="5" y="5" width="14" height="14" rx="2" />,
  search: <><circle cx="11" cy="11" r="7" />{P('m21 21-4.3-4.3')}</>,
  plus: <>{P('M12 5v14M5 12h14')}</>,
  minus: <>{P('M5 12h14')}</>,
  edit: <>{P('M12 20h9')}{P('M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z')}</>,
  trash: <>{P('M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6')}</>,
  refresh: <>{P('M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12A9 9 0 0 1 18.5 5.8L21 8M21 3v5h-5M3 21v-5h5')}</>,
  check: <>{P('M20 6 9 17l-5-5')}</>,
  checkCircle: <><circle cx="12" cy="12" r="9" />{P('m8.5 12 2.5 2.5 5-5')}</>,
  x: <>{P('M18 6 6 18M6 6l12 12')}</>,
  xCircle: <><circle cx="12" cy="12" r="9" />{P('m15 9-6 6M9 9l6 6')}</>,
  chevronRight: <>{P('m9 18 6-6-6-6')}</>,
  chevronLeft: <>{P('m15 18-6-6 6-6')}</>,
  chevronDown: <>{P('m6 9 6 6 6-6')}</>,
  chevronUp: <>{P('m18 15-6-6-6 6')}</>,
  arrowRight: <>{P('M5 12h14M13 6l6 6-6 6')}</>,
  arrowLeft: <>{P('M19 12H5M11 18l-6-6 6-6')}</>,
  arrowUp: <>{P('M12 19V5M5 12l7-7 7 7')}</>,
  arrowDown: <>{P('M12 5v14M19 12l-7 7-7-7')}</>,
  externalLink: <>{P('M14 3h7v7M21 3l-9 9M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5')}</>,
  sun: <><circle cx="12" cy="12" r="4" />{P('M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4')}</>,
  moon: <>{P('M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z')}</>,
  cpu: <><rect x="5" y="5" width="14" height="14" rx="2" /><rect x="9" y="9" width="6" height="6" />{P('M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3')}</>,
  ram: <><rect x="2" y="7" width="20" height="9" rx="1.5" />{P('M6 16v3M10 16v3M14 16v3M18 16v3M6 11h2M11 11h2M16 11h2')}</>,
  disk: <><ellipse cx="12" cy="6" rx="8" ry="3" />{P('M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6')}</>,
  network: <>{P('M12 20v-6M8 20h8M5 10a10 10 0 0 1 14 0M8 13a6 6 0 0 1 8 0')}<circle cx="12" cy="16" r="0.8" /></>,
  wifi: <>{P('M2 8.8a16 16 0 0 1 20 0M5.5 12.5a11 11 0 0 1 13 0M9 16a5.5 5.5 0 0 1 6 0')}<circle cx="12" cy="19.5" r="1" /></>,
  wifiOff: <>{P('M2 8.8a16 16 0 0 1 6.3-3.3M12 4.5a16 16 0 0 1 10 4.3M5.5 12.5a11 11 0 0 1 5-2.4M16.3 11.2a11 11 0 0 1 2.2 1.3M9 16a5.5 5.5 0 0 1 6 0M1 1l22 22')}<circle cx="12" cy="19.5" r="1" /></>,
  server: <><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" />{P('M7 7.5h.01M7 16.5h.01')}</>,
  fullscreen: <>{P('M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3')}</>,
  mouse: <><rect x="6" y="3" width="12" height="18" rx="6" />{P('M12 7v4')}</>,
  keyboard: <><rect x="2" y="6" width="20" height="12" rx="2" />{P('M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10')}</>,
  key: <><circle cx="8" cy="15" r="4" />{P('m10.8 12.2 9.2-9.2M16 7l3 3')}</>,
  shield: <>{P('M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6z')}</>,
  shieldCheck: <>{P('M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6z')}{P('m9 12 2 2 4-4')}</>,
  info: <><circle cx="12" cy="12" r="9" />{P('M12 11v5M12 8h.01')}</>,
  helpCircle: <><circle cx="12" cy="12" r="9" />{P('M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01')}</>,
  clock: <><circle cx="12" cy="12" r="9" />{P('M12 7v5l3 2')}</>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" />{P('M3 10h18M8 3v4M16 3v4')}</>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  list: <>{P('M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01')}</>,
  layers: <>{P('m12 3 9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5')}</>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" />{P('M5 15V6a2 2 0 0 1 2-2h9')}</>,
  menu: <>{P('M3 6h18M3 12h18M3 18h18')}</>,
  panelLeft: <><rect x="3" y="4" width="18" height="16" rx="2" />{P('M9 4v16')}</>,
  more: <><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></>,
  activity: <>{P('M22 12h-4l-3 9L9 3l-3 9H2')}</>,
  power: <>{P('M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0')}</>,
  camera: <>{P('M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z')}<circle cx="12" cy="13" r="4" /></>,
  video: <><rect x="3" y="6" width="13" height="12" rx="2" />{P('m16 10 5-3v10l-5-3')}</>,
  message: <>{P('M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z')}</>,
  send: <>{P('M22 2 11 13M22 2l-7 20-4-9-9-4z')}</>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" />{P('m3 7 9 6 9-6')}</>,
  hand: <>{P('M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8')}{P('M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.8-2.4L3 15.3a2 2 0 0 1 3-2.5L8 15')}</>,
  book: <>{P('M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5V5a2 2 0 0 1 2-2h14v14H6.5A2.5 2.5 0 0 0 4 19.5z')}</>,
  bookOpen: <>{P('M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z')}</>,
  graduation: <>{P('m2 10 10-5 10 5-10 5z')}{P('M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5M22 10v6')}</>,
  clipboard: <><rect x="6" y="4" width="12" height="17" rx="2" />{P('M9 4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2M9 11h6M9 15h4')}</>,
  flag: <>{P('M5 21V4M5 4h11l-1.5 4 1.5 4H5')}</>,
  zap: <>{P('M13 2 3 14h8l-1 8 11-13h-8z')}</>,
  terminal: <>{P('m5 7 5 5-5 5M12 17h7')}</>,
  filter: <>{P('M3 5h18l-7 8v6l-4 2v-8z')}</>,
  download: <>{P('M12 3v12M7 10l5 5 5-5M4 21h16')}</>,
  upload: <>{P('M12 15V3M7 8l5-5 5 5M4 21h16')}</>,
  home: <>{P('M3 11 12 3l9 8v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z')}</>,
  globe: <><circle cx="12" cy="12" r="9" />{P('M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18')}</>,
  star: <>{P('m12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.3L12 17.4 6.5 20.4l1-6.3L3 9.7l6.2-.9z')}</>,
  sparkles: <>{P('M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8')}</>,
  rotate: <>{P('M3 12a9 9 0 1 0 3-6.7M3 3v5h5')}</>,
}

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 18, strokeWidth = 1.8, ...rest }: { name: IconName; size?: number; strokeWidth?: number } & Omit<SVGProps<SVGSVGElement>, 'name' | 'strokeWidth'>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {ICONS[name] ?? ICONS.info}
    </svg>
  )
}
