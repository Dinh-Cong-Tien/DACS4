// v1.12 (docs/03 Mục 17.3, docs/06 Mục 10): tab "Thiết bị USB" của trang Cảnh báo – cắm / rút thiết bị USB của phòng,
// mới nhất trước, cập nhật trực tiếp qua /topic/computers/events (type USB).
import { AlertTriangle, RefreshCw, Usb } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { UsbEventRow } from '../api/types';
import { onComputerEvent } from '../lib/computerEvents';
import { fmtDateTime } from '../lib/format';
import { createLatest } from '../lib/latest';
import { applyUsbRow, usbClassLabel, usbDeviceName } from '../lib/usb';
import { useComputers } from '../store/computerStore';
import { Badge, Button, Callout, Empty, ErrorState, Loading, cx, type Tone } from './ui';

const LIMIT = 100;
const SEVERITY: Record<string, { label: string; tone: Tone }> = {
  INFO: { label: 'Thông thường', tone: 'muted' },
  WARN: { label: 'Cần chú ý', tone: 'warn' },
  CRIT: { label: 'Nghiêm trọng', tone: 'crit' },
};

export function UsbEventsPanel() {
  const rooms = useComputers((s) => s.rooms);
  const currentRoom = useComputers((s) => s.roomId);
  const [roomId, setRoomId] = useState<number | null>(currentRoom);
  useEffect(() => {
    setRoomId((r) => (r != null && rooms.some((x) => x.id === r) ? r : currentRoom ?? rooms[0]?.id ?? null));
  }, [rooms, currentRoom]);

  const [rows, setRows] = useState<UsbEventRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const latest = useMemo(createLatest, []);
  useEffect(() => latest.cancel, [latest]);

  const load = useCallback(() => {
    if (roomId == null) return Promise.resolve(false);
    setLoading(true);
    return latest.run(
      () => api.usbEvents(roomId, LIMIT),
      (l) => {
        setRows(l);
        setError(null);
        setLoading(false);
      },
      (e) => {
        setError(errorMessage(e));
        setLoading(false);
      },
    );
  }, [roomId, latest]);

  useEffect(() => {
    setRows(null);
    setError(null);
    const off = realtime.onConnected(() => void load());
    if (!realtime.isConnected) void load();
    return off;
  }, [load]);

  // Sự kiện mới (mọi mức, cả rút ra) của phòng đang xem → thêm đầu bảng.
  useEffect(() => {
    if (roomId == null) return;
    return onComputerEvent((e) => {
      if (e.type !== 'USB') return;
      const row: UsbEventRow & { roomId: number | null } = {
        computerId: e.computerId,
        computerName: e.computerName,
        action: e.action,
        deviceClass: e.deviceClass,
        name: e.name,
        severity: e.severity,
        at: e.at,
        roomId: e.roomId,
      };
      setRows((l) => (l ? applyUsbRow(l, row, roomId, LIMIT) : l));
    });
  }, [roomId]);

  if (roomId == null) {
    return (
      <div className="card">
        <Empty icon={<Usb />} title="Chưa có phòng máy">
          Chọn hoặc được phân công một phòng máy để xem thiết bị USB.
        </Empty>
      </div>
    );
  }

  return (
    <div className="card min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
        {rooms.length > 1 && (
          <select className="field h-8 w-auto py-0 text-sm" aria-label="Phòng máy" value={roomId} onChange={(e) => setRoomId(Number(e.target.value))}>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.roomName}
              </option>
            ))}
          </select>
        )}
        <span className="text-xs text-muted">
          Cắm / rút thiết bị USB trên các máy của phòng{rows ? ` · ${rows.length}${rows.length >= LIMIT ? ` (${LIMIT} gần nhất)` : ''} sự kiện` : ''}. Bàn phím / chuột ở mức thông thường; ổ USB, điện thoại,
          Bluetooth cần chú ý; card mạng USB nghiêm trọng.
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          icon={<RefreshCw className={cx('h-3.5 w-3.5', loading && 'animate-spin')} />}
          disabled={loading}
          onClick={() => void load()}
        >
          Làm mới
        </Button>
      </div>
      {error && rows && (
        <Callout tone="warn" icon={<AlertTriangle />} className="m-4 mb-0 py-2 text-xs">
          Không làm mới được: {error}
        </Callout>
      )}
      {!rows ? (
        error ? (
          <ErrorState title="Không tải được sự kiện USB" message={error} onRetry={() => void load()} />
        ) : (
          <Loading text="Đang tải sự kiện USB..." />
        )
      ) : !rows.length ? (
        <Empty icon={<Usb />} title="Chưa có thiết bị USB nào được cắm">
          Sự kiện cắm / rút thiết bị trên máy trạm (giữ 30 ngày) sẽ hiện ở đây và trong chuông thông báo.
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2 font-medium">Thời gian</th>
                <th className="px-4 py-2 font-medium">Máy</th>
                <th className="px-4 py-2 font-medium">Thao tác</th>
                <th className="px-4 py-2 font-medium">Loại thiết bị</th>
                <th className="px-4 py-2 font-medium">Tên thiết bị</th>
                <th className="px-4 py-2 font-medium">Mức</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r, i) => {
                const sev = SEVERITY[r.severity] ?? SEVERITY.INFO;
                return (
                  <tr key={`${r.computerId}:${r.at}:${r.action}:${i}`} className="hover:bg-surface2/50">
                    <td className="num whitespace-nowrap px-4 py-2 text-xs text-muted">{fmtDateTime(r.at)}</td>
                    <td className="px-4 py-2">
                      <Link to={`/computers/${r.computerId}`} className="font-mono text-[13px] hover:text-accent hover:underline">
                        {r.computerName}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-[13px]">{r.action === 'REMOVE' ? 'Rút ra' : 'Cắm vào'}</td>
                    <td className="px-4 py-2 text-[13px] first-letter:uppercase">{usbClassLabel(r.deviceClass)}</td>
                    <td className="max-w-[22rem] truncate px-4 py-2 text-[13px]" title={r.name ?? undefined}>
                      {usbDeviceName(r.name) || <span className="text-muted">—</span>}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={sev.tone} size="sm">
                        {sev.label}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
