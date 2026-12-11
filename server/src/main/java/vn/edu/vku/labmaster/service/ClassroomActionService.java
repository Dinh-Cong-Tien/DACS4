package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * v1.19 – tiện ích lớp học (docs/03 Mục 22, docs/01 {@code 0x003A}–{@code 0x003D}):
 * <ul>
 *   <li><b>Chạy chương trình / mở trang web</b> trên các máy đã chọn ({@code LAUNCH}) – Agent báo lại {@code LAUNCH_RESULT}.</li>
 *   <li><b>Gửi file</b> (1 file ≤ 50 MB) tới các máy đã chọn ({@code FILE_PUSH}) – Agent tải qua HTTP bằng token HMAC
 *       riêng từng máy, lưu vào {@code Desktop\TaiLieu}, báo {@code FILE_STATUS}.</li>
 * </ul>
 * Mọi thứ nằm trong bộ nhớ (không bảng mới): lượt chạy giữ 10 phút để nhận kết quả, file gửi giữ 24 giờ rồi xóa.
 * Máy offline / đang thi bị bỏ qua (không gửi bù khi kết nối lại).
 */
@Service
public class ClassroomActionService {

    private static final Logger log = LoggerFactory.getLogger(ClassroomActionService.class);

    public static final Set<String> LAUNCH_KINDS = Set.of("URL", "PROGRAM");
    public static final int MAX_URL = 2000;
    public static final int MAX_PROGRAM = 260;
    public static final int MAX_ARGUMENTS = 500;
    public static final long MAX_FILE_BYTES = 50L * 1024 * 1024;
    public static final int MAX_FILE_NAME = 120;
    static final Duration LAUNCH_TTL = Duration.ofMinutes(10);
    static final Duration FILE_TTL = Duration.ofHours(24);
    private static final Pattern ID = Pattern.compile("[a-z]-[0-9a-f]{12}");
    private static final Pattern BAD_NAME_CHARS = Pattern.compile("[\\p{Cntrl}<>:\"/\\\\|?*]");
    private static final Set<String> RESERVED = Set.of("CON", "PRN", "AUX", "NUL",
            "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
            "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9");
    private static final SecureRandom RANDOM = new SecureRandom();

    public record ActionResult(String id, List<Integer> dispatched, List<Integer> skippedOffline,
                               List<Integer> skippedInExam) {}

    public record FileResult(String transferId, String fileName, long sizeBytes, List<Integer> dispatched,
                             List<Integer> skippedOffline, List<Integer> skippedInExam) {}

    record Launch(String id, Set<Integer> targets, Instant createdAt) {}

    record Transfer(String id, String fileName, long size, String sha256, Path file, Set<Integer> targets,
                    Instant createdAt) {}

    private final ComputerRepository computers;
    private final SessionRegistry registry;
    private final RoomAccessService access;
    private final AuditService audit;
    private final ComputerEventService events;
    private final UserRepository users;
    private final String agentSecret;
    private final Path baseDir;
    private final int httpPort;
    private final Map<String, Launch> launches = new ConcurrentHashMap<>();
    private final Map<String, Transfer> transfers = new ConcurrentHashMap<>();

    public ClassroomActionService(ComputerRepository computers, SessionRegistry registry, RoomAccessService access,
                                  AuditService audit, ComputerEventService events, UserRepository users,
                                  LabmasterProperties props, @Value("${server.port:8080}") int httpPort) {
        this.computers = computers;
        this.registry = registry;
        this.access = access;
        this.audit = audit;
        this.events = events;
        this.users = users;
        this.agentSecret = props.agentSecret();
        // ./data/workspaces → ./data/sent-files (cùng thư mục dữ liệu, không thêm cấu hình)
        this.baseDir = Paths.get(props.workspaceDir()).toAbsolutePath().normalize().resolveSibling("sent-files");
        this.httpPort = httpPort;
    }

    /** Sổ đăng ký file nằm trong bộ nhớ → file của lần chạy trước không còn ai tải được: dọn khi khởi động. */
    @PostConstruct
    void clearLeftovers() {
        deleteTree(baseDir);
    }

