# Smoke test giao diện (headless Chromium)

Bộ test này chạy **toàn bộ ứng dụng React trong trình duyệt thật** với API giả (`mock.mjs`) và WebSocket giả, duyệt mọi route của ADMIN/USER/khách,
kiểm tra không có lỗi JS, có nội dung đúng, guard chuyển hướng đúng vai trò, và các luồng tương tác (đăng nhập, khóa máy, xem màn hình, điều khiển, theme, đăng xuất).

Kết quả lần chạy gần nhất: `last-run.txt` (**64 PASS / 0 FAIL**).

## Giới hạn (nói rõ)
- Môi trường chạy test không cài được `react-router-dom` và `recharts` (không có Internet) nên dùng **bản thay thế tối giản** (`rr.jsx`, `recharts.jsx`). Test này kiểm tra *mã của dự án*, không kiểm tra hai thư viện đó.
- Không biên dịch Tailwind CSS nên **không kiểm tra giao diện hình ảnh**; không chạy `tsc` (thiếu `@types/react`).
- Backend là mock; test không chứng minh tích hợp thật với Spring/PostgreSQL.

## Chạy lại
Cần: `esbuild`, `puppeteer` (kèm Chromium), React 18/19 trong `NODE_PATH`. Các đường dẫn `/tmp/e2e` trong file là của môi trường đã chạy — chỉnh lại cho máy bạn.
```bash
esbuild src/main.tsx --bundle --outfile=app.js --loader:.svg=dataurl --loader:.css=empty \
  --alias:react-router-dom=./rr.jsx --alias:recharts=./recharts.jsx --jsx=automatic
node run.mjs
```
Khi có Internet, cách chuẩn là `npm install && npm run build` trong `frontend/` và kiểm thử với backend thật.
