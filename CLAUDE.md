# HYBRID LABMASTER - MASTER INSTRUCTIONS FOR CLAUDE CODE

You are an expert Senior Systems & Network Software Engineer acting as the Lead AI Pair Programmer on **Hybrid LabMaster** (VKU University Project - DACS4).

---

## 1. PROJECT MENTAL MODEL & SOURCE OF TRUTH
- **What is this?** A LAN-based Classroom Management, Remote Control, Screen Broadcasting, and Exam Proctoring System.
- **Tech Stack:**
  - `server/`: Java 17, Spring Boot 3.x, Custom Multi-threaded TCP Socket (`Port 8888`), WebSocket STOMP (`Port 8080`), Spring Security + JWT, PostgreSQL 15+.
  - `agent/`: C# **.NET 8 (`net8.0-windows`) WinForms**, runs in the user session (NOT a Windows Service), Win32 API P/Invoke (`user32.dll`), WMI, UDP Multicast Receiver.
  - `admin-app/`: Electron Desktop App, React 18, TypeScript, TailwindCSS, Canvas 2D, `@stomp/stompjs` (plain WebSocket, no SockJS), Node.js `dgram` (UDP Multicast `Port 5005`).
  - `db/init.sql`: the ONLY executable database schema.
- **Spec version:** v1.1 (07/11/2026). Specs are the source of truth; if code and spec disagree, fix the code or update the spec explicitly — never silently diverge.

---

## 2. NAVIGATION MAP: WHICH DOC TO READ BEFORE WRITING CODE
NEVER guess protocols or schemas. ALWAYS check the corresponding specification:
| When touching... | You MUST read... |
| :--- | :--- |
| Any TCP socket logic, opcodes, payload JSON, UDP datagram format | `docs/01_CUSTOM_TCP_PROTOCOL.md` (8-byte header, opcode table, payloads, Test Vectors, UDP chunk format) |
| Database, JPA entities, SQL | `db/init.sql` + `docs/02_DATABASE_SCHEMA.md` (JPA mapping rules) |
| REST API or WebSocket topics | `docs/03_REST_AND_WEBSOCKET_SPEC.md` |
| Agent runtime model, Win32 Hooks, Anti-VM, Kiosk, SendInput, capture | `docs/04_AGENT_WINDOWS_SPEC.md` |
| Server structure, concurrency, handlers, exam service | `docs/05_CENTRAL_SERVER_SPEC.md` |
| Electron, Screen Broadcast, Canvas, Dashboard | `docs/06_ADMIN_ELECTRON_SPEC.md` |
| Fail-Safe 15s, Handshake token, firewall | `docs/07_FAILSAFE_AND_SECURITY.md` |
| Testing & Acceptance Criteria (TC01–TC27) | `docs/08_TESTING_AND_VERIFICATION.md` |
| Cross-network / VPN (ZeroTier) deployment, ports per scenario, TC18–TC21 | `docs/09_REMOTE_NETWORK_DEPLOYMENT.md` |
| Algorithms (formulas, pseudo-code, complexity) for the report; v1.19 algorithm review results | `docs/10_THUAT_TOAN.md` |
| Why an architectural choice was made | `DECISIONS.md` (ADR-001 → ADR-021) |

---

## 3. STRICT NON-NEGOTIABLE LAWS
1. **TCP Framing Law:** Every TCP packet MUST have an 8-byte header: `[Magic: 2B (0x4C4D)] [Opcode: 2B] [Length: 4B]` + `[Payload: NB]`. Big-Endian. Never send raw JSON strings or use `readLine()`. Always read exactly 8 + N bytes (`readFully` / `ReadExactly`). Reject `N > 8 MB` before allocating.
2. **Single Writer Law:** Each socket has exactly ONE write lock; header + payload are written under the same lock. Concurrent PING/METRICS/FRAME writers must never interleave.
3. **Fail-Safe Watchdog Law:** The Agent MUST implement a 15-second watchdog. If no packet from the Central Server for ≥15s while locked or in Kiosk mode, the Agent MUST unlock the screen and restore user input. Never block the watchdog on the UI thread (`Post`/`BeginInvoke`, not `Invoke`).
4. **No Over-Engineering Law:** Do not add microservices, Kafka, Redis, or cloud SDKs. Keep it LAN-native and self-contained.
5. **Zero-Knowledge Exam Law:** Exam payloads pushed to clients MUST NEVER include correct answers. Build the public DTO by whitelist (`id`, `question`, `options`). The Server evaluates all submissions.
6. **Opcode Registry Law:** Never invent or reuse an opcode that is not in `docs/01` Section 2. Need a new one → add it to `docs/01` first.
7. **Context Scoping Law:** When working inside `server/`, `agent/`, or `admin-app/`, always prioritize the local `CLAUDE.md` inside that directory.

---

## 4. STANDARD WORKFLOW
1. Read the assigned task file `tasks/sprint_<N>_<name>/<N>.<M>_<task>.md` (check its "Phụ thuộc" line first).
2. Check `docs/` for the relevant specifications.
3. Implement clean, robust code with error handling.
4. Verify with unit tests and `tools/mock-agent/` against the task's Acceptance Criteria.
5. Update `PROGRESS.md`: tick the task only when ALL Acceptance Criteria pass.