    // ================================================================== LAUNCH

    /** Payload {@code LAUNCH} (docs/01 0x003A) đã kiểm tra. */
    public record LaunchSpec(String kind, String target, String arguments) {}

    /**
     * Kiểm tra yêu cầu: {@code kind} URL (chỉ http / https, ≤ 2 000 ký tự, có host) hoặc PROGRAM (tên / đường dẫn
     * chương trình, thư mục hay file ≤ 260 ký tự; tham số ≤ 500). Không ký tự điều khiển. Sai → 400.
     */
    public static LaunchSpec validateLaunch(String kind, String target, String arguments) {
        String k = kind == null ? "" : kind.trim().toUpperCase(Locale.ROOT);
        if (!LAUNCH_KINDS.contains(k)) throw ApiException.badRequest("kind phải là URL hoặc PROGRAM");
        String t = target == null ? "" : target.trim();
        if (t.isEmpty()) throw ApiException.badRequest("target bắt buộc");
        if (hasControl(t)) throw ApiException.badRequest("target chứa ký tự không hợp lệ");
        String args = arguments == null || arguments.isBlank() ? null : arguments.trim();
        if ("URL".equals(k)) {
            if (t.length() > MAX_URL) throw ApiException.badRequest("Địa chỉ web tối đa " + MAX_URL + " ký tự");
            if (!isWebUrl(t)) throw ApiException.badRequest("Địa chỉ web phải bắt đầu bằng http:// hoặc https://");
            args = null;
        } else {
            if (t.length() > MAX_PROGRAM) throw ApiException.badRequest("Đường dẫn chương trình tối đa " + MAX_PROGRAM + " ký tự");
            if (t.indexOf('"') >= 0) throw ApiException.badRequest("Đường dẫn chương trình không được chứa dấu \"");
            if (args != null && (args.length() > MAX_ARGUMENTS || hasControl(args))) {
                throw ApiException.badRequest("Tham số tối đa " + MAX_ARGUMENTS + " ký tự, không xuống dòng");
            }
        }
        return new LaunchSpec(k, t, args);
    }

