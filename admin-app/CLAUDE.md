# ADMIN APP SUBMODULE INSTRUCTIONS (ELECTRON + REACT/TS)

You are developing the **Admin Desktop Application** for Teachers and Lab Technicians. Read `../docs/06_ADMIN_ELECTRON_SPEC.md` before writing code.

## 1. Tech Stack & Tools
- Desktop Container: Electron 28+ (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
- UI: React 18 + TypeScript + TailwindCSS + Lucide Icons. State: Zustand.
- Networking: Axios (REST + JWT interceptor), `@stomp/stompjs` over **plain WebSocket** (`ws://<host>:<port>/ws-lab` derived from the Settings `serverUrl`, **no SockJS**), Node.js `dgram` (UDP Multicast) in the main process only.
- Build: Vite + `vite-plugin-electron` + `electron-builder`. Tests: Vitest.

## 2. Key Responsibilities
- Login (JWT), role-aware UI (hide ADMIN-only actions for TEACHER).
- Responsive card grid of 40–50 computers with live CPU/RAM/Disk and status badges; lock/unlock, process manager.
- Remote Desktop modal: draw Base64 JPEG frames from `/topic/remote/{id}` on `<canvas>`, send input events to `/app/remote/{id}/input` using `KeyboardEvent.code` and coordinates normalized by the canvas **CSS** size.
- Screen broadcast: `desktopCapturer` (main) → `getUserMedia` (renderer) → JPEG 1920×1080 30 fps (worker pool, v1.8.3; 30 fps since v1.22) → IPC → chunk ≤ 1200 B → `dgram` to `239.255.42.99:5005` on the selected NIC (`docs/01` Section 7).
- Exam management: upload JSON exams, start/end, red alert popups + sound, realtime scoreboard, CSV export.

## 3. Build & Run Commands
- Install: `npm install`
- Dev mode: `npm run electron:dev`
- Test: `npm run test`
- Build package: `npm run electron:build` → `AdminApp-Setup.exe`

## 4. Coding Conventions
- Strictly separate UI components from Electron IPC logic; the renderer only uses `window.labmaster` exposed by `preload.ts`.
- Batch high-frequency WebSocket updates with `requestAnimationFrame`; keep only the latest remote frame.
- Always unsubscribe STOMP topics and call the matching REST `stop` endpoint on unmount.
