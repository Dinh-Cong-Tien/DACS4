import type { ConnectionStatus } from './websocketEvents'

type Handler = (data: any) => void

/** Một kết nối WebSocket duy nhất tới Server. Tự kết nối lại (backoff) và đo độ trễ bằng PING/PONG. */
export class WebSocketClient {
  private ws: WebSocket | null = null
  private token: string | null = null
  private handlers = new Map<string, Set<Handler>>()
  private statusListeners = new Set<(s: ConnectionStatus) => void>()
  private retry = 0
  private reconnectTimer: number | undefined
  private pingTimer: number | undefined
  private manualClose = false
  status: ConnectionStatus = 'closed'
  latencyMs: number | null = null

  connect(token: string) {
    this.token = token
    this.manualClose = false
    this.open()
  }

  disconnect() {
    this.manualClose = true
    window.clearTimeout(this.reconnectTimer)
    window.clearInterval(this.pingTimer)
    this.ws?.close()
    this.ws = null
    this.setStatus('closed')
  }

  private open() {
    if (!this.token) return
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return
    this.setStatus('connecting')
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${window.location.host}/ws?token=${encodeURIComponent(this.token)}`)
    this.ws = ws
    ws.onopen = () => {
      this.retry = 0
      this.setStatus('open')
      window.clearInterval(this.pingTimer)
      this.pingTimer = window.setInterval(() => this.send('PING', { t: Date.now() }), 10_000)
      this.send('PING', { t: Date.now() })
    }
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as { event: string; data: any }
        if (msg.event === 'PONG') this.latencyMs = Math.max(0, Date.now() - Number(msg.data?.t ?? Date.now()))
        this.handlers.get(msg.event)?.forEach((h) => h(msg.data))
        this.handlers.get('*')?.forEach((h) => h(msg))
      } catch {
        /* bỏ qua message hỏng */
      }
    }
    ws.onclose = () => {
      window.clearInterval(this.pingTimer)
      this.ws = null
      this.setStatus('closed')
      if (!this.manualClose) {
        const delay = Math.min(15_000, 1000 * 2 ** this.retry++)
        this.reconnectTimer = window.setTimeout(() => this.open(), delay)
      }
    }
    ws.onerror = () => ws.close()
  }

  send(action: string, payload: Record<string, unknown> = {}): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify({ ...payload, action })) // 'action' của giao thức luôn thắng payload
    return true
  }

  on(event: string, fn: Handler): () => void {
    let set = this.handlers.get(event)
    if (!set) {
      set = new Set()
      this.handlers.set(event, set)
    }
    set.add(fn)
    return () => set!.delete(fn)
  }

  onStatus(fn: (s: ConnectionStatus) => void): () => void {
    this.statusListeners.add(fn)
    return () => this.statusListeners.delete(fn)
  }

  private setStatus(s: ConnectionStatus) {
    this.status = s
    this.statusListeners.forEach((f) => f(s))
  }
}

export const wsClient = new WebSocketClient()