    static boolean isWebUrl(String s) {
        String lower = s.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) return false;
        try {
            URI u = new URI(s);
            return u.getHost() != null && !u.getHost().isBlank();
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean hasControl(String s) {
        return s.chars().anyMatch(Character::isISOControl);
    }

    public ActionResult launch(List<Integer> targetIds, String kind, String target, String arguments, AuthUser user) {
        LaunchSpec spec = validateLaunch(kind, target, arguments);
        List<Computer> targets = requireTargets(targetIds);
        access.requireComputers(user, targets); // v1.5: 1 máy sai phòng → 403 cả yêu cầu
        purgeExpired();
        String id = newId('l');
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("launchId", id);
        p.put("kind", spec.kind());
        p.put("target", spec.target());
        if (spec.arguments() != null) p.put("arguments", spec.arguments());
        p.put("from", fullName(user));
        String detail = cut(spec.kind() + " " + spec.target() + (spec.arguments() == null ? "" : " " + spec.arguments()), 200);
        // Đăng ký TRƯỚC khi gửi: Agent trả LAUNCH_RESULT ngay (trong lúc vòng gửi còn chạy cho máy khác) vẫn được nhận
        Instant created = Instant.now();
        launches.put(id, new Launch(id, targets.stream().map(Computer::getId).collect(Collectors.toUnmodifiableSet()), created));
        ActionResult r = send(targets, Opcode.LAUNCH, p, user, "LAUNCH", detail);
        if (r.dispatched().isEmpty()) launches.remove(id);
        else launches.put(id, new Launch(id, Set.copyOf(r.dispatched()), created));
        log.info("LAUNCH {} {} bởi {}: {} máy, {} offline, {} đang thi", spec.kind(), spec.target(), user.username(),
                r.dispatched().size(), r.skippedOffline().size(), r.skippedInExam().size());
        return new ActionResult(id, r.dispatched(), r.skippedOffline(), r.skippedInExam());
    }

    /** {@code LAUNCH_RESULT} (A→S): chỉ nhận của máy có trong lượt chạy còn hạn → sự kiện LAUNCH_RESULT. */
    public void onLaunchResult(Integer computerId, JsonNode n) {
        String id = text(n, "launchId", 20);
        if (id == null || computerId == null) return;
        Launch l = launches.get(id);
        if (l == null || !l.targets().contains(computerId) || expired(l.createdAt(), LAUNCH_TTL)) return;
        boolean ok = n.path("ok").asBoolean(false);
        String error = ok ? null : text(n, "error", 200);
        computers.findById(computerId).ifPresent(c -> {
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("launchId", id);
            extra.put("ok", ok);
            extra.put("error", error);
            events.publish("LAUNCH_RESULT", c, extra);
        });
    }

    // ================================================================== FILE_PUSH

    public FileResult sendFile(List<Integer> targetIds, MultipartFile file, AuthUser user) throws IOException {
        if (file == null || file.isEmpty()) throw ApiException.badRequest("Chưa chọn file (hoặc file rỗng)");
        if (file.getSize() > MAX_FILE_BYTES) throw ApiException.badRequest("File tối đa 50 MB");
        String name = cleanFileName(file.getOriginalFilename());
        List<Computer> targets = requireTargets(targetIds);
        access.requireComputers(user, targets);
        purgeExpired();

        String id = newId('f');
        Path dir = baseDir.resolve(id);
        Files.createDirectories(dir);
        Path stored = dir.resolve("file.bin");
        String sha;
        long size;
        try (InputStream in = file.getInputStream(); OutputStream out = Files.newOutputStream(stored)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[64 * 1024];
            long total = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_FILE_BYTES) throw ApiException.badRequest("File tối đa 50 MB");
                md.update(buf, 0, n);
                out.write(buf, 0, n);
            }
            sha = HexFormat.of().formatHex(md.digest());
            size = total;
        } catch (ApiException | IOException e) {
            deleteTree(dir);
            throw e;
        } catch (Exception e) {
            deleteTree(dir);
            throw new IOException("Không lưu được file", e);
        }
        if (size == 0) {
            deleteTree(dir);
            throw ApiException.badRequest("Chưa chọn file (hoặc file rỗng)");
        }

