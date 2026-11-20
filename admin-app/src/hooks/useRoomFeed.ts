import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { AlertEvent, ExamStatusEvent, ExamSummary, MetricsEvent, StatusEvent } from '../api/types';
import { onStatusChange, queueMetrics, queueStatus, recordStatusEvents, useComputers } from '../store/computerStore';
import { useAlerts } from '../store/alertStore';

/** Lưới máy: tải REST + cập nhật từ /topic/computers/* ; gọi lại REST mỗi lần kết nối lại. */
export function useRoomFeed(roomId: number | null) {
  useEffect(() => {
    const u1 = realtime.subscribe('/topic/computers/status', (e: StatusEvent) => queueStatus(e));
    const u2 = realtime.subscribe('/topic/computers/metrics', (e: MetricsEvent) => queueMetrics(e));
    return () => {
      u1();
      u2();
    };
  }, []);

  useEffect(() => {
    if (roomId == null) return;
    useComputers.getState().setRoom(roomId);
    let cancelled = false;
    const load = async () => {
      // Sự kiện STOMP đến trong lúc chờ REST có thể mới hơn snapshot → ghi lại và áp lại sau snapshot.
      const stopRecording = recordStatusEvents();
      try {
        const list = await api.computers(roomId);
        const replay = stopRecording();
        if (!cancelled) useComputers.getState().setComputers(roomId, list, replay);
      } catch (e) {
        stopRecording();
        if (!cancelled) useComputers.getState().setLoadError(errorMessage(e));
      }
    };
    const off = realtime.onConnected(load);
    if (!realtime.isConnected) void load();
    return () => {
      cancelled = true;
      off();
    };
  }, [roomId]);
}

// ---------------- Theo dõi ca thi đang diễn ra của phòng (còi báo động ở mọi trang) ----------------

interface ExamWatch {
  exam: ExamSummary | null;
  refresh: () => void;
}
export const useExamWatch = create<ExamWatch>(() => ({ exam: null, refresh: () => {} }));

export function useExamWatcher(roomId: number | null) {
  useEffect(() => {
    if (roomId == null) return;
    let cancelled = false;
    let watching: number | null = null;
    let unsubs: (() => void)[] = [];

    const unwatch = () => {
      unsubs.forEach((u) => u());
      unsubs = [];
      watching = null;
    };

    const watch = (exam: ExamSummary) => {
      if (watching === exam.id) return;
      unwatch();
      watching = exam.id;
      unsubs.push(realtime.subscribe(`/topic/exams/${exam.id}/alerts`, (a: AlertEvent) => useAlerts.getState().push(a)));
      unsubs.push(
        realtime.subscribe(`/topic/exams/${exam.id}/status`, (s: ExamStatusEvent) => {
          if (s.status === 'FINISHED') {
            seq++; // vô hiệu hóa request đang chạy
            unwatch();
            useExamWatch.setState({ exam: null });
          } else {
            useExamWatch.setState((st) => (st.exam ? { exam: { ...st.exam, status: s.status } } : st));
          }
        }),
      );
    };

    // Bắt đầu ca thi → ~40 sự kiện IN_EXAM trong 1 khung hình: chỉ cho 1 request chạy, gộp phần còn lại.
    // seq: kết quả của request gửi trước khi nhận FINISHED bị bỏ (không theo dõi lại ca đã kết thúc).
    let inFlight = false;
    let rerun = false;
    let seq = 0;
    const refresh = async () => {
      if (inFlight) {
        rerun = true;
        return;
      }
      inFlight = true;
      const mySeq = ++seq;
      try {
        const list = await api.exams(roomId, ['ACTIVE', 'ENDING']);
        if (cancelled || mySeq !== seq) return;
        const exam = list[0] ?? null;
        useExamWatch.setState({ exam });
        if (exam) watch(exam);
        else unwatch();
      } catch {
        /* sẽ thử lại khi kết nối lại */
      } finally {
        inFlight = false;
        if (rerun && !cancelled) {
          rerun = false;
          void refresh();
        }
      }
    };
    useExamWatch.setState({ exam: null, refresh });

    const offConn = realtime.onConnected(refresh);
    // Ca do giáo viên khác bắt đầu: có máy chuyển IN_EXAM mà chưa theo dõi ca nào → gọi lại GET.
    const offStatus = onStatusChange((e) => {
      if (e.roomId === roomId && e.status === 'IN_EXAM' && watching == null) void refresh();
    });

    return () => {
      cancelled = true;
      offConn();
      offStatus();
      unwatch();
      useExamWatch.setState({ exam: null, refresh: () => {} });
    };
  }, [roomId]);
}
