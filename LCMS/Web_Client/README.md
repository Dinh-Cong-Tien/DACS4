# Frontend — LCMS Dashboard

React 18 + TypeScript + Vite + Tailwind CSS.

```bash
npm install
npm run dev        # http://localhost:5173  (proxy /api và /ws tới http://localhost:8080)
npm run build      # → dist/
npm run typecheck  # tsc --noEmit (tùy chọn)
```
Đổi địa chỉ backend khi dev: `VITE_BACKEND_URL=http://<ip>:8080` (xem `.env.example`).
Sơ đồ trang & kiến trúc: `../docs/design/design.md`.
