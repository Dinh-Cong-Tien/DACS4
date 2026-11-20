package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;

/** v1.7: khóa có thời hạn, theo dõi đã xem tin nhắn, lệnh nguồn đếm ngược. */
class V17CommandStateTest {

    @Test
    void lockTimers_schedule_cancelPart_remaining() {
        LockTimers t = new LockTimers();
        List<Set<Integer>> fired = new CopyOnWriteArrayList<>();
        Instant at = t.schedule(List.of(1, 2, 3), 5, fired::add);
        assertThat(Duration.between(Instant.now(), at).toSeconds()).isBetween(298L, 300L);
        assertThat(t.unlockAt(2)).contains(at);
        assertThat(t.remainingSeconds(2)).isBetween(298, 300);
        assertThat(t.unlockAtLocal(1)).isNotNull();

        t.cancel(List.of(2));                          // mở tay máy 2
        assertThat(t.unlockAt(2)).isEmpty();
        assertThat(t.unlockAt(1)).contains(at);        // máy khác vẫn còn hẹn

        t.schedule(List.of(1), 10, fired::add);        // khóa lại máy 1 với hạn mới
        assertThat(t.unlockAt(1)).isPresent().get().isNotEqualTo(at);
        assertThat(t.unlockAt(3)).contains(at);
        t.cancel(List.of(1, 3));
        assertThat(t.remainingSeconds(1)).isNull();
        assertThat(fired).isEmpty();
        t.shutdown();
    }

    @Test
    void messageReceipts_onlyRecipients_once() {
        MessageReceipts r = new MessageReceipts();
        String id = r.register(List.of(5, 6));
        assertThat(id).matches("m-[0-9a-f]{12}");
        assertThat(r.ack(id, 5)).isTrue();
        assertThat(r.ack(id, 5)).isFalse();            // trùng
        assertThat(r.ack(id, 9)).isFalse();            // không phải người nhận
        assertThat(r.ack("m-000000000000", 6)).isFalse();
        assertThat(r.ack(null, 6)).isFalse();
        assertThat(r.counts(id)).containsExactly(1, 2);
    }

    @Test
    void messageReceipts_bounded() {
        MessageReceipts r = new MessageReceipts();
        String first = r.register(List.of(1));
        for (int i = 0; i < MessageReceipts.MAX_MESSAGES; i++) r.register(List.of(1));
        assertThat(r.ack(first, 1)).isFalse();         // tin cũ nhất đã bị bỏ
    }

    @Test
    void powerTracker_putGetRemove() {
        PowerTracker p = new PowerTracker();
        PowerTracker.Pending pending = p.put(7, "SHUTDOWN", 60);
        assertThat(p.get(7)).contains(pending);
        assertThat(pending.executeAtLocal()).isNotNull();
        assertThat(p.remove(7)).contains(pending);
        assertThat(p.get(7)).isEmpty();
        assertThat(p.get(null)).isEmpty();
    }

    @Test
    void lockPayload_fields() {
        assertThat(CommandService.lockPayload(null, null, null)).isEmpty();
        assertThat(CommandService.lockPayload("Tập trung", "Nguyễn Văn A", 300))
                .containsEntry("message", "Tập trung").containsEntry("from", "Nguyễn Văn A").containsEntry("autoUnlockSeconds", 300);
        assertThat(CommandService.joinDetail(null, "b")).isEqualTo("b");
        assertThat(CommandService.joinDetail("a", "b")).isEqualTo("a, b");
    }
}
