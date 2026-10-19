import { useEffect, useRef, useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Callout } from '../../../components/common/Callout'
import { Card } from '../../../components/common/Card'
import { Checkbox, Field, Select, TextInput } from '../../../components/common/Field'
import { Icon, type IconName } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { Segmented } from '../../../components/common/Tabs'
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
import { cx } from '../../../utils/cx'
import { errorMessage } from '../../../utils/errors'
import { formatDateTime, timeAgo } from '../../../utils/format'

const MAX_W = 1280
const FPS = 8

function Stat({ icon, label, value }: { icon: IconName; label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-line bg-surface2/60 px-3.5 py-3">
      <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-muted"><Icon name={icon} size={12} /> {label}</div>
      <div className="num mt-1 truncate text-base font-bold">{value}</div>
    </div>
  )
}

/**
 * Broadcast: chia sẻ màn hình của Admin (getDisplayMedia) → nén JPEG → WebSocket → Server → Agent các máy đích (TCP).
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
  const [elapsed, setElapsed] = useState('')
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

  // Đồng hồ thời lượng phát
  useEffect(() => {
    if (!state?.active || !state.startedAt) return setElapsed('')
    const tick = () => {
      const s = Math.max(0, Math.floor((Date.now() - new Date(state.startedAt!).getTime()) / 1000))
      setElapsed(`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`)
    }
    tick()
    const t = window.setInterval(tick, 1000)
    return () => window.clearInterval(t)
  }, [state?.active, state?.startedAt])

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
      const r = await sessionApi.startBroadcast(spec, title.trim() || undefined)
      setResult(r.command ?? null)
      liveStore.setBroadcast(r.active ? r : null)
      startCapture(stream)
      toast.success('Đang broadcast màn hình của bạn')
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
  const room = (rooms.data ?? []).find((r) => String(r.id) === roomId)
  const targetCount = scope === 'ALL' ? online.length : scope === 'ROOM' ? online.filter((d) => d.roomId === room?.id).length : picked.size
  const togglePick = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <>
      <PageHeader
        eyebrow="Điều hành"
        title="Broadcast màn hình"
        subtitle="Chiếu màn hình giảng viên tới các máy trạm trong phòng; khung hình được nén JPEG và chuyển tiếp qua máy chủ tới Agent"
        meta={active ? <Badge tone="warn" dot pulse>Đang phát tới {state?.scope} · {elapsed}</Badge> : <Badge tone="muted" dot>Chưa phát</Badge>}
        actions={active ? <Button variant="danger" icon="stop" onClick={() => void stop()}>Dừng broadcast</Button> : undefined}
      />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Cấu hình phát" icon="sliders" className="xl:col-span-1" footer={
          active
            ? <Button variant="danger" icon="stop" block onClick={() => void stop()}>Dừng broadcast</Button>
            : <Button variant="primary" icon="broadcast" block loading={busy} disabled={targetCount === 0 && scope !== 'ALL'} onClick={() => void start()}>Bắt đầu broadcast{targetCount ? ` tới ${targetCount} máy` : ''}</Button>
        }>
          <div className="space-y-5">
            <div>
              <span className="label">Phạm vi</span>
              <Segmented<Scope>
                value={scope}
                onChange={(v) => !active && setScope(v)}
                className="w-full [&>button]:flex-1"
                items={[{ key: 'ALL', label: 'Tất cả', icon: 'layers' }, { key: 'ROOM', label: 'Một phòng', icon: 'rooms' }, { key: 'SELECTED', label: 'Chọn máy', icon: 'monitor' }]}
              />
            </div>
            {scope === 'ROOM' && (
              <Field label="Phòng" required>
                <Select value={roomId} onChange={(e) => setRoomId(e.target.value)} disabled={active}>
                  <option value="">— Chọn phòng —</option>{(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name} ({r.onlineCount ?? 0}/{r.deviceCount ?? 0} online)</option>)}
                </Select>
              </Field>
            )}
            {scope === 'SELECTED' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="label mb-0">Máy đích <span className="num text-muted">({picked.size})</span></span>
                  {!active && online.length > 0 && <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={() => setPicked(picked.size === online.length ? new Set() : new Set(online.map((d) => d.id)))}>{picked.size === online.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</button>}
                </div>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-line">
                  {online.length === 0 ? <p className="p-3 text-sm text-muted">Không có máy online.</p> : online.map((d) => (
                    <div key={d.id} className={cx('flex items-center justify-between gap-3 border-b border-line px-3 py-2 last:border-0', picked.has(d.id) && 'bg-accent/[0.05]')}>
                      <Checkbox checked={picked.has(d.id)} disabled={active} onChange={() => togglePick(d.id)} label={<span><span className="num font-medium">{d.deviceCode}</span><span className="ml-2 text-xs text-muted">{d.roomName || ''}</span></span>} />
                      <Badge tone="ok" size="sm" dot>Online</Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <Field label="Tiêu đề hiển thị trên máy nhận" hint="Hiện ở góc màn hình của sinh viên.">
              <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bài giảng tuần 5" disabled={active} maxLength={120} />
            </Field>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-lg bg-surface2 px-2 py-2"><div className="num text-base font-bold">{online.length}</div><div className="text-muted">máy online</div></div>
              <div className="rounded-lg bg-surface2 px-2 py-2"><div className="num text-base font-bold">{MAX_W}px</div><div className="text-muted">độ rộng tối đa</div></div>
              <div className="rounded-lg bg-surface2 px-2 py-2"><div className="num text-base font-bold">{FPS}</div><div className="text-muted">khung hình/giây</div></div>
            </div>
          </div>
        </Card>
        <div className="space-y-4 xl:col-span-2">
          <Card title="Xem trước" icon="video" subtitle={active ? 'Màn hình bạn đang chia sẻ' : 'Chọn cửa sổ hoặc màn hình khi bắt đầu'} actions={active ? <Badge tone="crit" solid dot pulse>LIVE</Badge> : undefined}>
            <div className={cx('relative grid aspect-video place-items-center overflow-hidden rounded-2xl border bg-[#05080f] shadow-raised transition', active ? 'border-warn ring-4 ring-warn/20' : 'border-line')}>
              <video ref={videoRef} muted playsInline className={cx('h-full w-full object-contain', !active && 'invisible')} />
              {!active && (
                <div className="surface-grid absolute inset-0 grid place-items-center text-center [mask-image:radial-gradient(ellipse_at_center,black,transparent_85%)]">
                  <div className="flex flex-col items-center gap-3">
                    <span className="grid h-14 w-14 place-items-center rounded-2xl border border-line bg-surface/80 text-muted shadow-card"><Icon name="broadcast" size={26} /></span>
                    <p className="text-sm font-medium text-ink">Chưa phát</p>
                    <p className="max-w-xs text-xs text-muted">Nhấn “Bắt đầu broadcast”, trình duyệt sẽ hỏi bạn chọn màn hình hoặc cửa sổ muốn chia sẻ.</p>
                  </div>
                </div>
              )}
            </div>
            {active && (
              <div className="mt-4 grid gap-3 sm:grid-cols-4">
                <Stat icon="clock" label="Thời lượng" value={elapsed || '00:00'} />
                <Stat icon="monitor" label="Máy đích" value={state?.targetCount ?? 0} />
                <Stat icon="zap" label="Khung hình đã gửi" value={frames} />
                <Stat icon="user" label="Người phát" value={state?.username ?? '—'} />
              </div>
            )}
            {active && state?.startedAt && <p className="mt-3 text-xs text-muted">Bắt đầu lúc {formatDateTime(state.startedAt)} ({timeAgo(state.startedAt)})</p>}
          </Card>
          {result && <Card title="Kết quả gửi lệnh tới máy đích" icon="terminal"><CommandResult group={result} /></Card>}
          {!active && <Callout tone="info" compact>Chia sẻ màn hình chỉ hoạt động trên <b>localhost</b> hoặc <b>HTTPS</b>. Agent ở chế độ headless (không có màn hình) sẽ không hiển thị được nội dung.</Callout>}
        </div>
      </div>
    </>
  )
}
