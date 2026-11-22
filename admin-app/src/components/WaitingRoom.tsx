// v1.8 (docs/03 Mục 14.3–14.4): mã phòng của buổi đang mở + phòng chờ (Cho vào / Từ chối) trên banner buổi ở trang Giám sát.
// Danh sách người vào sống trong roomExtrasStore (REST lần đầu + /topic/rooms/{id}/participants).
import { Clock, Expand, KeyRound, LogOut, RefreshCw, UserCheck, UserRoundX, Users } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { ClassSession, Participant } from '../api/types';
import { fmtTime } from '../lib/format';
import { formatRoomCode, participantCounts, participantTags, splitParticipants } from '../lib/roster';
import { applySessionEvent, setParticipants, useRoomExtras } from '../store/roomExtrasStore';
import { useTerms } from '../store/termsStore';
import { CopyButton } from './CopyButton';
import { Badge, Button, ConfirmDialog, Empty, Modal, Tabs, cx, toast } from './ui';

/** Đổi mã phòng (mã cũ hết dùng ngay; người đã vào không bị ảnh hưởng). */
async function rotateRoomCode(roomId: number, session: ClassSession) {
  try {
    const s = await api.rotateRoomCode(session.id);
    const st = useRoomExtras.getState();
    applySessionEvent(roomId, { active: true, session: s, presentCount: st.presentCount, totalComputers: st.totalComputers ?? undefined });
    toast('success', 'Đã đổi mã phòng', `Mã mới: ${formatRoomCode(s.roomCode)} – mã cũ không còn dùng được.`);
    return true;
  } catch (e) {
    toast('error', 'Không đổi được mã phòng', errorMessage(e));
    return false;
  }
}

/** Mã phòng cỡ lớn để chiếu lên màn hình cho cả lớp nhìn. */
function RoomCodeDisplay({ open, onClose, session, roomId }: { open: boolean; onClose: () => void; session: ClassSession; roomId: number }) {
  const tm = useTerms();
  const [busy, setBusy] = useState(false);
  const code = formatRoomCode(session.roomCode);
  return (
    <Modal open={open} onClose={onClose} title="Mã phòng" subtitle={session.title} icon={<KeyRound />} width="max-w-xl">
      <div className="py-4 text-center">
        <div className="selectable font-mono text-6xl font-semibold tracking-[0.18em] text-ink sm:text-7xl" aria-label={`Mã phòng ${code.split('').join(' ')}`}>
          {code || '—'}
        </div>
        <p className="mx-auto mt-5 max-w-md text-sm leading-relaxed text-muted">
          {tm.User} chưa có trong danh sách lớp: mở cửa sổ <b className="text-ink">Vào buổi</b> trên máy trạm, chọn <b className="text-ink">Vào bằng mã phòng</b>, nhập
          mã này cùng {tm.userCode} và họ tên, rồi chờ được cho vào. Mã hết hạn khi {tm.session} kết thúc.
        </p>
      </div>
      <div className="flex items-center justify-center gap-2 border-t border-line pt-3">
        <Button
          size="sm"
          icon={<RefreshCw className="h-3.5 w-3.5" />}
          loading={busy}
          title="Sinh mã phòng mới – mã cũ hết dùng ngay"
          onClick={async () => {
            setBusy(true);
            await rotateRoomCode(roomId, session);
            setBusy(false);
          }}
        >
          Đổi mã
        </Button>
      </div>
    </Modal>
  );
}

/** Ô mã phòng trên banner: mã · sao chép · phóng to · đổi mã. */
export function RoomCodeChip({ session, roomId }: { session: ClassSession; roomId: number }) {
  const tm = useTerms();
  const [rotating, setRotating] = useState(false);
  const [big, setBig] = useState(false);
  const code = formatRoomCode(session.roomCode);
  if (!code) return null;
  return (
    <>
      <span className="inline-flex items-center gap-1 rounded-lg border border-line-strong/70 bg-surface py-0.5 pl-2.5 pr-1">
        <span className="text-xs text-muted">Mã phòng</span>
        <button
          type="button"
          onClick={() => setBig(true)}
          className="selectable rounded px-1 font-mono text-[15px] font-semibold tracking-[0.12em] text-ink hover:text-accent"
          title={`Hiển thị mã phòng cỡ lớn để chiếu cho ${tm.user}`}
        >
          {code}
        </button>
        <CopyButton text={code} label="Sao chép mã phòng" size="sm" />
        <button
          type="button"
          onClick={() => setBig(true)}
          className="grid h-6 w-6 place-items-center rounded-md text-muted transition hover:bg-surface3 hover:text-ink"
          title="Hiển thị cỡ lớn"
          aria-label="Hiển thị mã phòng cỡ lớn"
        >
          <Expand className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={rotating}
          onClick={async () => {
            setRotating(true);
            await rotateRoomCode(roomId, session);
            setRotating(false);
          }}
          className="h-6 rounded-md px-1.5 text-xs font-medium text-muted transition hover:bg-surface3 hover:text-ink disabled:opacity-50"
          title="Sinh mã phòng mới – mã cũ hết dùng ngay, người đã vào không bị ảnh hưởng"
        >
          {rotating ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : 'Đổi mã'}
        </button>
      </span>
      <RoomCodeDisplay open={big} onClose={() => setBig(false)} session={session} roomId={roomId} />
    </>
  );
}

