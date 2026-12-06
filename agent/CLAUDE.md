# AGENT SUBMODULE INSTRUCTIONS (C# .NET 8)

You are developing the **Windows Workstation Agent** for Hybrid LabMaster. Read `../docs/04_AGENT_WINDOWS_SPEC.md` Section 0 before anything else.

## 1. Tech Stack & Tools
- Language: C# 12, **.NET 8 (`net8.0-windows`)**, WinForms (`UseWindowsForms=true`), `ApplicationHighDpiMode=PerMonitorV2`. Do NOT target .NET Framework 4.8 (ADR-012).
- Target OS: Windows 10 / 11 (64-bit).
- Native Interop: Win32 API via P/Invoke (`user32.dll`, `kernel32.dll`), `System.Management` (WMI).
- Tests: xUnit in `LabAgent.Tests`.

## 2. Runtime Model (ADR-008)
- Hidden WinForms app with tray icon, running in the **logged-in user's session**, auto-started for every user via the `HKLM\...\CurrentVersion\Run` registry key (runs with the logged-on user's rights; see `docs/04` §0). **Never** a Windows Service (Session 0 cannot show forms, hook keyboard, or capture the screen).
- Single instance via named Mutex. Config from `appsettings.json`. Logs in `%LOCALAPPDATA%\HybridLabMaster\logs` (per user; logger failure must not crash the agent).
- UI thread owns all Forms, the keyboard hook and `SystemEvents`. Other threads marshal with `SynchronizationContext.Post` / `BeginInvoke`.

## 3. Key Responsibilities
- Persistent TCP to Central Server (`8888`), 8-byte framing per `../docs/01_CUSTOM_TCP_PROTOCOL.md`, single `SemaphoreSlim` write lock.
- HANDSHAKE first, PING every 3s, METRICS every 2s, reconnect every 3s (30s after a rejected handshake), treat >9s without any server packet as a dead connection.
- **CRITICAL:** 15-second Fail-Safe Watchdog (`../docs/07_FAILSAFE_AND_SECURITY.md`).
- Lock screen, Kiosk exam form, broadcast lecture lock (viewer on every display until BROADCAST_STOP), `WH_KEYBOARD_LL` hook (Alt+Tab, Alt+Esc, Alt+F4, Win, Ctrl+Esc).
- Anti-VM via WMI, multi-display detection, screen capture (level 0: ≤ 1920×1080 JPEG q70–85, 20 fps, ≤ 2.5 MB/s – v1.8.5; v1.18 adaptive levels 0–4 down to 800×450 q40–55 10 fps 220 KB/s via `REMOTE_QUALITY` + local `RemoteQualityGovernor`, `docs/04` §5.3), `SendInput`, process list/kill, reboot/shutdown.
- UDP Multicast receiver (`239.255.42.99:5005`) with chunk reassembly (`docs/01` Section 7).
- Focus mode (`Focus/AppPolicyEnforcer`, v1.6, `docs/04` §13): `APP_POLICY` → background 2 s timer (never the UI thread) closes blacklisted / non-whitelisted windowed apps in the Agent's own session, never the protected list or the Agent itself; reports `APP_BLOCKED` (1 / name / 10 s). Suspended on ≥ 15 s server silence, watchdog fail-safe or a new handshake until a fresh `APP_POLICY`. Tests use the `IProcessPlatform` fake only — never list/kill real processes.
- Remote indicator text: `START_REMOTE {"showcase":true}` → "Màn hình của bạn đang được chiếu cho cả lớp" (no capture restart). `HANDSHAKE_REQ.windowsUser` = `Environment.UserName` (≤ 100).

## 4. Build & Run Commands
- Build: `dotnet build`
- Run: `dotnet run --project LabAgent` (test lock: `-- --test-lock`, locks only after the first handshake; test remote capture: `-- --test-remote`, Task 3.1)
- Test: `dotnet test`
- Publish: `dotnet publish LabAgent -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true`

## 5. Coding Conventions
- Keep hook delegates in fields (GC safety). Hook callbacks must return in < 50ms.
- The hook is installed/removed only by `AgentState.UpdateHook()` (installed while input-locked: locked, Kiosk or broadcasting — together with the `DisableTaskMgr` policy, `docs/07` §1b); Forms never call Install/Uninstall themselves. Never run WMI/IO/network on the UI thread while the hook is installed (Windows silently removes slow hooks).
- Commands that arrive while in an exam are deferred, not dropped: `LOCK_MACHINE` → `PendingLock`, `BROADCAST_START` → `BroadcastRequested` (see `docs/04` §0).
- Dispose all native resources (hooks, sockets, Bitmaps, Graphics, Images); unsubscribe static `SystemEvents` handlers.
- Format JSON numbers with `CultureInfo.InvariantCulture`.
- Resource budget: idle CPU ≤ 2%, RAM ≤ 60MB; remote streaming CPU ≤ 15%, RAM ≤ 120MB (`docs/04` Section 12).
