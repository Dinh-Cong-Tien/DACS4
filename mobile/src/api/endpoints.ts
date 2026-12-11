// Endpoint REST (docs/03) – cùng đường dẫn với admin-app/src/api/endpoints.ts.
import { del, get, post, request, upload } from './http';
import type {
  CommandHistoryEntry,
  CommandResult,
  CommandType,
  Computer,
  ExamResults,
  ExamStatus,
  ExamSummary,
  FileSendResult,
  LaunchKind,
  LaunchResult,
  LoginResponse,
  MeResponse,
  MessageLevel,
  ProcessInfo,
  RaisedHand,
  ResourceAlert,
  Room,
  RoomMessage,
  ThumbnailEvent,
} from './types';

const V1 = '/api/v1';

export const api = {
  // 1. Xác thực
  login: (username: string, password: string) => post<LoginResponse>(`${V1}/auth/login`, { username, password }),
  me: () => get<MeResponse>(`${V1}/auth/me`),
  changePassword: (currentPassword: string, newPassword: string) =>
    post<void>(`${V1}/auth/change-password`, { currentPassword, newPassword }),

  // 2. Phòng máy & máy trạm
  rooms: () => get<Room[]>(`${V1}/rooms`),
  computers: (roomId: number) => get<Computer[]>(`${V1}/rooms/${roomId}/computers`),
  computer: (id: number) => get<Computer>(`${V1}/computers/${id}`),

  command: (targetComputerIds: number[], command: CommandType, message?: string, delaySeconds?: number) =>
    post<CommandResult>(`${V1}/computers/commands`, {
      targetComputerIds,
      command,
      message: message || undefined,
      delaySeconds,
    }),
  cancelPower: (targetComputerIds: number[]) =>
    post<CommandResult>(`${V1}/computers/commands`, { targetComputerIds, command: 'CANCEL_POWER' }),
  sendMessage: (targetComputerIds: number[], message: string, durationSeconds = 15, level: MessageLevel = 'INFO') =>
    post<CommandResult>(`${V1}/computers/commands`, { targetComputerIds, command: 'SEND_MESSAGE', message, durationSeconds, level }),
  wakeOnLan: (targetComputerIds: number[]) =>
    post<CommandResult>(`${V1}/computers/commands`, { targetComputerIds, command: 'WAKE_ON_LAN' }),

  // 22. v1.19 – mở web / chạy chương trình, gửi file
  launch: (targetComputerIds: number[], kind: LaunchKind, target: string, args?: string) =>
    post<LaunchResult>(`${V1}/computers/launch`, { targetComputerIds, kind, target, arguments: args || undefined }),
  sendFile: (
    targetComputerIds: number[],
    file: { uri: string; name: string; type: string; webFile?: Blob },
    onProgress?: (p: number) => void,
  ) => upload<FileSendResult>(`${V1}/computers/files`, { targetComputerIds: targetComputerIds.join(',') }, file, onProgress),

  processes: (id: number) => get<ProcessInfo[]>(`${V1}/computers/${id}/processes`),
  killProcess: (id: number, pid: number) => del<{ success: boolean; message?: string }>(`${V1}/computers/${id}/processes/${pid}`),

  // 2.6 xem màn hình (Remote – điện thoại chỉ xem, không điều khiển)
  remoteStart: (id: number) => post<void>(`${V1}/computers/${id}/remote/start`),
  remoteStop: (id: number) => post<void>(`${V1}/computers/${id}/remote/stop`),

  // 2.7 lưới màn hình thu nhỏ
  thumbnails: (roomId: number) => get<ThumbnailEvent[]>(`${V1}/rooms/${roomId}/thumbnails`),
  thumbnailsStart: (roomId: number) => post<void>(`${V1}/rooms/${roomId}/thumbnails/start`),
  thumbnailsStop: (roomId: number) => post<void>(`${V1}/rooms/${roomId}/thumbnails/stop`),

  // 4. Ca thi
  exams: (roomId?: number, status?: ExamStatus[]) =>
    get<ExamSummary[]>(`${V1}/exams`, { roomId, status: status?.join(',') || undefined }),
  exam: (id: number) => get<ExamSummary & { roomId: number }>(`${V1}/exams/${id}`),
  startExam: (id: number) => post<{ dispatched: number; skippedOffline: number[] }>(`${V1}/exams/${id}/start`),
  endExam: (id: number) => post<void>(`${V1}/exams/${id}/end`),
  examResults: (id: number) => get<ExamResults>(`${V1}/exams/${id}/results`),

  // 5.2 lịch sử lệnh
  commandHistory: (computerId?: number, limit = 30) =>
    get<CommandHistoryEntry[]>(`${V1}/commands/history`, { computerId, limit }),

  // 8. Cảnh báo tài nguyên
  alerts: (status: 'OPEN' | 'ALL' = 'OPEN', limit = 100) => get<ResourceAlert[]>(`${V1}/alerts`, { status, limit }),
  ackAlert: (id: number) => post<ResourceAlert>(`${V1}/alerts/${id}/ack`),

  // 16. Tin nhắn & giơ tay
  roomMessages: (roomId: number, q: { computerId?: number; limit?: number } = {}) =>
    get<RoomMessage[]>(`${V1}/rooms/${roomId}/messages`, { computerId: q.computerId, limit: q.limit ?? 100 }),
  markMessagesRead: (roomId: number, computerId?: number) =>
    request<{ updated: number }>('POST', `${V1}/rooms/${roomId}/messages/read`, { body: computerId != null ? { computerId } : {} }),
  replyComputer: (computerId: number, body: string, level: MessageLevel = 'INFO', replyTo?: string | null) =>
    post<{ messageId: string }>(`${V1}/computers/${computerId}/messages`, { body, level, replyTo: replyTo || undefined }),
  roomHands: (roomId: number) => get<RaisedHand[]>(`${V1}/rooms/${roomId}/hands`),
  lowerHand: (computerId: number) => post<void>(`${V1}/computers/${computerId}/hand/lower`),
  lowerAllHands: (roomId: number) => post<void>(`${V1}/rooms/${roomId}/hands/lower-all`),
};
