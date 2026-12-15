package vn.edu.vku.labmaster.controller;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;

import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.fail;

/**
 * v1.14 (ADR-018) – tách nghiệp vụ: ADMIN đọc được dữ liệu đào tạo nhưng KHÔNG điều hành giảng dạy (ký hiệu
 * {@code TEACHING}, docs/03 Mục 0). Không cần CSDL / ApplicationContext: dựng controller bằng mock rồi gọi thẳng.
 *
 * <ul>
 *   <li>Mọi endpoint ghi (POST/PUT/DELETE) của các controller giảng dạy phải được phân loại: TEACHING hoặc miễn
 *       (danh sách bên dưới) – thêm endpoint ghi mới mà quên phân loại → test đỏ.</li>
 *   <li>Endpoint TEACHING gọi bằng ADMIN → 403 FORBIDDEN với đúng message, và KHÔNG đụng tới bất kỳ dependency nào
 *       (guard chạy trước kiểm phòng và mọi tác dụng phụ).</li>
 *   <li>Cùng endpoint gọi bằng TEACHER → không bị guard chặn (đi tiếp tới kiểm phòng / service).</li>
 * </ul>
 */
class TeachingGuardTest {

    static final AuthUser ADMIN = new AuthUser(1, "admin", "ROLE_ADMIN");
    static final AuthUser TEACHER = new AuthUser(2, "teacher", "ROLE_TEACHER");

    /** Controller → endpoint ghi bị chặn với ADMIN. */
    static final Map<Class<?>, Set<String>> TEACHING = Map.of(
            ExamController.class, Set.of("create", "start", "end", "createFromBank"), // v1.17: + từ ngân hàng
            QuestionBankController.class, Set.of("create", "update", "delete", "bulk", "importItems", "matrixCheck"), // v1.17
            WorkspaceController.class, Set.of("create", "start", "extend", "collect", "close", "delete"),
            RosterController.class, Set.of("create", "update", "delete", "rotateActivationCode", "addStudent",
                    "importStudents", "deleteStudent", "resetPin", "rotateRoomCode", "admit", "reject"),
            ClassReportController.class, Set.of("editRosterAttendance"),
            MessageController.class, Set.of("lower", "lowerAll"), // v1.22: markRead / send – ADMIN dùng hội thoại riêng của mình
            BroadcastController.class, Set.of("start"),
            RoomFeatureController.class, Set.of("startSession", "endSession", "editAttendance", "putPolicy", "putExceptions"),
            IntegrityController.class, Set.of("review", "verdict", "capture"), // v1.15
            GradingController.class, Set.of("putGrading", "runSolution", "regrade", "override", "analyze", "review")); // v1.16

    /** Endpoint ghi ADMIN vẫn được gọi: dừng phát khẩn cấp; sơ đồ phòng là hạ tầng; v1.22: hội thoại riêng với quản trị viên. */
    static final Map<Class<?>, Set<String>> EXEMPT = Map.of(
            BroadcastController.class, Set.of("stop"),
            MessageController.class, Set.of("markRead", "send"),
            RoomFeatureController.class, Set.of("putLayout"));

    // ------------------------------------------------------------------ helper

