package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;
import org.hibernate.annotations.DynamicUpdate;

@Entity
// v1.6: sửa tên/mô tả phòng không được ghi đè kích thước sơ đồ vừa lưu (và ngược lại)
@DynamicUpdate
@Table(name = "computer_rooms")
public class ComputerRoom {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(name = "room_name", nullable = false, unique = true, length = 100)
    private String roomName;

    @Column(name = "ip_subnet", length = 50)
    private String ipSubnet;

    @Column(columnDefinition = "TEXT")
    private String description;

    /** v1.6: kích thước sơ đồ chỗ ngồi (1–20). */
    @Column(name = "layout_rows", nullable = false)
    private short layoutRows = 5;

    @Column(name = "layout_cols", nullable = false)
    private short layoutCols = 8;

    public Integer getId() { return id; }
    public String getRoomName() { return roomName; }
    public String getIpSubnet() { return ipSubnet; }
    public String getDescription() { return description; }
    public void setRoomName(String roomName) { this.roomName = roomName; }
    public void setIpSubnet(String ipSubnet) { this.ipSubnet = ipSubnet; }
    public void setDescription(String description) { this.description = description; }
    public int getLayoutRows() { return layoutRows; }
    public int getLayoutCols() { return layoutCols; }
    public void setLayout(int rows, int cols) {
        this.layoutRows = (short) rows;
        this.layoutCols = (short) cols;
    }
}
