export type Role = 'ADMIN' | 'TEACHER' | 'STUDENT' | 'USER'
export type DeviceStatus = 'ONLINE' | 'OFFLINE' | 'TIMEOUT' | 'CONNECTING'
export type Severity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'
export type CommandStatus = 'CREATED' | 'AUTHORIZED' | 'SENT' | 'RECEIVED' | 'EXECUTING' | 'SUCCESS' | 'FAILED' | 'TIMEOUT'
export type GroupStatus = 'PENDING' | 'SUCCESS' | 'PARTIAL_SUCCESS' | 'FAILED' | 'TIMEOUT'

export interface User {
  id: number
  username: string
  email: string
  fullName: string
  role: Role
  status: 'ACTIVE' | 'DISABLED'
  avatarUrl?: string | null
  createdAt?: string
  updatedAt?: string
  lastLogin?: string | null
}

export interface Metric {
  deviceId?: number
  cpuUsage: number
  memoryUsage: number
  memoryTotal?: number
  memoryUsed?: number
  diskUsage: number
  diskTotal?: number
  diskUsed?: number
  networkUpload: number
  networkDownload: number
  uptimeSeconds?: number
  timestamp?: string
}

export interface MetricPoint {
  cpuUsage: number
  memoryUsage: number
  diskUsage: number
  networkUpload: number
  networkDownload: number
  timestamp: string
}

export interface Device {
  id: number
  deviceCode: string
  hostname?: string | null
  ipAddress?: string | null
  macAddress?: string | null
  os?: string | null
  architecture?: string | null
  agentVersion?: string | null
  roomId?: number | null
  roomName?: string | null
  status: DeviceStatus
  locked: boolean
  enabled: boolean
  uptimeSeconds?: number
  lastSeen?: string | null
  agentId?: string | null
  agentStatus?: string | null
  lastHeartbeat?: string | null
  connectedAt?: string | null
  disconnectedAt?: string | null
  lastError?: string | null
  metric?: Metric | null
  connected?: boolean
  canViewScreen?: boolean
  agentSecret?: string
}

export interface Room {
  id: number
  name: string
  description?: string | null
  deviceCount?: number
  onlineCount?: number
  lockedCount?: number
  devices?: Pick<Device, 'id' | 'deviceCode' | 'hostname' | 'status' | 'locked' | 'enabled'>[]
}

export interface Agent {
  id: number
  agentId: string
  deviceId: number
  deviceCode: string
  hostname?: string | null
  ipAddress?: string | null
  roomName?: string | null
  version?: string | null
  status: string
  connected: boolean
  enabled: boolean
  lastError?: string | null
  lastHeartbeat?: string | null
  connectedAt?: string | null
  disconnectedAt?: string | null
}

export interface ProcessRow {
  processName: string
  pid: number
  cpuUsage: number
  memoryUsage: number
  startTime?: string | null
}

export interface Alert {
  id: number
  deviceId: number
  deviceCode: string
  hostname?: string | null
  ruleId?: number | null
  severity: Severity
  title: string
  message: string
  value?: number | null
  status: AlertStatus
  createdAt: string
  acknowledgedAt?: string | null
  resolvedAt?: string | null
}

export interface AlertRule {
  id: number
  name: string
  metric: 'CPU' | 'RAM' | 'DISK' | 'AGENT_OFFLINE'
  operator: '>' | '>=' | '<' | '<='
  threshold: number
  severity: Severity
  enabled: boolean
}

export interface AppNotification {
  id: number
  type: 'DEVICE' | 'ALERT' | 'SYSTEM'
  title: string
  message: string
  deviceId?: number | null
  deviceCode?: string | null
  alertId?: number | null
  isRead: boolean
  createdAt: string
}

export interface CommandGroup {
  id: number
  commandType: string
  scope: string
  status: GroupStatus
  total: number
  username?: string | null
  createdAt: string
  completedAt?: string | null
  successCount?: number
  failedCount?: number
  timeoutCount?: number
  results?: { commandId: string; deviceId: number; deviceCode: string; status: CommandStatus }[]
  commands?: CommandRow[]
}

export interface CommandRow {
  commandId: string
  groupId?: number
  deviceCode: string
  commandType: string
  status: CommandStatus
  username?: string | null
  createdAt: string
  completedAt?: string | null
  resultMessage?: string | null
  errorCode?: string | null
}

export interface AuditLog {
  id: number
  userId?: number | null
  username?: string | null
  action: string
  targetType?: string | null
  targetId?: string | null
  status: string
  ipAddress?: string | null
  details?: string | null
  createdAt: string
}

export interface Preferences {
  theme: 'light' | 'dark' | 'system'
  language: 'vi' | 'en'
  refreshSeconds: number
  compactTables: boolean
  notificationSound: boolean
}

export interface Permission {
  id?: number
  deviceId?: number | null
  deviceCode?: string | null
  roomId?: number | null
  roomName?: string | null
  canViewScreen: boolean
}

export interface ServerStatus {
  status: string
  time: string
  uptimeSeconds: number
  tcpPort: number
  connectedAgents: number
  javaVersion: string
  heapUsedMb: number
  heapMaxMb: number
}

export interface DashboardData {
  counts: {
    total: number
    online: number
    offline: number
    locked: number
    warning: number
    critical: number
    activeSessions?: number
    activeBroadcast?: number
  }
  devices: Device[]
  recentAlerts: Alert[]
  recentNotifications: AppNotification[]
  server: ServerStatus
  alertStats?: { severity: Severity; total: number }[]
  recentCommands?: CommandGroup[]
  recentAudit?: AuditLog[]
}

export interface BroadcastState {
  active: boolean
  sessionId?: number
  username?: string
  scope?: string
  targetCount?: number
  startedAt?: string
  frames?: number
}

export type Scope = 'DEVICE' | 'ROOM' | 'ALL' | 'SELECTED'
export interface ScopeSpec {
  scope: Scope
  deviceId?: number
  roomId?: number
  deviceIds?: number[]
}

export interface Paged<T> {
  items: T[]
  total: number
  page: number
  size: number
}
