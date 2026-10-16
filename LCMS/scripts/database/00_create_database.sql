-- Chạy bằng tài khoản postgres, đang kết nối database "postgres"
CREATE ROLE lcms_user WITH LOGIN PASSWORD 'DOI_MAT_KHAU_NAY';
CREATE DATABASE lcms_db OWNER lcms_user;
