# Backend — Central Server

Spring Boot 3 (Java 17). Cổng: REST/WebSocket **8080**, TCP Agent **9090**.

```bash
mvn -DskipTests package         # → target/lcms-server.jar
java -jar target/lcms-server.jar
```
- Schema + seed lấy từ `../database/` (Maven đóng gói vào `classpath:db/` khi build — không sao chép file).
- Lần khởi động đầu: tạo bảng, nạp 2 phòng / 5 thiết bị / 4 rule cảnh báo / cấu hình, tạo tài khoản `admin` và `user`.
- Cấu hình: `src/main/resources/application.yml` (ghi đè bằng biến môi trường `LCMS_*`).
- Tài liệu: `../docs/api`, `../docs/design`, `../protocol`.
