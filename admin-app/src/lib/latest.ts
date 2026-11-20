// Chống "phản hồi cũ ghi đè phản hồi mới" khi người dùng đổi bộ lọc / khoảng thời gian liên tục:
// mỗi lần gọi `run` cấp 1 số thứ tự; chỉ kết quả của lần gọi MỚI NHẤT được trả về `apply`.

export interface Latest {
  /**
   * Chạy `task`; nếu trong lúc chờ đã có lần gọi khác (hoặc `cancel()`), kết quả / lỗi bị bỏ qua.
   * Trả về true nếu kết quả được áp dụng.
   */
  run<T>(task: () => Promise<T>, apply: (v: T) => void, onError?: (e: unknown) => void): Promise<boolean>;
  /** Bỏ mọi request đang chờ (vd. unmount). */
  cancel(): void;
}

export function createLatest(): Latest {
  let seq = 0;
  return {
    async run(task, apply, onError) {
      const my = ++seq;
      try {
        const v = await task();
        if (my !== seq) return false;
        apply(v);
        return true;
      } catch (e) {
        if (my !== seq) return false;
        onError?.(e);
        return false;
      }
    },
    cancel() {
      seq++;
    },
  };
}
