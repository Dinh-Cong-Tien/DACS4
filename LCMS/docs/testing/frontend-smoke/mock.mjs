import http from 'node:http'
import fs from 'node:fs'
const now = () => new Date().toISOString()
const ago = (s) => new Date(Date.now() - s * 1000).toISOString()
const metric = (i, on) => on ? { deviceId: i, cpuUsage: 20 + i * 12, memoryUsage: 40 + i * 9, memoryTotal: 8e9, memoryUsed: 4e9, diskUsage: 55, diskTotal: 5e11, diskUsed: 2.7e11, networkUpload: 1200 * i, networkDownload: 54000 * i, uptimeSeconds: 7200, timestamp: now() } : null
const dev = (i) => { const on = i !== 4; return { id: i, deviceCode: 'PC-0' + i, hostname: 'lab-pc-' + i, ipAddress: '192.168.1.' + (10 + i), macAddress: 'AA:BB:CC:00:00:0' + i, os: 'Windows 11', architecture: 'amd64', agentVersion: '1.0.0', roomId: i <= 3 ? 1 : 2, roomName: i <= 3 ? 'Room A' : 'Room B', status: on ? 'ONLINE' : 'OFFLINE', locked: i === 2, enabled: true, uptimeSeconds: 7200, lastSeen: ago(3), agentId: 'agent-PC-0' + i, agentStatus: on ? 'ONLINE' : 'OFFLINE', lastHeartbeat: ago(2), connectedAt: ago(900), disconnectedAt: null, lastError: null, metric: metric(i, on), connected: on, canViewScreen: i !== 5 } }
const devices = [1, 2, 3, 4, 5].map(dev)
const alerts = [
  { id: 1, deviceId: 1, deviceCode: 'PC-01', hostname: 'lab-pc-1', ruleId: 1, severity: 'HIGH', title: 'CPU vượt 90%', message: 'PC-01: CPU đạt 95.0% (ngưỡng > 90%)', value: 95, status: 'OPEN', createdAt: ago(60), acknowledgedAt: null, resolvedAt: null },
  { id: 2, deviceId: 4, deviceCode: 'PC-04', hostname: 'lab-pc-4', ruleId: 4, severity: 'MEDIUM', title: 'Agent offline', message: 'Agent trên PC-04 mất kết nối', value: 0, status: 'ACKNOWLEDGED', createdAt: ago(600), acknowledgedAt: ago(300), resolvedAt: null },
]
const notif = [{ id: 1, type: 'ALERT', title: '[HIGH] CPU vượt 90%', message: 'PC-01: CPU đạt 95.0%', deviceId: 1, deviceCode: 'PC-01', alertId: 1, isRead: false, createdAt: ago(60) }, { id: 2, type: 'DEVICE', title: 'Thiết bị online', message: 'PC-02 đã kết nối', deviceId: 2, deviceCode: 'PC-02', alertId: null, isRead: true, createdAt: ago(900) }]
const group = { id: 7, userId: 1, commandType: 'LOCK_ALL', scope: 'ALL', status: 'PARTIAL_SUCCESS', total: 5, ipAddress: '127.0.0.1', createdAt: ago(100), completedAt: ago(95), username: 'admin', successCount: 3, failedCount: 2, timeoutCount: 0,
  results: devices.map((d) => ({ commandId: 'cmd-' + d.id, deviceId: d.id, deviceCode: d.deviceCode, status: d.status === 'ONLINE' ? 'SUCCESS' : 'FAILED' })),
  commands: devices.map((d) => ({ commandId: 'cmd-' + d.id, deviceId: d.id, deviceCode: d.deviceCode, commandType: 'LOCK', status: d.status === 'ONLINE' ? 'SUCCESS' : 'FAILED', createdAt: ago(100), resultMessage: d.status === 'ONLINE' ? 'Đã khóa máy' : 'Thiết bị đang offline', errorCode: d.status === 'ONLINE' ? null : 'DEVICE_OFFLINE' })) }
