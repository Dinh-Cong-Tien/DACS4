import { useEffect, useRef, useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { Field, Select, TextInput } from '../../../components/common/Field'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { CommandResult } from '../../../components/lockdown/CommandResult'
import { useApi } from '../../../hooks/useApi'
import { useDevices } from '../../../hooks/useDevices'
import { useToast } from '../../../hooks/useToast'
import { roomApi } from '../../../services/api/roomApi'
import { sessionApi } from '../../../services/api/sessionApi'
import { wsClient } from '../../../services/websocket/websocketClient'
import { WsAction } from '../../../services/websocket/websocketEvents'
import { liveStore, useLive } from '../../../stores/liveStore'
import type { CommandGroup, Scope } from '../../../types'
import { errorMessage } from '../../../utils/errors'
import { formatDateTime } from '../../../utils/format'

const MAX_W = 1280
const FPS = 8

/**
 * Broadcast: chia sẻ màn hình của Admin (getDisplayMedia) → nén JPEG → WebSocket → Server → Agent các máy đích.
 * Trình duyệt sẽ hỏi bạn chọn cửa sổ/màn hình để chia sẻ.
 */
export function AdminBroadcastPage() {
  const toast = useToast()
  const state = useLive((s) => s.broadcast)
  const rooms = useApi(() => roomApi.list(), [])
  const { devices } = useDevices({}, 30_000)
  const [scope, setScope] = useState<Scope>('ALL')
  const [roomId, setRoomId] = useState('')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [frames, setFrames] = useState(0)
  const [result, setResult] = useState<CommandGroup | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const timerRef = useRef<number | undefined>(undefined)
  const sent = useRef(0)

  function cleanupCapture() {
    window.clearInterval(timerRef.current)
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }
  useEffect(() => () => cleanupCapture(), [])

  // Nếu phiên bị dừng từ nơi khác (hoặc server), ngừng quay màn hình.
  useEffect(() => {
    if (!state?.active) cleanupCapture()
  }, [state?.active])

  function startCapture(stream: MediaStream) {
    streamRef.current = stream
    const video = videoRef.current!
    video.srcObject = stream
    void video.play()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    sent.current = 0
    stream.getVideoTracks()[0].addEventListener('ended', () => void stop())
    timerRef.current = window.setInterval(() => {
      if (video.videoWidth === 0) return
      const scale = Math.min(1, MAX_W / video.videoWidth)
      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const url = canvas.toDataURL('image/jpeg', 0.6)
      const ok = wsClient.send(WsAction.BROADCAST_FRAME, { data: url.slice(url.indexOf(',') + 1), width: canvas.width, height: canvas.height })
      if (ok) {
        sent.current++
        if (sent.current % FPS === 0) setFrames(sent.current)
      }
    }, 1000 / FPS)
  }

  async function start() {
    if (!navigator.mediaDevices?.getDisplayMedia) return toast.error('Trình duyệt không hỗ trợ chia sẻ màn hình (cần HTTPS hoặc localhost).')
    if (scope === 'ROOM' && !roomId) return toast.error('Hãy chọn phòng')
    if (scope === 'SELECTED' && picked.size === 0) return toast.error('Hãy chọn ít nhất một máy')
    setBusy(true)
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: FPS }, audio: false })
      const spec = { scope, roomId: roomId ? Number(roomId) : undefined, deviceIds: scope === 'SELECTED' ? [...picked] : undefined }
      const r = await sessionApi.startBroadcast(spec, title || undefined)
      setResult(r.command ?? null)
      liveStore.setBroadcast(r.active ? r : null)
      startCapture(stream)
      toast.success('Đang broadcast')
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop())
      if ((e as DOMException)?.name === 'NotAllowedError') toast.info('Bạn đã hủy chọn màn hình để chia sẻ')
      else toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function stop() {
    cleanupCapture()
    try {
      await sessionApi.stopBroadcast()
      liveStore.setBroadcast(null)
      toast.success('Đã dừng broadcast')
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const online = devices.filter((d) => d.status === 'ONLINE' && d.enabled)
  const active = !!state?.active
  const canStop = active

  return (
    <>
      <PageHeader title="Broadcast màn hình" subtitle="Chiếu màn hình của bạn tới nhiều máy trong phòng máy"
        actions={active ? <Badge tone="warn" dot>Đang phát tới {state?.scope}</Badge> : <Badge tone="muted">Chưa phát</Badge>} />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Cấu hình phát" className="xl:col-span-1">
          <div className="space-y-4">
            <Field label="Phạm vi">
              <Select value={scope} onChange={(e) => setScope(e.target.value as Scope)} disabled={active}>
                <option value="ALL">Tất cả thiết bị</option><option value="ROOM">Một phòng / nhóm</option><option value="SELECTED">Chọn từng máy</option>
              </Select>
            </Field>
            {scope === 'ROOM' && (
              <Field label="Phòng">
                <Select value={roomId} onChange={(e) => setRoomId(e.target.value)} disabled={active}>
                  <option value="">— Chọn phòng —</option>{(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name} ({r.onlineCount}/{r.deviceCount} online)</option>)}
                </Select>
              </Field>
            )}
            {scope === 'SELECTED' && (
              <div className="max-h-52 overflow-y-auto rounded-lg border border-line">
                {online.length === 0 ? <p className="p-3 text-sm text-muted">Không có máy online.</p> : online.map((d) => (
                  <label key={d.id} className="flex items-center gap-3 border-b border-line px-3 py-2 text-sm last:border-0">
                    <input type="checkbox" checked={picked.has(d.id)} disabled={active} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n })} />{d.deviceCode}
                  </label>
                ))}
              </div>
            )}
            <Field label="Tiêu đề hiển thị trên máy nhận"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bài giảng tuần 5" disabled={active} /></Field>
            <div className="text-xs text-muted">{online.length} máy online · chất lượng tối đa {MAX_W}px, {FPS} FPS</div>
            {active ? <Button variant="danger" icon="stop" className="w-full" disabled={!canStop} onClick={() => void stop()}>Dừng broadcast</Button>
              : <Button variant="primary" icon="broadcast" className="w-full" loading={busy} onClick={() => void start()}>Bắt đầu broadcast</Button>}
          </div>
        </Card>
        <div className="space-y-4 xl:col-span-2">
          <Card title="Xem trước (màn hình bạn đang chia sẻ)">
            <div className="relative grid aspect-video place-items-center overflow-hidden rounded-lg border border-line bg-black">
              <video ref={videoRef} muted playsInline className="h-full w-full object-contain" />
              {!active && <div className="absolute inset-0 grid place-items-center text-sm text-muted"><span className="flex items-center gap-2"><Icon name="broadcast" /> Chưa phát</span></div>}
            </div>
            {active && (
              <dl className="num mt-3 flex flex-wrap gap-x-8 gap-y-1 text-xs text-muted">
                <div>Bắt đầu: {formatDateTime(state?.startedAt)}</div><div>Máy đích: {state?.targetCount}</div><div>Frame đã gửi: {frames}</div><div>Người phát: {state?.username}</div>
              </dl>
            )}
          </Card>
          {result && <Card title="Kết quả gửi lệnh tới máy đích"><CommandResult group={result} /></Card>}
        </div>
      </div>
    </>
  )
}
