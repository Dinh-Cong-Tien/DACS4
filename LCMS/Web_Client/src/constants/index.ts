import type { AlertStatus, CommandStatus, DeviceStatus, GroupStatus, Severity } from '../types'

export const TOKEN_KEY = 'lcms.token'
export const THEME_KEY = 'lcms.theme'

export const DEVICE_STATUS_LABEL: Record<DeviceStatus, string> = {
  ONLINE: 'Online',
  OFFLINE: 'Offline',
  TIMEOUT: 'Mất tín hiệu',
  CONNECTING: 'Đang kết nối',
}

export type Tone = 'ok' | 'warn' | 'crit' | 'info' | 'muted' | 'accent'

export const DEVICE_STATUS_TONE: Record<DeviceStatus, Tone> = {
  ONLINE: 'ok',
  OFFLINE: 'muted',
  TIMEOUT: 'warn',
  CONNECTING: 'info',
}

export const SEVERITY_TONE: Record<Severity, Tone> = {
  INFO: 'info',
  LOW: 'info',
  MEDIUM: 'warn',
  HIGH: 'crit',
  CRITICAL: 'crit',
}

export const SEVERITY_LABEL: Record<Severity, string> = {
  INFO: 'Thông tin',
  LOW: 'Thấp',
  MEDIUM: 'Trung bình',
  HIGH: 'Cao',
  CRITICAL: 'Nghiêm trọng',
}

export const ALERT_STATUS_LABEL: Record<AlertStatus, string> = {
  OPEN: 'Đang mở',
  ACKNOWLEDGED: 'Đã xác nhận',
  RESOLVED: 'Đã giải quyết',
}

export const ALERT_STATUS_TONE: Record<AlertStatus, Tone> = {
  OPEN: 'crit',
  ACKNOWLEDGED: 'warn',
  RESOLVED: 'ok',
}

export const COMMAND_STATUS_TONE: Record<CommandStatus | GroupStatus, Tone> = {
  CREATED: 'muted',
  AUTHORIZED: 'info',
  SENT: 'info',
  RECEIVED: 'info',
  EXECUTING: 'warn',
  PENDING: 'info',
  SUCCESS: 'ok',
  PARTIAL_SUCCESS: 'warn',
  FAILED: 'crit',
  TIMEOUT: 'warn',
}

export const COMMAND_STATUS_LABEL: Record<CommandStatus | GroupStatus, string> = {
  CREATED: 'Đã tạo',
  AUTHORIZED: 'Đã cấp phép',
  SENT: 'Đã gửi',
  RECEIVED: 'Agent đã nhận',
  EXECUTING: 'Đang thực hiện',
  PENDING: 'Đang xử lý',
  SUCCESS: 'Thành công',
  PARTIAL_SUCCESS: 'Thành công một phần',
  FAILED: 'Thất bại',
  TIMEOUT: 'Quá thời gian',
}

export const COMMAND_TYPE_LABEL: Record<string, string> = {
  LOCK: 'Khóa máy',
  UNLOCK: 'Mở khóa',
  LOCK_ALL: 'Khóa tất cả',
  UNLOCK_ALL: 'Mở khóa tất cả',
  VIEW_SCREEN: 'Xem màn hình',
  STOP_VIEW: 'Dừng xem',
  CONTROL_REQUEST: 'Điều khiển từ xa',
  BROADCAST_START: 'Bắt đầu broadcast',
  BROADCAST_STOP: 'Dừng broadcast',
}

export const ERROR_CODE_LABEL: Record<string, string> = {
  DEVICE_OFFLINE: 'Thiết bị đang offline',
  DEVICE_DISABLED: 'Thiết bị bị vô hiệu hóa',
  DEVICE_DISCONNECTED: 'Agent mất kết nối',
  SEND_FAILED: 'Không gửi được tới Agent',
  TIMEOUT: 'Agent không phản hồi',
  UNAVAILABLE: 'Agent không thực hiện được',
  UNSUPPORTED: 'Agent không hỗ trợ lệnh này',
  EXEC_ERROR: 'Lỗi khi thực thi',
}

export const METRIC_LABEL: Record<string, string> = { CPU: 'CPU', RAM: 'RAM', DISK: 'Ổ đĩa', AGENT_OFFLINE: 'Agent offline' }

export const ROLE_LABEL: Record<string, string> = {
  ADMIN: 'Quản trị viên',
  TEACHER: 'Giảng viên',
  STUDENT: 'Sinh viên',
  USER: 'Người dùng',
}

export const ROLE_TONE: Record<string, Tone> = {
  ADMIN: 'accent',
  TEACHER: 'info',
  STUDENT: 'ok',
  USER: 'muted',
}

export const SIDEBAR_KEY = 'lcms.sidebar'
