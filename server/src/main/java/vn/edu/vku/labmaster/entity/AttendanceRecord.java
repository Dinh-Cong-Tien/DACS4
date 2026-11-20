package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.Duration;
import java.time.LocalDateTime;

/**
 * Điểm danh (v1.6 – bảng attendance_records): 1 dòng / (buổi, máy, tài khoản Windows). Thời gian online được cộng dồn
 * theo từng interval: {@code connectedSince != null} = interval đang mở.
 */
@Entity
@Table(name = "attendance_records")
public class AttendanceRecord {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(name = "session_id", nullable = false)
    private Integer sessionId;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "windows_user", nullable = false, length = 100)
    private String windowsUser = "";

    @Column(name = "first_seen", nullable = false)
    private LocalDateTime firstSeen;

    @Column(name = "last_seen", nullable = false)
    private LocalDateTime lastSeen;

    @Column(name = "online_seconds", nullable = false)
    private int onlineSeconds;

    @Column(name = "connected_since")
    private LocalDateTime connectedSince;

    protected AttendanceRecord() {}

    /** Bản ghi mới, interval mở từ {@code now}. */
    public AttendanceRecord(Integer sessionId, Integer computerId, String windowsUser, LocalDateTime now) {
        this.sessionId = sessionId;
        this.computerId = computerId;
        this.windowsUser = windowsUser == null ? "" : windowsUser;
        this.firstSeen = now;
        this.lastSeen = now;
        this.connectedSince = now;
    }

    /** Máy (lại) online: mở interval nếu chưa mở. */
    public void open(LocalDateTime now) {
        if (connectedSince == null) connectedSince = now;
        if (now.isAfter(lastSeen)) lastSeen = now;
    }

    /** Máy ngắt kết nối / buổi kết thúc: cộng interval đang mở vào online_seconds (không âm) rồi đóng. */
    public void close(LocalDateTime at) {
        if (connectedSince != null) {
            long s = Duration.between(connectedSince, at).getSeconds();
            if (s > 0) onlineSeconds = (int) Math.min(Integer.MAX_VALUE, (long) onlineSeconds + s);
            connectedSince = null;
        }
        if (at.isAfter(lastSeen)) lastSeen = at;
    }

    /** Tổng giây online tính tới {@code now} (kể cả interval đang mở). */
    public long onlineSecondsAt(LocalDateTime now) {
        long s = onlineSeconds;
        if (connectedSince != null && now.isAfter(connectedSince)) s += Duration.between(connectedSince, now).getSeconds();
        return s;
    }

    public Integer getId() { return id; }
    public Integer getSessionId() { return sessionId; }
    public Integer getComputerId() { return computerId; }
    public String getWindowsUser() { return windowsUser; }
    public LocalDateTime getFirstSeen() { return firstSeen; }
    public LocalDateTime getLastSeen() { return lastSeen; }
    public int getOnlineSeconds() { return onlineSeconds; }
    public LocalDateTime getConnectedSince() { return connectedSince; }
    public boolean isOnline() { return connectedSince != null; }
}
