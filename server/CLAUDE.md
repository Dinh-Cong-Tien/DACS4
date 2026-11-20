# SERVER SUBMODULE INSTRUCTIONS (JAVA 17 + SPRING BOOT 3.x)

You are developing the **Central Server** backend of Hybrid LabMaster. Read `../docs/05_CENTRAL_SERVER_SPEC.md` before writing code.

## 1. Tech Stack & Tools
- Language: Java 17. Framework: Spring Boot 3.x (Web, Data JPA, Security, WebSocket STOMP, Validation), `jjwt`.
- Database: PostgreSQL 15+, schema owned by `../db/init.sql` (`ddl-auto=validate`, never `update`/`create`).
- Build tool: Maven Wrapper (`./mvnw`). Base package: `vn.edu.vku.labmaster`.
- Configuration: `application.yml` imports `../.env` via `spring.config.import: optional:file:../.env[.properties]` → always run from the `server/` directory.

## 2. Key Responsibilities
- TCP Port `8888`: `ServerSocket` + **bounded** `ThreadPoolExecutor(max, max, 0, ms, new SynchronousQueue<>(), AbortPolicy)` (max clients from config; NEVER `Executors.newFixedThreadPool` – unbounded queue breaks `SERVER_FULL`, see `../docs/05` §1), strict 8-byte framing per `../docs/01_CUSTOM_TCP_PROTOCOL.md`, handshake token validation, offline detection (10s).
- Bridge TCP events to WebSocket STOMP topics on Port `8080` (`/ws-lab`, plain WebSocket, JWT on CONNECT).
- REST endpoints per `../docs/03_REST_AND_WEBSOCKET_SPEC.md` (auth, rooms, commands, processes, remote, broadcast, exams, audit).
- Zero-knowledge exam dispatch and server-side scoring.

## 3. Build & Run Commands
- Run Server: `./mvnw spring-boot:run`
- Run Tests: `./mvnw test`
- Package JAR: `./mvnw clean package -DskipTests`

## 4. Coding Conventions
- Package structure: `config`, `controller`, `service`, `repository`, `entity`, `dto`, `security`, `tcp` (+ `tcp/handler`), `websocket`.
- Thread safety: `ConcurrentHashMap` for sessions; `ClientSession.send()` is synchronized; never block the accept thread; never `Thread.sleep` in packet handlers or request threads.
- Never return JPA entities from controllers — use DTOs. `NUMERIC` → `BigDecimal`, `JSONB` → `JsonNode` with `@JdbcTypeCode(SqlTypes.JSON)`.
- Errors via `@RestControllerAdvice` in the format of `docs/03` Section 0.
