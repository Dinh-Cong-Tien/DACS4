// Tên sự kiện Server → Dashboard (khớp protocol/schemas/event/websocket-events.schema.json)
export const WsEvent = {
  CONNECTED: 'CONNECTED',
  PONG: 'PONG',
  WS_ERROR: 'WS_ERROR',
  DEVICE_ONLINE: 'DEVICE_ONLINE',
  DEVICE_OFFLINE: 'DEVICE_OFFLINE',
  DEVICE_UPDATED: 'DEVICE_UPDATED',
  METRIC_UPDATED: 'METRIC_UPDATED',
  ALERT_CREATED: 'ALERT_CREATED',
  ALERT_UPDATED: 'ALERT_UPDATED',
  NOTIFICATION_CREATED: 'NOTIFICATION_CREATED',
  COMMAND_RESULT: 'COMMAND_RESULT',
  SCREEN_FRAME: 'SCREEN_FRAME',
  BROADCAST_STATE: 'BROADCAST_STATE',
  SESSION_UPDATED: 'SESSION_UPDATED',
} as const

export type WsEventName = (typeof WsEvent)[keyof typeof WsEvent]

// Hành động Dashboard → Server
export const WsAction = {
  PING: 'PING',
  SUBSCRIBE_SCREEN: 'SUBSCRIBE_SCREEN',
  UNSUBSCRIBE_SCREEN: 'UNSUBSCRIBE_SCREEN',
  CONTROL_START: 'CONTROL_START',
  CONTROL_STOP: 'CONTROL_STOP',
  MOUSE: 'MOUSE',
  KEY: 'KEY',
  BROADCAST_FRAME: 'BROADCAST_FRAME',
} as const

export type ConnectionStatus = 'connecting' | 'open' | 'closed'
