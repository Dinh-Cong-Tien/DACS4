// v1.12 (docs/06 Mục 10, docs/03 Mục 17.2): tab "Dòng thời gian" của trang chi tiết máy – thanh ứng dụng theo thời gian,
// tóm tắt và danh sách sự kiện. Logic dựng thanh ở lib/timeline.ts (có test).
import {
  Activity,
  AlertTriangle,
  AppWindow,
  Ban,
  Clock3,
  Coffee,
  FileCheck2,
  GraduationCap,
  Hand,
  History,
  Lock,
  MessageCircle,
  MonitorPlay,
  Power,
  PowerOff,
  RefreshCw,
  ShieldAlert,
  Unlock,
  Usb,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { ActivityType, ClassSession, ComputerTimeline as Timeline } from '../api/types';
import { friendlyAppName } from '../lib/appNames';
import { fmtDateTime, fmtDuration, fmtTime } from '../lib/format';
import { createLatest } from '../lib/latest';
import { isEmptySession } from '../lib/sessionFilter';
import { IDLE_COLOR, buildLegend, buildTimelineBar, eventLabel, eventTone, parseTs, segmentBox, timeTicks } from '../lib/timeline';
import { Button, Callout, Empty, ErrorState, Loading, StatCard, TONE_SOFT, TONE_TEXT, cx } from './ui';

const EVENT_ICON: Record<ActivityType, ReactNode> = {
  ONLINE: <Power />,
  OFFLINE: <PowerOff />,
  IDLE_START: <Coffee />,
  IDLE_END: <Activity />,
  USB_IN: <Usb />,
  USB_OUT: <Usb />,
  LOCK: <Lock />,
  UNLOCK: <Unlock />,
  REMOTE_START: <MonitorPlay />,
  REMOTE_STOP: <MonitorPlay />,
  EXAM_START: <GraduationCap />,
  EXAM_SUBMIT: <FileCheck2 />,
  VIOLATION: <ShieldAlert />,
  APP_BLOCKED: <Ban />,
  HAND_RAISE: <Hand />,
  MESSAGE: <MessageCircle />,
};

const EVENTS_PAGE = 200;
const pad = (n: number) => String(n).padStart(2, '0');
const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function sessionLabel(s: ClassSession): string {
  const start = new Date(s.startedAt);
  const day = `${pad(start.getDate())}/${pad(start.getMonth() + 1)}`;
  const end = s.endedAt ? hm(parseTs(s.endedAt)) : 'đang diễn ra';
  return `${s.title || 'Buổi học'} · ${day} ${hm(start.getTime())}–${end}`;
}

export function ComputerTimelineTab({ computerId, roomId }: { computerId: number; roomId?: number | null }) {
  /** 'today' hoặc id buổi học. */
  const [pick, setPick] = useState<'today' | number>('today');
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [data, setData] = useState<Timeline | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const [shown, setShown] = useState(EVENTS_PAGE);
  const latest = useMemo(createLatest, []);
  useEffect(() => latest.cancel, [latest]);

  // Danh sách buổi học của phòng máy (để chọn "1 buổi học").
  useEffect(() => {
    if (roomId == null) return;
    let cancelled = false;
    api
      .sessions(roomId, 30)
      // v1.18: bỏ buổi trống (không máy nào có mặt → không có dữ liệu để xem).
      .then((l) => !cancelled && setSessions(l.filter((s) => !isEmptySession(s))))
      .catch(() => {
        /* không lấy được → chỉ có "Hôm nay" */
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  const load = useCallback(() => {
    setLoading(true);
    return latest.run(
      () => api.computerTimeline(computerId, pick === 'today' ? {} : { sessionId: pick }),
      (d) => {
        setData(d);
        setErr(null);
        setLoading(false);
        setLoadedAt(Date.now());
      },
      (e) => {
        setErr(errorMessage(e));
        setLoading(false);
      },
    );
  }, [computerId, pick, latest]);

  useEffect(() => {
    setData(null);
    setErr(null);
    setShown(EVENTS_PAGE);
    const off = realtime.onConnected(() => void load());
    if (!realtime.isConnected) void load();
    return off;
  }, [load]);

  // Hôm nay / buổi đang diễn ra: tự làm mới mỗi phút.
  const session = pick === 'today' ? null : sessions.find((s) => s.id === pick) ?? null;
  const live = pick === 'today' || (session != null && !session.endedAt);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [live, load]);

  const bar = useMemo(() => (data ? buildTimelineBar(data, loadedAt, pick === 'today') : null), [data, loadedAt, pick]);
  const legend = useMemo(() => (bar ? buildLegend(bar.segments) : null), [bar]);
  const ticks = useMemo(() => (bar ? timeTicks(bar.from, bar.to, 8) : []), [bar]);
  const events = useMemo(() => (data ? [...data.events].reverse() : []), [data]);
  const multiDay = bar ? bar.to - bar.from > 86_400_000 : false;
  const fmtAt = (iso: string) => (multiDay ? fmtDateTime(iso) : fmtTime(iso));

  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold">Hoạt động của máy</div>
          <div className="text-xs text-muted">
            {bar ? (
              <>
                <span className="num">{multiDay ? fmtDateTime(new Date(bar.from).toISOString()) : hm(bar.from)}</span> →{' '}
                <span className="num">{multiDay ? fmtDateTime(new Date(bar.to).toISOString()) : hm(bar.to)}</span>
                {live && ' · tự cập nhật mỗi phút'}
              </>
            ) : (
              'Ứng dụng đang dùng, thời gian rảnh và sự kiện theo thời gian'
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="field h-8 w-auto max-w-[22rem] py-0 text-sm"
            aria-label="Khoảng thời gian"
            value={pick === 'today' ? 'today' : String(pick)}
            onChange={(e) => setPick(e.target.value === 'today' ? 'today' : Number(e.target.value))}
          >
            <option value="today">Hôm nay</option>
            {sessions.length > 0 && (
              <optgroup label="Buổi học của phòng">
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {sessionLabel(s)}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <Button
            size="sm"
            variant="ghost"
            icon={<RefreshCw className={cx('h-3.5 w-3.5', loading && 'animate-spin')} />}
            disabled={loading}
            onClick={() => void load()}
            aria-label="Tải lại dòng thời gian"
            title="Tải lại dòng thời gian"
          />
        </div>
      </div>

      {err && data && (
        <Callout tone="warn" icon={<AlertTriangle />} className="py-2 text-xs">
          Không làm mới được: {err}
        </Callout>
      )}

      {!data || !bar || !legend ? (
        err ? (
          <ErrorState title="Không tải được dòng thời gian" message={err} onRetry={() => void load()} />
        ) : (
          <Loading text="Đang tải dòng thời gian..." />
        )
      ) : (
        <>
          {/* Tóm tắt */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Trực tuyến" value={fmtDuration(data.summary.onlineSeconds)} icon={<Clock3 />} tone="ok" />
            <StatCard
              label="Rảnh"
              value={fmtDuration(data.summary.idleSeconds)}
              icon={<Coffee />}
              tone="muted"
              hint={data.summary.onlineSeconds > 0 ? `${Math.round((data.summary.idleSeconds / data.summary.onlineSeconds) * 100)}% thời gian trực tuyến` : undefined}
            />
            <StatCard label="Thiết bị USB" value={data.summary.usbCount} icon={<Usb />} tone={data.summary.usbCount ? 'warn' : 'muted'} hint="Số lần cắm thiết bị" />
            <StatCard label="Vi phạm" value={data.summary.violations} icon={<ShieldAlert />} tone={data.summary.violations ? 'crit' : 'muted'} hint="Vi phạm trong bài thi" />
          </div>
          {/* Ứng dụng dùng nhiều – 1 hàng ngang riêng để tên ứng dụng không bị cắt */}
          <div className="card flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <AppWindow className="h-4 w-4 text-accent" /> Ứng dụng dùng nhiều
            </span>
            {data.summary.topApps.length ? (
              data.summary.topApps.slice(0, 5).map((a) => (
                <span key={a.process} className="flex items-center gap-1.5 text-sm" title={a.process}>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: legend.colorOf(a.process) }} />
                  <span className="font-medium text-ink/90">{friendlyAppName(a.process)}</span>
                  <span className="num text-xs text-muted">{fmtDuration(a.seconds)}</span>
                </span>
              ))
            ) : (
              <span className="text-xs text-muted">Chưa có dữ liệu</span>
            )}
          </div>

          {/* Thanh thời gian */}
          <div className="rounded-xl border border-line bg-surface2/40 p-4">
            {bar.segments.length === 0 ? (
              <div className="py-4 text-center text-xs text-muted">Không có dữ liệu sử dụng ứng dụng trong khoảng này (máy tắt hoặc Agent cũ chưa gửi).</div>
            ) : null}
            <div className="relative h-8 overflow-hidden rounded-md border border-dashed border-line-strong/60" role="img" aria-label="Thanh sử dụng ứng dụng theo thời gian">
              {bar.segments.map((s, i) => {
                const box = segmentBox(s, bar);
                const name = s.kind === 'idle' ? 'Rảnh' : friendlyAppName(s.process);
                const dur = fmtDuration((s.end - s.start) / 1000);
                return (
                  <div
                    key={i}
                    className="absolute inset-y-0"
                    style={{
                      left: `${box.left}%`,
                      width: `${box.width}%`,
                      background: s.kind === 'idle' ? IDLE_COLOR : legend.colorOf(s.process ?? ''),
                      opacity: s.kind === 'idle' ? 0.45 : 0.9,
                    }}
                    title={`${name} · ${hm(s.start)}–${hm(s.end)} (${dur})${s.title ? `\n${s.title}` : ''}`}
                  />
                );
              })}
              {/* Sự kiện đáng chú ý (WARN / CRIT) – vạch đứng trên thanh */}
              {data.events
                .filter((e) => e.severity !== 'INFO')
                .map((e, i) => {
                  const t = parseTs(e.at);
                  if (!Number.isFinite(t) || t < bar.from || t > bar.to) return null;
                  const box = segmentBox({ start: t, end: t }, bar);
                  return (
                    <span
                      key={`m${i}`}
                      className={cx('absolute inset-y-0 w-0.5', e.severity === 'CRIT' ? 'bg-crit' : 'bg-warn')}
                      style={{ left: `${box.left}%` }}
                      title={`${hm(t)} · ${eventLabel(e.type)}${e.detail ? `: ${e.detail}` : ''}`}
                    />
                  );
                })}
            </div>
            {/* Trục thời gian */}
            <div className="relative mt-1 h-4 text-2xs text-muted">
              {ticks.map((t) => {
                const left = segmentBox({ start: t, end: t }, bar).left;
                return (
                  <span key={t} className="num absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${left}%` }}>
                    {hm(t)}
                  </span>
                );
              })}
            </div>
            {/* Chú thích */}
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
              {legend.items.map((l) => (
                <span key={l.key} className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: l.color, opacity: 0.9 }} />
                  <span className="text-ink/90">{l.name}</span>
                  <span className="num text-muted">{fmtDuration(l.seconds)}</span>
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: IDLE_COLOR, opacity: 0.45 }} />
                <span className="text-ink/90">Rảnh</span>
                <span className="num text-muted">{fmtDuration(legend.idleSeconds)}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-line-strong" />
                <span className="text-muted">Ngoại tuyến / không có dữ liệu</span>
              </span>
            </div>
          </div>

          {/* Sự kiện */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="text-sm font-semibold">Sự kiện</div>
              <span className="num text-xs text-muted">{events.length} sự kiện · mới nhất trước</span>
            </div>
            {events.length === 0 ? (
              <Empty compact icon={<History />} title="Chưa có sự kiện">
                Bật / tắt máy, rảnh, cắm USB, khóa, điều khiển, thi, giơ tay... trong khoảng này sẽ hiện ở đây.
              </Empty>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {events.slice(0, shown).map((e, i) => {
                  const tone = eventTone(e);
                  return (
                    <li key={i} className="flex items-start gap-3 px-3.5 py-2">
                      <span className={cx('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md [&>svg]:h-3.5 [&>svg]:w-3.5', TONE_SOFT[tone])}>
                        {EVENT_ICON[e.type as ActivityType] ?? <History />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cx('text-[13px] font-medium', tone === 'crit' || tone === 'warn' ? TONE_TEXT[tone] : 'text-ink')}>{eventLabel(e.type)}</span>
                        {e.detail && <span className="block break-words text-xs text-muted">{e.detail}</span>}
                      </span>
                      <span className="num shrink-0 pt-0.5 text-2xs text-muted">{fmtAt(e.at)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            {events.length > shown && (
              <div className="mt-2 text-center">
                <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + EVENTS_PAGE)}>
                  Xem thêm {Math.min(EVENTS_PAGE, events.length - shown)} sự kiện
                </Button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
