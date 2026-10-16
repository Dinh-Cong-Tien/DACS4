# Database LCMS (PostgreSQL + pgAdmin4)

## Thứ tự chạy từng file
| Bước | File |
|---|---|
| 0 | scripts/database/00_create_database.sql (tài khoản postgres, kết nối DB "postgres") |
| 1 | migrations/V001 |
| 2 | functions/F001, F002 |
| 3 | migrations/V002 -> V015 |
| 4 | indexes/I001 -> I004 |
| 5 | functions/F010 |
| 6 | views/VW001 -> VW003 |
| 7 | seeds/S001 -> S004 |

## Lệnh
    psql -U postgres  -h localhost -d postgres -f scripts/database/00_create_database.sql
    psql -U lcms_user -h localhost -d lcms_db -v ON_ERROR_STOP=1 -f <file>

Chạy một lần tất cả (sau bước 0), đứng ở thư mục LCMS/:
    psql -U lcms_user -h localhost -d lcms_db -v ON_ERROR_STOP=1 -f scripts/database/init_all.sql

Mỗi file bọc trong BEGIN/COMMIT nên file lỗi sẽ tự rollback và chạy lại được.
Trong Query Tool của pgAdmin4: nếu lỗi, chạy ROLLBACK; trước khi chạy lại.
Seed có mật khẩu mẫu admin/Admin@123 và user01/User@123, chỉ dùng khi phát triển.