const users = [
  { id: 1, username: 'admin', email: 'admin@lcms.local', fullName: 'Quản trị viên', role: 'ADMIN', status: 'ACTIVE', avatarUrl: null, createdAt: ago(9e5), lastLogin: ago(30) },
  { id: 2, username: 'user', email: 'user@lcms.local', fullName: 'Nguyễn Văn User', role: 'USER', status: 'ACTIVE', avatarUrl: null, createdAt: ago(9e5), lastLogin: ago(3000) },
]
const server = { status: 'UP', time: now(), uptimeSeconds: 5000, tcpPort: 9090, connectedAgents: 4, javaVersion: '17', heapUsedMb: 120, heapMaxMb: 1024 }
const counts = { total: 5, online: 4, offline: 1, locked: 1, warning: 1, critical: 0, activeSessions: 1, activeBroadcast: 0 }
const dash = { counts, devices, recentAlerts: alerts, recentNotifications: notif, server }
const adminDash = { ...dash, alertStats: [{ severity: 'HIGH', total: 1 }, { severity: 'MEDIUM', total: 1 }], recentCommands: [group], recentAudit: [{ id: 1, username: 'admin', action: 'LOCK_ALL', targetType: 'GROUP', targetId: 'ALL', status: 'PARTIAL_SUCCESS', createdAt: ago(95) }] }
const rooms = [{ id: 1, name: 'Room A', description: 'Phòng A', deviceCount: 3, onlineCount: 3, lockedCount: 1 }, { id: 2, name: 'Room B', description: null, deviceCount: 2, onlineCount: 0, lockedCount: 0 }]
const settings = ['heartbeat.interval.seconds', 'heartbeat.timeout.seconds', 'screen.grid.fps'].map((k, i) => ({ settingKey: k, settingValue: String(5 + i), description: 'mô tả', updatedAt: now() }))
const hist = Array.from({ length: 30 }, (_, i) => ({ cpuUsage: 20 + i, memoryUsage: 50, diskUsage: 55, networkUpload: 100, networkDownload: 1000, timestamp: ago((30 - i) * 5) }))
const procs = { items: [{ processName: 'chrome.exe', pid: 100, cpuUsage: 12.5, memoryUsage: 3e8, startTime: ago(5000) }, { processName: 'java', pid: 200, cpuUsage: 3, memoryUsage: 5e8, startTime: null }], total: 2, capturedAt: ago(4) }
const sessions = { view: [{ id: 1, username: 'user', deviceCode: 'PC-01', mode: 'FOCUS', status: 'ACTIVE', startedAt: ago(100), endedAt: null }], control: [{ id: 1, username: 'admin', deviceCode: 'PC-02', status: 'ENDED', result: 'ok', startedAt: ago(500), endedAt: ago(400) }], broadcast: [], login: [{ id: 1, username: 'admin', role: 'ADMIN', ipAddress: '127.0.0.1', userAgent: 'Chrome', createdAt: ago(100), expiresAt: ago(-3600) }] }

