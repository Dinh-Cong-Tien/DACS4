import { useEffect, useState } from 'react'
import { wsClient } from '../../services/websocket/websocketClient'
import { WsAction, WsEvent } from '../../services/websocket/websocketEvents'
import { useToast } from '../../hooks/useToast'
import { Badge } from '../common/Badge'
import { Button } from '../common/Button'
import { Icon } from '../common/Icon'
import { ScreenViewer } from '../screen/ScreenViewer'

type ControlState = 'idle' | 'starting' | 'active' | 'failed'

/** Remote Control (chỉ ADMIN): bắt đầu phiên điều khiển, gửi chuột/bàn phím, kết thúc phiên. */
export function ControlSurface({ deviceId, deviceCode, disabledReason }: { deviceId: number; deviceCode: string; disabledReason?: string }) {
  const toast = useToast()
  const [state, setState] = useState<ControlState>('idle')
  const [message, setMessage] = useState('')

  useEffect(() => {
    const off = wsClient.on(WsEvent.SESSION_UPDATED, (d) => {
      if (d.kind !== 'CONTROL' || d.deviceId !== deviceId) return
      setMessage(d.message || '')
      if (d.state === 'ACTIVE') setState('active')
      else if (d.state === 'FAILED') {
        setState('failed')
        toast.error(d.message || 'Điều khiển từ xa thất bại')
      } else setState('idle')
    })
    const offErr = wsClient.on(WsEvent.WS_ERROR, (d) => {
      setState((s) => (s === 'starting' ? 'failed' : s))
      setMessage((m) => (d?.message ? d.message : m))
    })
    return () => {
      off()
      offErr()
      wsClient.send(WsAction.CONTROL_STOP, { deviceId })
    }
  }, [deviceId, toast])

  const start = () => {
    setState('starting')
    setMessage('')
    if (!wsClient.send(WsAction.CONTROL_START, { deviceId })) {
      setState('failed')
      setMessage('Chưa kết nối tới máy chủ realtime')
    }
  }
  const stop = () => {
    wsClient.send(WsAction.CONTROL_STOP, { deviceId })
    setState('idle')
  }

  const sendKey = (keyCode: number, label: string) => {
    wsClient.send(WsAction.KEY, { deviceId, op: 'down', keyCode })
    setTimeout(() => {
      wsClient.send(WsAction.KEY, { deviceId, op: 'up', keyCode })
    }, 50)
    toast.info(`Đã gửi phím [${label}] tới máy trạm`)
  }

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-accent/[0.12] text-accent"><Icon name="mouse" size={20} /></span>
          <div>
            <div className="text-sm font-semibold">Điều khiển từ xa (UltraViewer): {deviceCode}</div>
            <div className="text-xs text-muted">{message || 'Chuột và bàn phím của bạn được truyền trực tiếp tới máy tính sinh viên.'}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={state === 'active' ? 'ok' : state === 'failed' ? 'crit' : state === 'starting' ? 'info' : 'muted'} dot>
            {{ idle: 'Chưa điều khiển', starting: 'Đang bắt đầu', active: 'Đang điều khiển', failed: 'Thất bại' }[state]}
          </Badge>
          {state === 'active' ? (
            <Button variant="danger" icon="stop" onClick={stop}>Kết thúc điều khiển</Button>
          ) : (
            <Button variant="primary" icon="play" loading={state === 'starting'} disabled={!!disabledReason} onClick={start} title={disabledReason}>Bắt đầu điều khiển</Button>
          )}
        </div>
      </div>

      {state === 'active' && (
        <div className="card flex flex-wrap items-center gap-2 p-2.5 bg-surface2/60 border border-accent/20">
          <span className="text-xs font-semibold text-muted flex items-center gap-1.5 ml-1">
            <Icon name="keyboard" size={14} /> Phím nhanh:
          </span>
          <Button size="sm" variant="soft" onClick={() => sendKey(91, 'Windows')}>Phím Windows</Button>
          <Button size="sm" variant="soft" onClick={() => sendKey(27, 'Esc')}>Esc</Button>
          <Button size="sm" variant="soft" onClick={() => sendKey(9, 'Tab')}>Tab</Button>
          <Button size="sm" variant="soft" onClick={() => sendKey(13, 'Enter')}>Enter</Button>
          <Button size="sm" variant="soft" onClick={() => sendKey(8, 'Backspace')}>Backspace</Button>
          <Button size="sm" variant="soft" onClick={() => sendKey(46, 'Delete')}>Delete</Button>
        </div>
      )}

      {disabledReason && <p className="text-sm text-warn">{disabledReason}</p>}
      <ScreenViewer deviceId={deviceId} controlEnabled={state === 'active'} cursorHint="Click vào khung rồi thao tác chuột/phím trực tiếp" />
    </div>
  )
}