type Tab = 'pending' | 'admitted' | 'rejected';

function PersonCell({ p }: { p: Participant }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-sm font-medium text-ink">{p.fullName}</div>
      <div className="font-mono text-2xs text-muted">{p.studentCode}</div>
    </div>
  );
}

function Tags({ p }: { p: Participant }) {
  return (
    <span className="flex flex-wrap gap-1">
      {participantTags(p).map((t) => (
        <Badge key={t.label} tone={t.tone} size="sm" title={t.title}>
          {t.label}
        </Badge>
      ))}
    </span>
  );
}

/** Hộp thoại phòng chờ: danh sách chờ duyệt, đã vào, bị từ chối. */
export function WaitingRoomModal({ open, onClose, roomId, session }: { open: boolean; onClose: () => void; roomId: number; session: ClassSession }) {
  const tm = useTerms();
  const list = useRoomExtras((s) => s.participants);
  const [tab, setTab] = useState<Tab>('pending');
  const [busy, setBusy] = useState<Record<number, boolean>>({});
  const [bulk, setBulk] = useState(false);
  const [kick, setKick] = useState<Participant | null>(null);
  const groups = splitParticipants(list ?? []);
  const counts = participantCounts(list, session);
  const roster = session.rosterCount ?? 0;

  const act = async (p: Participant, admit: boolean, quiet = false) => {
    setBusy((b) => ({ ...b, [p.id]: true }));
    try {
      const l = admit ? await api.admitParticipant(session.id, p.id) : await api.rejectParticipant(session.id, p.id);
      setParticipants(roomId, session.id, l);
      if (!quiet) toast('success', admit ? 'Đã cho vào' : p.status === 'ADMITTED' ? 'Đã mời ra' : 'Đã từ chối', `${p.studentCode} · ${p.fullName}${p.computerName ? ` · ${p.computerName}` : ''}`);
      return true;
    } catch (e) {
      toast('error', admit ? 'Không cho vào được' : 'Không từ chối được', `${p.fullName}: ${errorMessage(e)}`);
      return false;
    } finally {
      setBusy((b) => ({ ...b, [p.id]: false }));
    }
  };
  const admitAll = async () => {
    setBulk(true);
    let ok = 0;
    for (const p of groups.pending) if (await act(p, true, true)) ok++;
    setBulk(false);
    if (ok) toast('success', `Đã cho vào ${ok} người`, groups.pending.length > ok ? `${groups.pending.length - ok} người chưa cho vào được.` : undefined);
  };

  const rows = tab === 'pending' ? groups.pending : tab === 'admitted' ? groups.admitted : groups.rejected;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Phòng chờ"
      subtitle={
        <>
          {session.title}
          {session.className ? ` · Lớp ${session.className}` : ''} · Đã vào <span className="num">{counts.admitted}</span>
          {roster ? <span className="num">/{roster}</span> : null}
        </>
      }
      icon={<Users />}
      width="max-w-3xl"
      bodyClassName="p-0"
    >
      <div className="flex items-center gap-2 pr-4">
        <Tabs
          className="flex-1 px-3"
          value={tab}
          onChange={setTab}
          items={[
            { key: 'pending', label: 'Đang chờ', icon: <Clock />, count: groups.pending.length, tone: 'warn' },
            { key: 'admitted', label: 'Đã vào', icon: <UserCheck />, count: groups.admitted.length },
            { key: 'rejected', label: 'Bị từ chối', icon: <UserRoundX />, count: groups.rejected.length },
          ]}
        />
        {tab === 'pending' && groups.pending.length > 1 && (
          <Button size="sm" variant="soft" loading={bulk} onClick={() => void admitAll()} title="Cho tất cả người đang chờ vào buổi">
            Cho vào tất cả
          </Button>
        )}
      </div>
      {list == null ? (
        <Empty compact icon={<Users />} title="Chưa tải được danh sách">
          Danh sách người vào {tm.session} sẽ hiện khi kết nối tới máy chủ.
        </Empty>
      ) : !rows.length ? (
        tab === 'pending' ? (
          <Empty compact icon={<Clock />} title="Không có ai đang chờ">
            {session.classId
              ? `Người có trong danh sách lớp đăng nhập bằng ${tm.userCode} + PIN sẽ vào thẳng. Người ngoài danh sách hoặc vào bằng mã phòng sẽ hiện ở đây để bạn duyệt.`
              : `${tm.Session} không gắn lớp nên mọi người vào đều chờ duyệt ở đây.`}
          </Empty>
        ) : tab === 'admitted' ? (
          <Empty compact icon={<UserCheck />} title={`Chưa có ai vào ${tm.session}`} />
        ) : (
          <Empty compact icon={<UserRoundX />} title="Không có ai bị từ chối" />
        )
      ) : (
        <div className="max-h-[56vh] overflow-auto">
          <table className="table-base min-w-[700px]">
            <thead>
              <tr>
                <th>{tm.User}</th>
                <th>Máy</th>
                <th>Xác thực</th>
                <th>{tab === 'admitted' ? 'Vào lúc' : 'Xin vào lúc'}</th>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="max-w-[240px]">
                    <PersonCell p={p} />
                  </td>
                  <td className="whitespace-nowrap text-sm">
                    {p.computerName ?? <span className="text-muted">—</span>}
                    {p.leftAt && <div className="text-2xs text-muted">đã rời lúc {fmtTime(p.leftAt)}</div>}
                  </td>
                  <td>
                    <Tags p={p} />
                  </td>
                  <td className="num whitespace-nowrap text-sm">
                    {fmtTime(tab === 'admitted' ? p.admittedAt ?? p.joinedAt : p.joinedAt)}
                    {tab === 'admitted' && (
                      <div className="text-2xs text-muted">{p.decidedBy ? `duyệt bởi ${p.decidedBy}` : 'vào thẳng'}</div>
                    )}
                  </td>
                  <td className="text-right">
                    <div className="inline-flex gap-1">
                      {tab !== 'admitted' && (
                        <Button size="sm" variant="success" icon={<UserCheck className="h-3.5 w-3.5" />} loading={busy[p.id]} disabled={bulk} onClick={() => void act(p, true)}>
                          Cho vào
                        </Button>
                      )}
                      {tab === 'pending' && (
                        <Button size="sm" variant="danger-outline" disabled={busy[p.id] || bulk} onClick={() => void act(p, false)}>
                          Từ chối
                        </Button>
                      )}
                      {tab === 'admitted' && !p.leftAt && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-crit hover:bg-crit/10 hover:text-crit"
                          icon={<LogOut className="h-3.5 w-3.5" />}
                          loading={busy[p.id]}
                          onClick={() => setKick(p)}
                        >
                          Mời ra
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={!!kick}
        danger
        title="Mời ra khỏi buổi?"
        confirmText="Mời ra"
        loading={kick ? busy[kick.id] : false}
        onCancel={() => setKick(null)}
        onConfirm={async () => {
          if (kick && (await act(kick, false))) setKick(null);
        }}
      >
        <b>{kick?.fullName}</b> ({kick?.studentCode}) sẽ chuyển sang trạng thái bị từ chối; máy {kick?.computerName ?? ''} nhận thông báo ngay. Bạn có thể cho vào lại ở
        tab “Bị từ chối”.
      </ConfirmDialog>
    </Modal>
  );
}

/** Nút "Phòng chờ (n)" + số người đã vào trên banner buổi. */
export function WaitingRoomButton({ session, roomId }: { session: ClassSession; roomId: number }) {
  const tm = useTerms();
  const list = useRoomExtras((s) => s.participants);
  const [open, setOpen] = useState(false);
  const { admitted, pending } = participantCounts(list, session);
  const roster = session.rosterCount ?? 0;
  return (
    <>
      <span className="text-xs text-ink/85" title={roster ? `Số người đang trong ${tm.session} / số người trong danh sách lớp` : `Số người đang trong ${tm.session}`}>
        Đã vào <b className="num">{admitted}</b>
        {roster ? (
          <>
            /<span className="num">{roster}</span>
          </>
        ) : null}
      </span>
      <Button
        size="sm"
        variant={pending ? 'soft' : 'outline'}
        icon={<Users className="h-3.5 w-3.5" />}
        onClick={() => setOpen(true)}
        className={cx(pending > 0 && 'border-warn/40 bg-warn/[0.08] text-warn hover:bg-warn/[0.14]')}
        title={pending ? `${pending} người đang chờ bạn cho vào` : 'Xem người đã vào và phòng chờ'}
      >
        Phòng chờ{pending ? <span className="num">({pending})</span> : null}
      </Button>
      <WaitingRoomModal open={open} onClose={() => setOpen(false)} roomId={roomId} session={session} />
    </>
  );
}
