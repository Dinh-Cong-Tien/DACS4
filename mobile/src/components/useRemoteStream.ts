// Luồng hình Điều khiển từ xa cho điện thoại (docs/03 Mục 17.4 + bảng /app/remote/{id}/ack, /quality).
//
// Độ trễ thấp kiểu TeamViewer:
//  • Chỉ "ack" khung khi ảnh ĐÃ VẼ XONG lên màn hình (không phải lúc vừa nhận) → Server giữ tối đa 2 khung đang
//    trên đường, điện thoại chậm thì Server tự bỏ khung cũ thay vì dồn hàng → hình luôn là hình mới nhất.
//  • Mặc định chất lượng "Cân bằng" (1280×720, 15 fps) – màn hình điện thoại không cần 1920×1080, ảnh nhẹ hơn ~3 lần.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { RemoteFrame } from '../api/types';
import { useTopic } from '../lib/hooks';
import { jpegSize } from '../lib/remoteInput';
import { getItem, setItem } from '../lib/storage';

export type QualityMode = 'AUTO' | 'HIGH' | 'BALANCED' | 'LOW';
export const QUALITY_LABEL: Record<QualityMode, string> = { LOW: 'Nhẹ', BALANCED: 'Cân bằng', HIGH: 'Nét', AUTO: 'Tự động' };
export const NEXT_QUALITY: Record<QualityMode, QualityMode> = { BALANCED: 'LOW', LOW: 'HIGH', HIGH: 'AUTO', AUTO: 'BALANCED' };
const QUALITY_KEY = 'labmaster.remoteQuality';
/** Ảnh không báo vẽ xong (lỗi giải mã…) trong khoảng này → vẫn ack để luồng không đứng. */
const ACK_FALLBACK_MS = 400;

interface QualityEvent {
  type?: string;
  mode?: string;
  level?: number;
  rttMs?: number | null;
}

export function useRemoteStream(computerId: number, on: boolean) {
  const [frame, setFrame] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [fps, setFps] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [quality, setQualityState] = useState<QualityMode>('BALANCED');
  const st = useRef({ shown: 0, received: 0, pendingAck: 0, timer: null as ReturnType<typeof setTimeout> | null, quality: 'BALANCED' as QualityMode, size: null as { w: number; h: number } | null, last: '', lastSeq: -1 });

  useEffect(() => {
    void getItem(QUALITY_KEY).then((v) => {
      const s = st.current;
      if (v === 'AUTO' || v === 'HIGH' || v === 'BALANCED' || v === 'LOW') {
        s.quality = v;
        setQualityState(v);
      }
    });
  }, []);

  const ackAll = useCallback(() => {
    const s = st.current;
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
    if (s.pendingAck <= 0) return;
    s.pendingAck = 0;
    // v1.19: 1 ack kèm seq khung MỚI NHẤT → Server coi mọi khung cũ hơn là xong (thay vì N ack không seq)
    realtime.publish(`/app/remote/${computerId}/ack`, s.lastSeq >= 0 ? { seq: s.lastSeq } : {});
  }, [computerId]);

  /** Gọi khi ảnh khung hiện tại đã vẽ lên màn hình. */
  const onFrameShown = useCallback(() => {
    const s = st.current;
    s.shown++;
    ackAll();
  }, [ackAll]);

  useTopic<RemoteFrame>(on ? `/topic/remote/${computerId}` : null, (f) => {
    const s = st.current;
    s.received++;
    s.pendingAck++;
    if (typeof f.seq === 'number') s.lastSeq = f.seq;
    if (f.jpegBase64 === s.last) {
      // khung y hệt khung đang hiện (màn hình đứng yên) → ảnh không đổi, không có "vẽ xong" → ack ngay, không chờ
      s.shown++;
      ackAll();
      return;
    }
    s.last = f.jpegBase64;
    if (!s.timer) s.timer = setTimeout(ackAll, ACK_FALLBACK_MS);
    // kích thước màn hình máy trạm: khung đầu + mỗi 30 khung (đổi độ phân giải / mức chất lượng)
    if (!s.size || s.received % 30 === 0) {
      const sz = jpegSize(f.jpegBase64);
      if (sz && (sz.w !== s.size?.w || sz.h !== s.size?.h)) {
        s.size = sz;
        setSize(sz);
      }
    }
    setFrame(f.jpegBase64);
  });

  useTopic<QualityEvent>(on ? `/topic/remote/${computerId}/info` : null, (q) => {
    if (q.type === 'QUALITY') setRttMs(typeof q.rttMs === 'number' ? q.rttMs : null);
  });

  useEffect(() => {
    if (!on) return;
    const s = st.current;
    let alive = true;
    const start = () => {
      api
        .remoteStart(computerId)
        .then(() => {
          if (!alive) return;
          setErr(null);
          realtime.publish(`/app/remote/${computerId}/quality`, { mode: s.quality });
        })
        .catch((e) => alive && setErr(errorMessage(e)));
    };
    const off = realtime.onConnected(start);
    const t = setInterval(() => {
      setFps(s.shown);
      s.shown = 0;
    }, 1000);
    return () => {
      alive = false;
      off();
      clearInterval(t);
      if (s.timer) clearTimeout(s.timer);
      s.timer = null;
      s.pendingAck = 0;
      s.last = '';
      setFrame(null);
      void api.remoteStop(computerId).catch(() => undefined);
    };
  }, [on, computerId]);

  const setQuality = useCallback(
    (m: QualityMode) => {
      st.current.quality = m;
      setQualityState(m);
      void setItem(QUALITY_KEY, m);
      realtime.publish(`/app/remote/${computerId}/quality`, { mode: m });
    },
    [computerId],
  );

  return { frame, size, fps, err, rttMs, quality, setQuality, onFrameShown };
}