    @Test
    void requireTeaching_adminForbidden_teacherAndNullPass() {
        assertThatThrownBy(() -> RoomAccessService.requireTeaching(ADMIN))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.status()).isEqualTo(HttpStatus.FORBIDDEN);
                    assertThat(e.error()).isEqualTo("FORBIDDEN");
                    assertThat(e.getMessage())
                            .isEqualTo("Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện")
                            .isEqualTo(RoomAccessService.TEACHING_FORBIDDEN_MESSAGE);
                });
        RoomAccessService.requireTeaching(TEACHER);
        RoomAccessService.requireTeaching(null);
    }

    // ------------------------------------------------------------------ phân loại đủ

    @Test
    void everyMutationOfTeachingControllers_isClassified() {
        for (Class<?> c : TEACHING.keySet()) {
            Set<String> mutations = new TreeSet<>();
            for (Method m : c.getDeclaredMethods()) if (isMutation(m)) mutations.add(m.getName());
            Set<String> expected = new TreeSet<>(TEACHING.get(c));
            expected.addAll(EXEMPT.getOrDefault(c, Set.of()));
            assertThat(mutations).as("Endpoint ghi của %s phải nằm trong TEACHING hoặc EXEMPT", c.getSimpleName())
                    .isEqualTo(expected);
        }
    }

    private static boolean isMutation(Method m) {
        if (m.isAnnotationPresent(PostMapping.class) || m.isAnnotationPresent(PutMapping.class)
                || m.isAnnotationPresent(DeleteMapping.class) || m.isAnnotationPresent(PatchMapping.class)) return true;
        RequestMapping rm = m.getAnnotation(RequestMapping.class);
        return rm != null && (rm.method().length == 0 || Arrays.stream(rm.method()).anyMatch(x -> !"GET".equals(x.name())));
    }

    // ------------------------------------------------------------------ hành vi

    @Test
    void admin_isRejectedBeforeAnyDependencyIsTouched() throws Exception {
        int checked = 0;
        for (var e : TEACHING.entrySet()) {
            for (String name : e.getValue()) {
                List<Object> deps = new ArrayList<>();
                Object controller = build(e.getKey(), deps);
                Method m = method(e.getKey(), name);
                try {
                    m.invoke(controller, args(m, ADMIN));
                    fail(e.getKey().getSimpleName() + "." + name + " không chặn ADMIN");
                } catch (InvocationTargetException ex) {
                    assertThat(ex.getCause()).as(e.getKey().getSimpleName() + "." + name)
                            .isInstanceOfSatisfying(ApiException.class, a -> {
                                assertThat(a.status()).isEqualTo(HttpStatus.FORBIDDEN);
                                assertThat(a.error()).isEqualTo("FORBIDDEN");
                                assertThat(a.getMessage()).isEqualTo(RoomAccessService.TEACHING_FORBIDDEN_MESSAGE);
                            });
                }
                for (Object d : deps) {
                    assertThat(Mockito.mockingDetails(d).getInvocations())
                            .as("%s.%s: guard phải chạy trước kiểm phòng / service", e.getKey().getSimpleName(), name)
                            .isEmpty();
                }
                checked++;
            }
        }
        assertThat(checked).isEqualTo(45); // v1.22: −2 (tin nhắn: ADMIN có hội thoại riêng)
    }

    @Test
    void teacher_passesGuard_andReachesRoomCheckOrService() throws Exception {
        for (var e : TEACHING.entrySet()) {
            for (String name : e.getValue()) {
                List<Object> deps = new ArrayList<>();
                Object controller = build(e.getKey(), deps);
                Method m = method(e.getKey(), name);
                try {
                    m.invoke(controller, args(m, TEACHER));
                } catch (InvocationTargetException ex) {
                    // mock trả null có thể làm service ném lỗi khác – miễn KHÔNG phải lỗi TEACHING
                    if (ex.getCause() instanceof ApiException a) {
                        assertThat(a.getMessage()).as(e.getKey().getSimpleName() + "." + name)
                                .isNotEqualTo(RoomAccessService.TEACHING_FORBIDDEN_MESSAGE);
                    }
                }
                boolean touched = deps.stream().anyMatch(d -> !Mockito.mockingDetails(d).getInvocations().isEmpty());
                assertThat(touched).as("%s.%s: TEACHER phải đi tiếp tới kiểm phòng / service", e.getKey().getSimpleName(), name)
                        .isTrue();
            }
        }
    }

    @Test
    void exemptEndpoints_doNotBlockAdmin() throws Exception {
        for (var e : EXEMPT.entrySet()) {
            for (String name : e.getValue()) {
                Object controller = build(e.getKey(), new ArrayList<>());
                Method m = method(e.getKey(), name);
                Object[] a = args(m, ADMIN);
                // X-Client-Id cho broadcast/stop
                for (int i = 0; i < a.length; i++) if (m.getParameterTypes()[i] == String.class) a[i] = "client-1";
                try {
                    m.invoke(controller, a);
                } catch (InvocationTargetException ex) {
                    if (ex.getCause() instanceof ApiException x) {
                        assertThat(x.getMessage()).as(e.getKey().getSimpleName() + "." + name)
                                .isNotEqualTo(RoomAccessService.TEACHING_FORBIDDEN_MESSAGE);
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------------ dựng controller bằng mock

    private static Object build(Class<?> c, List<Object> deps) throws Exception {
        Constructor<?> k = Arrays.stream(c.getConstructors()).max(Comparator.comparingInt(Constructor::getParameterCount))
                .orElseThrow();
        Object[] a = new Object[k.getParameterCount()];
        for (int i = 0; i < a.length; i++) {
            a[i] = Mockito.mock(k.getParameterTypes()[i]);
            deps.add(a[i]);
        }
        return k.newInstance(a);
    }

    private static Method method(Class<?> c, String name) {
        return Arrays.stream(c.getDeclaredMethods()).filter(m -> m.getName().equals(name) && isMutation(m)).findFirst()
                .orElseThrow(() -> new AssertionError(c.getSimpleName() + "." + name + " không tồn tại"));
    }

    private static Object[] args(Method m, AuthUser user) {
        Class<?>[] t = m.getParameterTypes();
        Object[] a = new Object[t.length];
        for (int i = 0; i < t.length; i++) {
            if (t[i] == AuthUser.class) a[i] = user;
            else if (t[i] == Integer.class || t[i] == int.class) a[i] = 1;
            else if (t[i] == boolean.class) a[i] = false;
            else if (t[i] == String.class) a[i] = "x";
        }
        return a;
    }
}