        // Đăng ký TRƯỚC khi gửi: Agent nhanh có thể tải ngay khi vừa nhận FILE_PUSH
        Set<Integer> wanted = targets.stream().map(Computer::getId).collect(Collectors.toSet());
        Transfer t = new Transfer(id, name, size, sha, stored, wanted, Instant.now());
        transfers.put(id, t);
        String from = fullName(user);
        String detail = cut("file=" + name + ", size=" + size, 200);
        List<Integer> dispatched = new ArrayList<>();
        List<Integer> offline = new ArrayList<>();
        List<Integer> inExam = new ArrayList<>();
        for (Computer c0 : targets) {
            Computer c = computers.findById(c0.getId()).orElse(c0);
            ClientSession s = registry.get(c.getId());
            if (s == null || s.isClosed()) {
                offline.add(c.getId());
                continue;
            }
            if (c.getStatus() == ComputerStatus.IN_EXAM) {
                inExam.add(c.getId());
                continue;
            }
            if (!s.sendJson(Opcode.FILE_PUSH, filePayload(t, c.getId(), from))) {
                offline.add(c.getId());
                continue;
            }
            dispatched.add(c.getId());
            audit.log(user.id(), c.getId(), "SEND_FILE", detail);
        }
        if (dispatched.isEmpty()) {
            transfers.remove(id);
            deleteTree(dir);
        } else {
            transfers.put(id, new Transfer(id, name, size, sha, stored, Set.copyOf(dispatched), t.createdAt()));
        }
        log.info("SEND_FILE {} ({} B) bởi {}: {} máy, {} offline, {} đang thi", name, size, user.username(),
                dispatched.size(), offline.size(), inExam.size());
        return new FileResult(id, name, size, sorted(dispatched), sorted(offline), sorted(inExam));
    }

    /** Payload {@code FILE_PUSH} (docs/01 0x003C). */
    Map<String, Object> filePayload(Transfer t, int computerId, String from) {
        Map<String, Object> download = new LinkedHashMap<>();
        download.put("httpPort", httpPort);
        download.put("path", "/api/v1/agent/files/" + t.id());
        download.put("token", token(agentSecret, t.id(), computerId));
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("transferId", t.id());
        p.put("fileName", t.fileName());
        p.put("sizeBytes", t.size());
        p.put("sha256", t.sha256());
        p.put("from", from);
        p.put("download", download);
        return p;
    }

    /** {@code GET /api/v1/agent/files/{id}} (không JWT): đúng máy nhận + đúng token, còn hạn. Sai → 403 / 404. */
    public WorkspaceService.FileRef agentDownload(String transferId, Integer computerId, String token) {
        Transfer t = transferId == null ? null : transfers.get(transferId);
        if (t == null || expired(t.createdAt(), FILE_TTL) || !Files.isRegularFile(t.file())) {
            throw ApiException.notFound("File không còn trên máy chủ");
        }
        if (computerId == null || !t.targets().contains(computerId) || !tokenMatches(agentSecret, t.id(), computerId, token)) {
            throw ApiException.forbidden("Token không hợp lệ");
        }
        return new WorkspaceService.FileRef(t.file(), t.fileName());
    }

    /** {@code FILE_STATUS} (A→S): state SAVED / FAILED của máy có trong lượt gửi → sự kiện FILE_STATUS. */
    public void onFileStatus(Integer computerId, JsonNode n) {
        String id = text(n, "transferId", 20);
        if (id == null || computerId == null) return;
        Transfer t = transfers.get(id);
        if (t == null || !t.targets().contains(computerId)) return;
        String state = text(n, "state", 10);
        if (!"SAVED".equals(state) && !"FAILED".equals(state)) return;
        String detail = text(n, "detail", 200);
        computers.findById(computerId).ifPresent(c -> {
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("transferId", id);
            extra.put("fileName", t.fileName());
            extra.put("state", state);
            extra.put("detail", detail);
            events.publish("FILE_STATUS", c, extra);
        });
        if ("FAILED".equals(state)) log.warn("{} không nhận được file {}: {}", computerId, t.fileName(), detail);
    }

    /**
     * Tên file an toàn trên Windows: bỏ thư mục, ký tự cấm {@code <>:"/\|?*} + điều khiển → {@code _}, bỏ dấu cách / chấm
     * ở hai đầu, tên thiết bị (CON, NUL…) thêm {@code _}, tối đa 120 ký tự (giữ phần mở rộng). Trống → {@code file}.
     * Giữ chữ tiếng Việt.
     */
    public static String cleanFileName(String original) {
        String s = original == null ? "" : original;
        int slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
        if (slash >= 0) s = s.substring(slash + 1);
        s = BAD_NAME_CHARS.matcher(s).replaceAll("_").strip();
        s = s.replaceAll("^[ .]+|[ .]+$", "");
        if (s.isEmpty()) return "file";
        int dot = s.lastIndexOf('.');
        String base = dot > 0 ? s.substring(0, dot) : s;
        String ext = dot > 0 ? s.substring(dot) : "";
        if (RESERVED.contains(base.toUpperCase(Locale.ROOT))) base = "_" + base;
        if (ext.length() > 20) {
            base = base + ext;
            ext = "";
        }
        int room = MAX_FILE_NAME - ext.length();
        if (base.length() > room) base = base.substring(0, room).strip();
        return base.isEmpty() ? "file" + ext : base + ext;
    }

    // ================================================================== token HMAC (docs/01 0x003C)

    /** 32 ký tự hex đầu của HMAC-SHA256(secret, "file:&lt;transferId&gt;:&lt;computerId&gt;"). */
    public static String token(String secret, String transferId, int computerId) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] h = mac.doFinal(("file:" + transferId + ":" + computerId).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(h).substring(0, 32);
        } catch (Exception e) {
            throw new IllegalStateException("Không tính được HMAC", e);
        }
    }

    static boolean tokenMatches(String secret, String transferId, int computerId, String given) {
        if (given == null || secret == null || secret.isEmpty()) return false;
        byte[] a = token(secret, transferId, computerId).getBytes(StandardCharsets.US_ASCII);
        byte[] b = given.trim().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII);
        return MessageDigest.isEqual(a, b);
    }

    // ================================================================== nội bộ

    /** Gửi 1 gói JSON tới các máy online, không đang thi; audit từng máy đã gửi. */
    private ActionResult send(List<Computer> targets, int opcode, Map<String, Object> payload, AuthUser user,
                              String action, String detail) {
        List<Integer> dispatched = new ArrayList<>();
        List<Integer> offline = new ArrayList<>();
        List<Integer> inExam = new ArrayList<>();
        for (Computer c0 : targets) {
            Computer c = computers.findById(c0.getId()).orElse(c0); // trạng thái mới nhất
            ClientSession s = registry.get(c.getId());
            if (s == null || s.isClosed()) {
                offline.add(c.getId());
                continue;
            }
            if (c.getStatus() == ComputerStatus.IN_EXAM) {
                inExam.add(c.getId());
                continue;
            }
            if (!s.sendJson(opcode, payload)) {
                offline.add(c.getId());
                continue;
            }
            dispatched.add(c.getId());
            audit.log(user.id(), c.getId(), action, detail);
        }
        return new ActionResult(null, sorted(dispatched), sorted(offline), sorted(inExam));
    }

    private List<Computer> requireTargets(List<Integer> requested) {
        if (requested == null || requested.isEmpty()) throw ApiException.badRequest("targetComputerIds không được rỗng");
        Set<Integer> ids = new LinkedHashSet<>(requested);
        if (ids.contains(null)) throw ApiException.badRequest("targetComputerIds chứa giá trị null");
        List<Computer> targets = computers.findAllById(ids);
        if (targets.size() != ids.size()) {
            Set<Integer> found = targets.stream().map(Computer::getId).collect(Collectors.toSet());
            ids.removeAll(found);
            throw ApiException.badRequest("Không tồn tại máy: " + ids);
        }
        return targets;
    }

    private String fullName(AuthUser user) {
        return users.findById(user.id()).map(u -> u.getFullName()).filter(n -> n != null && !n.isBlank())
                .orElse(user.username());
    }

    /** Hết hạn → quên lượt chạy; xóa file đã gửi quá 24 giờ. */
    @Scheduled(fixedDelay = 3_600_000, initialDelay = 3_600_000)
    public void purgeExpired() {
        launches.values().removeIf(l -> expired(l.createdAt(), LAUNCH_TTL));
        for (Transfer t : List.copyOf(transfers.values())) {
            if (expired(t.createdAt(), FILE_TTL) && transfers.remove(t.id(), t)) {
                deleteTree(t.file().getParent());
            }
        }
    }

    private static boolean expired(Instant created, Duration ttl) {
        return Instant.now().isAfter(created.plus(ttl));
    }

    private static String newId(char prefix) {
        byte[] b = new byte[6];
        RANDOM.nextBytes(b);
        return prefix + "-" + HexFormat.of().formatHex(b);
    }

    private static String text(JsonNode n, String field, int max) {
        JsonNode v = n == null ? null : n.get(field);
        if (v == null || !v.isTextual()) return null;
        String s = v.asText().trim();
        if (s.isEmpty()) return null;
        return s.length() > max ? s.substring(0, max) : s;
    }

    static boolean isId(String s) {
        return s != null && ID.matcher(s).matches();
    }

    private static String cut(String s, int max) {
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static List<Integer> sorted(List<Integer> ids) {
        List<Integer> l = new ArrayList<>(ids);
        Collections.sort(l);
        return l;
    }

    private static void deleteTree(Path dir) {
        if (dir == null || !Files.exists(dir)) return;
        try (Stream<Path> walk = Files.walk(dir)) {
            walk.sorted(Comparator.reverseOrder()).forEach(p -> {
                try {
                    Files.deleteIfExists(p);
                } catch (IOException ignored) {
                    // file đang bị đọc – lần dọn sau xóa tiếp
                }
            });
        } catch (IOException e) {
            log.debug("Không dọn được {}: {}", dir, e.toString());
        }
    }
}
