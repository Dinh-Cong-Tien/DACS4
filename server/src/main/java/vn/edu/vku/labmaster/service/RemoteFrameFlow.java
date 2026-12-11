package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Component;

import java.util.ArrayDeque;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * v1.8.7 – độ trễ Điều khiển từ xa (docs/03 Mục 7.1). Trước đây mọi khung SCREEN_FRAME đều được đẩy vào hàng đợi
 * WebSocket của Admin (tới 4 MB / phiên): Wi-Fi chậm hơn luồng hình → khung xếp hàng → màn hình trễ vài trăm ms tới vài
 * giây. Giờ Admin báo "đã nhận" mỗi khung ({@code /app/remote/{id}/ack}); mỗi máy chỉ được tối đa {@link #window} khung
 * đang trên đường, khung đến lúc đầy bị BỎ (Admin luôn thấy hình mới nhất – mạng chậm thì giảm fps, không trễ).
 * <ul>
 *   <li>Admin cũ không gửi ack → không bao giờ bật kiểm soát (hành vi như trước).</li>
 *   <li>Không có ack quá {@link #STALE_MS} (ack bị mất, Admin vừa kết nối lại) → mở lại, không để hình đứng.</li>
 * </ul>
 * v1.18 (ADR-021): đo RTT Server → Admin → ack (hàng đợi FIFO thời điểm forward, chỉ khi đã có ack); cửa sổ in-flight
 * theo tích băng thông × độ trễ ĐO ĐƯỢC {@code clamp(1 + ceil(deliveredFps × minRtt20s / 1000 − 0.25), 2, 4)} – LAN vẫn 2
 * như cũ; VPN 150 ms đủ băng thông → tự nới 3 → 4 (vẫn ~13–20 fps); mạng chậm băng thông (minRtt chứa thời gian truyền 1
 * khung, deliveredFps × minRtt ≈ 1) → giữ 2, không xếp hàng thêm khung (lỗi d17 khi dùng fps mục tiêu 20 thay vì fps đo);
 * thống kê theo cửa sổ (đọc rồi xóa) cho {@link RemoteQualityController}.
 * <p>
 * v1.19 – ack theo {@code seq}: khung gửi Admin đã có {@code seq}; client mới trả {@code {"seq":n}} → khớp ĐÚNG khung đó
 * trong hàng đợi (bỏ luôn các khung cũ hơn chưa ack – client đã bỏ qua). Ack không khớp khung nào (ack trễ của khung đã
 * bị xóa khi "mở lại" sau {@link #STALE_MS}, hoặc ack thứ 2 của CÙNG khung từ người xem thứ hai) → bỏ qua: không trừ
 * {@code inFlight}, không cho mẫu RTT. Trước đây ack FIFO không seq làm (1) ack trễ sau khi mở lại "ăn" mốc thời gian của
 * khung MỚI → RTT ≈ 50 ms giả vào minRtt 20 s → q = avgRtt − minRtt lớn → hạ chất lượng oan; (2) 2 người xem cùng máy
 * → mỗi khung 2 ack → inFlight luôn về 0, cửa sổ vô tác dụng. Ack không seq (Admin cũ) giữ nguyên cách FIFO cũ.
 */
@Component
public class RemoteFrameFlow {

    /** Cửa sổ mặc định / tối thiểu (chưa có mẫu RTT, LAN). */
    public static final int MAX_IN_FLIGHT = 2;
    /** v1.18: cửa sổ tối đa khi độ trễ nền cao (VPN). */
    public static final int MAX_WINDOW = 4;
    public static final long STALE_MS = 1000;
    /** v1.18: minRtt lấy trong ~20 s gần nhất (4 ngăn × 5 s). */
    public static final long MIN_RTT_SPAN_MS = 20_000;
    static final int RTT_BUCKETS = 4;
    static final long RTT_BUCKET_MS = MIN_RTT_SPAN_MS / RTT_BUCKETS;
    /** Chặn hàng đợi thời điểm nếu ack bất thường (không bao giờ đạt khi cửa sổ ≤ 4, chỉ phòng thủ). */
    static final int MAX_PENDING = 64;
    /** v1.18: tốc độ khung tới nơi = số ack trong {@value #RATE_SPAN_MS} ms gần nhất (vòng {@value #ACK_RING} mốc). */
    static final long RATE_SPAN_MS = 2000;
    static final int ACK_RING = 48;

    /** v1.18: thống kê 1 cửa sổ đánh giá. rttMin = -1 khi không có mẫu; minRtt20s = -1 khi chưa có mẫu nào trong 20 s. */
    public record WindowStats(long forwarded, long dropped, long bytesForwarded, long rttSum, int rttCount, long rttMin,
                              long minRtt20s, int window) {
        public boolean hasRtt() {
            return rttCount > 0;
        }

        public double avgRtt() {
            return rttCount == 0 ? 0 : (double) rttSum / rttCount;
        }
    }

    private static final class State {
        boolean ackMode;
        int inFlight;
        long lastProgressMs;
        long dropped;
        // v1.18
        int untimed;                                           // khung đi trước ack đầu tiên (không có thời điểm)
        final ArrayDeque<long[]> pending = new ArrayDeque<>(); // {thời điểm forward, số byte, seq (-1 = không có)}
        final long[] bucketStart = new long[RTT_BUCKETS];
        final long[] bucketMin = new long[RTT_BUCKETS];
        long wForwarded, wDropped, wBytes, wRttSum, wRttMin = -1;
        int wRttCount;
        final long[] ackTimes = new long[ACK_RING];            // mốc ack gần nhất (vòng)
        int ackHead, ackCount;

        State() {
            java.util.Arrays.fill(bucketStart, Long.MIN_VALUE);
        }
    }

    private final ConcurrentHashMap<Integer, State> states = new ConcurrentHashMap<>();
    private final LongSupplier clock;

    public RemoteFrameFlow() {
        this(System::currentTimeMillis);
    }

    RemoteFrameFlow(LongSupplier clock) {
        this.clock = clock;
    }

    /** Khung mới của máy {@code computerId}: true = gửi, false = bỏ (đường còn đủ {@link #window} khung chưa tới). */
    public boolean tryForward(Integer computerId) {
        return tryForward(computerId, 0);
    }

    /** v1.18: như {@link #tryForward(Integer)} kèm số byte khung (thống kê KB/s). */
    public boolean tryForward(Integer computerId, int bytes) {
        return tryForward(computerId, bytes, -1);
    }

    /** v1.19: như trên, kèm {@code seq} của khung (để ack khớp đúng khung – xem đầu lớp). */
    public boolean tryForward(Integer computerId, int bytes, long seq) {
        State s = states.computeIfAbsent(computerId, k -> new State());
        synchronized (s) {
            long now = clock.getAsLong();
            if (!s.ackMode) {
                // Chưa có ack nào: vẫn gửi mọi khung (Admin cũ) nhưng PHẢI đếm – nếu không, các khung lọt đi trước ack đầu
                // tiên sẽ "trả chỗ" khi được ack → đường luôn dư thêm vài khung → trễ cố định (lỗi phát hiện 28/11)
                s.inFlight++;
                s.lastProgressMs = now;
                // v1.19: nhớ cả khung trước ack đầu tiên (có seq → ack đầu tiên khớp được đúng khung, cho mẫu RTT thật)
                if (s.pending.size() >= MAX_PENDING) s.pending.pollFirst();
                s.pending.addLast(new long[]{now, bytes, seq});
                countForward(s, bytes);
                return true;
            }
            if (s.inFlight >= window(s, now)) {
                if (now - s.lastProgressMs < STALE_MS) {
                    s.dropped++;
                    s.wDropped++;
                    return false;
                }
                s.inFlight = 0; // ack bị mất / Admin kết nối lại → không để hình đứng
                s.untimed = 0;
                s.pending.clear();
            }
            s.inFlight++;
            s.lastProgressMs = now;
            if (s.pending.size() >= MAX_PENDING) s.pending.pollFirst();
            s.pending.addLast(new long[]{now, bytes, seq});
            countForward(s, bytes);
            return true;
        }
    }

    private static void countForward(State s, int bytes) {
        s.wForwarded++;
        s.wBytes += Math.max(0, bytes);
    }

    /** Admin đã nhận 1 khung của máy này (bật kiểm soát ở lần ack đầu tiên). */
    public void ack(Integer computerId) {
        ack(computerId, -1);
    }

    /**
     * v1.19: ack của khung {@code seq} (&lt; 0 = client cũ không gửi seq → FIFO như trước). O(số khung chờ ≤ 64).
     */
    public void ack(Integer computerId, long seq) {
        State s = states.computeIfAbsent(computerId, k -> new State());
        synchronized (s) {
            long now = clock.getAsLong();
            if (seq >= 0) {
                ackBySeq(s, seq, now);
                return;
            }
            if (!s.ackMode) {
                s.ackMode = true;
                s.untimed = s.inFlight; // các khung này không có thời điểm forward → không cho mẫu RTT
                s.pending.clear();      // (mốc của chúng có thể đã cũ – không dùng cho FIFO)
            }
            if (s.inFlight > 0) {
                s.inFlight--;
                s.ackTimes[s.ackHead] = now;
                s.ackHead = (s.ackHead + 1) % ACK_RING;
                if (s.ackCount < ACK_RING) s.ackCount++;
                if (s.untimed > 0) {
                    s.untimed--;
                } else {
                    long[] p = s.pending.pollFirst();
                    if (p != null) addRtt(s, Math.max(0, now - p[0]), now);
                }
            }
            s.lastProgressMs = now;
        }
    }

    private static void ackBySeq(State s, long seq, long now) {
        if (!s.ackMode) {
            s.ackMode = true;
            s.untimed = 0;
            s.inFlight = s.pending.size(); // đồng bộ: mọi khung đang chờ đều có mốc + seq
        }
        long[] hit = null;
        for (long[] p : s.pending) {
            if (p[2] == seq) {
                hit = p;
                break;
            }
        }
        if (hit == null) return; // ack trễ của khung đã bị xóa khi mở lại / ack trùng của người xem thứ hai → bỏ qua
        int removed = 0;
        while (!s.pending.isEmpty()) {
            long[] p = s.pending.pollFirst();
            removed++;
            if (p == hit) break; // các khung cũ hơn chưa ack: client đã bỏ qua → coi như đã xong (không mẫu RTT)
        }
        s.inFlight = Math.max(0, s.inFlight - removed);
        s.ackTimes[s.ackHead] = now;
        s.ackHead = (s.ackHead + 1) % ACK_RING;
        if (s.ackCount < ACK_RING) s.ackCount++;
        addRtt(s, Math.max(0, now - hit[0]), now);
        s.lastProgressMs = now;
    }

    private static void addRtt(State s, long rtt, long now) {
        s.wRttSum += rtt;
        s.wRttCount++;
        if (s.wRttMin < 0 || rtt < s.wRttMin) s.wRttMin = rtt;
        long start = now - Math.floorMod(now, RTT_BUCKET_MS);
        int i = (int) Math.floorMod(start / RTT_BUCKET_MS, (long) RTT_BUCKETS);
        if (s.bucketStart[i] != start) {
            s.bucketStart[i] = start;
            s.bucketMin[i] = rtt;
        } else if (rtt < s.bucketMin[i]) {
            s.bucketMin[i] = rtt;
        }
    }

    /** RTT nhỏ nhất trong ~20 s gần nhất, -1 nếu chưa có mẫu. */
    private static long minRtt20s(State s, long now) {
        long min = -1;
        for (int i = 0; i < RTT_BUCKETS; i++) {
            if (s.bucketStart[i] == Long.MIN_VALUE || now - s.bucketStart[i] >= MIN_RTT_SPAN_MS) continue;
            if (min < 0 || s.bucketMin[i] < min) min = s.bucketMin[i];
        }
        return min;
    }

    /** Khung/giây tới nơi (ack) trong {@link #RATE_SPAN_MS} gần nhất; &lt; 3 ack → 0 (chưa đủ mẫu). */
    private static double deliveredFps(State s, long now) {
        int n = 0;
        long oldest = 0, newest = 0;
        for (int k = 1; k <= s.ackCount; k++) {
            long t = s.ackTimes[Math.floorMod(s.ackHead - k, ACK_RING)];
            if (now - t > RATE_SPAN_MS) break;
            if (n == 0) newest = t;
            oldest = t;
            n++;
        }
        if (n < 3 || newest <= oldest) return 0;
        return (n - 1) * 1000.0 / (newest - oldest);
    }

    /**
     * {@code clamp(1 + ceil(fps × minRtt / 1000 − 0.25), 2, 4)} – số khung cần trên đường để lấp đầy "ống" (BDP) + 1;
     * −0.25 chừa dao động (RTT trung bình &gt; minRtt). Chưa có mẫu RTT / tốc độ → 2.
     */
    static int windowFor(long minRttMs, double deliveredFps) {
        if (minRttMs < 0 || !(deliveredFps > 0)) return MAX_IN_FLIGHT;
        long w = 1 + (long) Math.ceil(deliveredFps * minRttMs / 1000.0 - 0.25);
        return (int) Math.max(MAX_IN_FLIGHT, Math.min(MAX_WINDOW, w));
    }

    private static int window(State s, long now) {
        return windowFor(minRtt20s(s, now), deliveredFps(s, now));
    }

    /** v1.18: cửa sổ in-flight hiện tại của máy (chẩn đoán / sự kiện QUALITY). */
    public int window(Integer computerId) {
        State s = states.get(computerId);
        if (s == null) return MAX_IN_FLIGHT;
        synchronized (s) {
            return window(s, clock.getAsLong());
        }
    }

    /** v1.18: thống kê từ lần gọi trước tới giờ rồi XÓA (forwarded, dropped, byte, RTT). */
    public WindowStats snapshot(Integer computerId) {
        State s = states.get(computerId);
        if (s == null) return new WindowStats(0, 0, 0, 0, 0, -1, -1, MAX_IN_FLIGHT);
        synchronized (s) {
            long now = clock.getAsLong();
            long min20 = minRtt20s(s, now);
            WindowStats w = new WindowStats(s.wForwarded, s.wDropped, s.wBytes, s.wRttSum, s.wRttCount, s.wRttMin,
                    min20, windowFor(min20, deliveredFps(s, now)));
            s.wForwarded = s.wDropped = s.wBytes = s.wRttSum = 0;
            s.wRttCount = 0;
            s.wRttMin = -1;
            return w;
        }
    }

    /** Hết người xem / phiên mới: quên trạng thái. */
    public void reset(Integer computerId) {
        states.remove(computerId);
    }

    /** Số khung đã bỏ để giữ độ trễ thấp (chẩn đoán / test). */
    public long dropped(Integer computerId) {
        State s = states.get(computerId);
        if (s == null) return 0;
        synchronized (s) {
            return s.dropped;
        }
    }
}