const routes = (method, path, role) => {
  const m = (re) => path.match(re)
  if (path === '/api/auth/login') return { token: role === 'x' ? 'admin' : 'admin', expiresAt: now(), user: users[0] }
  if (path === '/api/auth/me' || path === '/api/me/profile') return role === 'admin' ? users[0] : users[1]
  if (path === '/api/me/preferences') return { theme: 'dark', language: 'vi', refreshSeconds: 5, compactTables: false, notificationSound: false }
  if (path === '/api/me/activity') return [{ id: 1, action: 'LOGIN', targetType: 'USER', targetId: 'user', status: 'SUCCESS', ipAddress: '127.0.0.1', createdAt: ago(100) }, { id: 2, action: 'VIEW_SCREEN', targetType: 'DEVICE', targetId: 'PC-01', status: 'SUCCESS', ipAddress: '127.0.0.1', createdAt: ago(50) }]
  if (path === '/api/dashboard') return dash
  if (path === '/api/admin/dashboard') return adminDash
  if (path === '/api/devices') return devices
  if ((x = m(/^\/api\/devices\/(\d+)$/))) return devices[x[1] - 1]
  if (m(/^\/api\/devices\/\d+\/viewed$/)) return { ok: true }
  if (m(/^\/api\/devices\/\d+\/metrics$/)) return hist
  if (m(/^\/api\/devices\/\d+\/processes$/)) return procs
  if (path === '/api/rooms') return rooms
  if (path === '/api/alerts') return alerts
  if (path === '/api/alerts/stats') return { bySeverity: { HIGH: 1 }, byStatus: { OPEN: 1 }, total: 2 }
  if ((x = m(/^\/api\/alerts\/(\d+)$/))) return alerts[x[1] - 1]
  if (path === '/api/notifications') return { items: notif, unread: 1 }
  if (m(/^\/api\/notifications\/.*read/)) return { ok: true }
  if (path === '/api/admin/rooms') return rooms
  if ((x = m(/^\/api\/admin\/rooms\/(\d+)$/))) return { ...rooms[x[1] - 1], devices: devices.filter((d) => d.roomId == x[1]) }
  if (path === '/api/admin/users') return users
  if (m(/^\/api\/admin\/users\/\d+\/permissions$/)) return [{ id: 1, roomId: 1, roomName: 'Room A', deviceId: null, canViewScreen: true }, { id: 2, deviceId: 4, deviceCode: 'PC-04', roomId: null, canViewScreen: false }]
  if (path === '/api/admin/agents') return devices.map((d, i) => ({ id: i + 1, agentId: d.agentId, deviceId: d.id, deviceCode: d.deviceCode, hostname: d.hostname, ipAddress: d.ipAddress, roomName: d.roomName, version: '1.0.0', status: d.agentStatus, connected: d.connected, enabled: true, lastError: d.id === 4 ? 'Quá thời gian không có heartbeat' : null, lastHeartbeat: ago(3), connectedAt: ago(900), disconnectedAt: null }))
  if (path === '/api/admin/alert-rules') return [{ id: 1, name: 'CPU vượt 90%', metric: 'CPU', operator: '>', threshold: 90, severity: 'HIGH', enabled: true }, { id: 4, name: 'Agent offline', metric: 'AGENT_OFFLINE', operator: '>', threshold: 0, severity: 'MEDIUM', enabled: false }]
  if (path === '/api/admin/sessions') return sessions
  if (path === '/api/admin/broadcast') return { active: false }
  if (path === '/api/admin/audit') return { items: [{ id: 1, userId: 1, username: 'admin', action: 'LOCK_ALL', targetType: 'GROUP', targetId: 'ALL', status: 'PARTIAL_SUCCESS', ipAddress: '127.0.0.1', details: 'Thành công 3/5', createdAt: ago(90) }], total: 1, page: 0, size: 25 }
  if (path === '/api/admin/audit/actions') return [{ action: 'LOCK_ALL' }, { action: 'LOGIN' }]
  if (path === '/api/admin/settings') return settings
  if (path === '/api/admin/lockdown/lock' || path === '/api/admin/lockdown/unlock') return group
  if ((x = m(/^\/api\/admin\/commands\/groups\/(\d+)$/))) return group
  if (m(/^\/api\/admin\/devices\/\d+\/view-history$/)) return [{ id: 1, username: 'user', mode: 'FOCUS', status: 'ENDED', startedAt: ago(500), endedAt: ago(300) }]
  return undefined
}
let x
const html = `<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><script>
class FakeWS { static OPEN=1; constructor(u){ this.url=u; this.readyState=0; window.__ws=this; setTimeout(()=>{this.readyState=1; this.onopen&&this.onopen()},50)} send(d){ (window.__sent=window.__sent||[]).push(JSON.parse(d)) } close(){ this.readyState=3; this.onclose&&this.onclose() } emit(event,data){ this.onmessage&&this.onmessage({data:JSON.stringify({event,data})}) } }
window.WebSocket = FakeWS; WebSocket.OPEN=1; WebSocket.CONNECTING=0;
</script></head><body><div id="root"></div><script src="/app.js"></script></body></html>`
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/app.js') { res.setHeader('content-type', 'text/javascript'); return res.end(fs.readFileSync('/tmp/e2e/app.js')) }
  if (!url.pathname.startsWith('/api')) { res.setHeader('content-type', 'text/html'); return res.end(html) }
  const role = (req.headers.authorization || '').replace('Bearer ', '')
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const out = routes(req.method, url.pathname, role)
    if (role !== 'admin' && role !== 'user' && url.pathname !== '/api/auth/login') { res.statusCode = 401; return res.end(JSON.stringify({ error: 'UNAUTHORIZED', message: 'x' })) }
    if (out === undefined) { res.statusCode = 404; console.log('MOCK 404', req.method, url.pathname); return res.end(JSON.stringify({ error: 'NOT_FOUND', message: 'mock 404 ' + url.pathname })) }
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(out))
  })
}).listen(5199, () => console.log('mock on 5199'))
