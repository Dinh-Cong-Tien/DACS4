package vn.edu.vku.labmaster.entity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.*;
import org.hibernate.annotations.DynamicUpdate;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import java.time.LocalDateTime;

@Entity
// Chỉ UPDATE các cột thực sự đổi: handshake lưu entity không được ghi đè lock_requested / room_id / status
// mà giáo viên vừa đổi bằng UPDATE có mục tiêu (ComputerRepository) giữa lúc đọc và lúc lưu.
@DynamicUpdate
@Table(name = "computers")
public class Computer {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(name = "room_id", nullable = false)
    private Integer roomId;

    @Column(name = "computer_name", nullable = false, length = 50)
    private String computerName;

    @Column(name = "mac_address", nullable = false, unique = true, length = 17)
    private String macAddress;

    @Column(name = "ip_address", length = 45)
    private String ipAddress;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ComputerStatus status = ComputerStatus.OFFLINE;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "specs_info", columnDefinition = "jsonb")
    private JsonNode specsInfo;

    @Column(name = "agent_version", length = 20)
    private String agentVersion;

    @Column(name = "last_heartbeat")
    private LocalDateTime lastHeartbeat;

    /** Ý định khóa của giáo viên – lưu bền để khôi phục kể cả khi Server khởi động lại. */
    @Column(name = "lock_requested", nullable = false)
    private boolean lockRequested;

    @Column(name = "lock_message", length = 200)
    private String lockMessage;

    /** v1.6: chỗ ngồi trên sơ đồ phòng (0-based), cả hai cùng null = chưa xếp chỗ. Ghi bằng UPDATE có mục tiêu. */
    @Column(name = "seat_row")
    private Short seatRow;

    @Column(name = "seat_col")
    private Short seatCol;

    /** v1.6: tài khoản Windows của lần handshake gần nhất (điểm danh). */
    @Column(name = "windows_user", length = 100)
    private String windowsUser;

    public Integer getId() { return id; }
    public Integer getRoomId() { return roomId; }
    public void setRoomId(Integer roomId) { this.roomId = roomId; }
    public String getComputerName() { return computerName; }
    public void setComputerName(String computerName) { this.computerName = computerName; }
    public String getMacAddress() { return macAddress; }
    public void setMacAddress(String macAddress) { this.macAddress = macAddress; }
    public String getIpAddress() { return ipAddress; }
    public void setIpAddress(String ipAddress) { this.ipAddress = ipAddress; }
    public ComputerStatus getStatus() { return status; }
    public void setStatus(ComputerStatus status) { this.status = status; }
    public JsonNode getSpecsInfo() { return specsInfo; }
    public void setSpecsInfo(JsonNode specsInfo) { this.specsInfo = specsInfo; }
    public String getAgentVersion() { return agentVersion; }
    public void setAgentVersion(String agentVersion) { this.agentVersion = agentVersion; }
    public LocalDateTime getLastHeartbeat() { return lastHeartbeat; }
    public void setLastHeartbeat(LocalDateTime lastHeartbeat) { this.lastHeartbeat = lastHeartbeat; }
    public boolean isLockRequested() { return lockRequested; }
    public String getLockMessage() { return lockMessage; }
    public Short getSeatRow() { return seatRow; }
    public Short getSeatCol() { return seatCol; }
    public String getWindowsUser() { return windowsUser; }
    public void setWindowsUser(String windowsUser) { this.windowsUser = windowsUser; }
}
