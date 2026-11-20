// Phiên Remote (xem màn hình 1 máy) dùng chung giữa RemoteDesktopModal và Student Showcase (v1.6 F1).
// Server ghi người xem theo clientId của app → 2 nơi trong cùng app cùng xem 1 máy là CÙNG 1 người xem:
// `remote/start` gọi lại vô hại (idempotent), nhưng `remote/stop` chỉ được gọi khi nơi cuối cùng thôi xem.

// remote/start và remote/stop của cùng 1 máy phải tới Server đúng thứ tự: đóng rồi mở lại nhanh
// (hoặc StrictMode mount 2 lần) mà stop đến sau start thì Server còn 0 người xem → Agent ngừng gửi hình.
const remoteQueue = new Map<number, Promise<unknown>>();
export function enqueueRemote<T>(id: number, fn: () => Promise<T>): Promise<T> {
  const prev = remoteQueue.get(id) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  remoteQueue.set(id, next);
  void next
    .finally(() => {
      if (remoteQueue.get(id) === next) remoteQueue.delete(id);
    })
    .catch(() => {});
  return next;
}

const holds = new Map<number, number>();

/**
 * Ghi nhận 1 nơi đang xem máy `id`. Trả về hàm nhả: true = nơi cuối cùng → người gọi phải gọi `remote/stop`.
 * Hàm nhả gọi nhiều lần chỉ có tác dụng lần đầu.
 */
export function holdRemote(id: number): () => boolean {
  holds.set(id, (holds.get(id) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return false;
    released = true;
    const n = (holds.get(id) ?? 1) - 1;
    if (n <= 0) {
      holds.delete(id);
      return true;
    }
    holds.set(id, n);
    return false;
  };
}

export const remoteHolders = (id: number) => holds.get(id) ?? 0;
