package vn.edu.vku.labmaster.service;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.RosterDtos.*;
import vn.edu.vku.labmaster.entity.Student;
import vn.edu.vku.labmaster.entity.StudentClass;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.StudentClassRepository;
import vn.edu.vku.labmaster.repository.StudentRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;

import java.util.*;

/**
 * Lớp + danh sách lớp (v1.8 – docs/03 Mục 14.1–14.2). Quyền: ADMIN mọi lớp; TEACHER chỉ lớp mình tạo (owner_id) – lớp
 * của người khác → 404 (không lộ là lớp có tồn tại).
 */
@Service
public class StudentClassService {

    static final int MAX_IMPORT_ROWS = 1000;
    static final String BAD_CODE = "Mã chỉ gồm chữ, số, . _ - (1–20 ký tự)";

    private final StudentClassRepository classes;
    private final StudentRepository students;
    private final UserRepository users;
    private final AuditService audit;

    public StudentClassService(StudentClassRepository classes, StudentRepository students, UserRepository users,
                               AuditService audit) {
        this.classes = classes;
        this.students = students;
        this.users = users;
        this.audit = audit;
    }

    // ------------------------------------------------------------------ lớp

    public List<ClassDto> list(AuthUser user) {
        List<StudentClass> all = user.isAdmin() ? classes.findAllByOrderByNameAscIdAsc()
                : classes.findByOwnerIdOrderByNameAscIdAsc(user.id());
        return all.stream().map(this::toDto).toList();
    }

    public ClassDto create(ClassRequest req, AuthUser user) {
        String name = validName(req == null ? null : req.name());
        StudentClass c = classes.save(new StudentClass(name, uniqueActivationCode(), user.id()));
        audit.log(user.id(), null, "CLASS_CREATE", describe(c));
        return toDto(c);
    }

    public ClassDto update(Integer id, ClassRequest req, AuthUser user) {
        StudentClass c = require(user, id);
        c.setName(validName(req == null ? null : req.name()));
        c = classes.save(c);
        audit.log(user.id(), null, "CLASS_UPDATE", describe(c));
        return toDto(c);
    }

    public void delete(Integer id, AuthUser user) {
        StudentClass c = require(user, id);
        classes.delete(c); // DB: students ON DELETE CASCADE; class_sessions.class_id → NULL
        audit.log(user.id(), null, "CLASS_DELETE", describe(c));
    }

    public ClassDto rotateActivationCode(Integer id, AuthUser user) {
        StudentClass c = require(user, id);
        c.setActivationCode(uniqueActivationCode());
        c = classes.save(c);
        audit.log(user.id(), null, "CLASS_CODE_ROTATE", describe(c));
        return toDto(c);
    }

    /** Lớp không tồn tại hoặc không được phép (TEACHER, lớp người khác) → 404. */
    public StudentClass require(AuthUser user, Integer id) {
        StudentClass c = id == null ? null : classes.findById(id).orElse(null);
        if (c == null || !(user.isAdmin() || Objects.equals(c.getOwnerId(), user.id()))) {
            throw ApiException.notFound("Không tìm thấy lớp #" + id);
        }
        return c;
    }

    // ------------------------------------------------------------------ danh sách lớp

    public List<StudentDto> students(Integer classId, AuthUser user) {
        require(user, classId);
        return students.findByClassIdOrderByStudentCodeAsc(classId).stream().map(StudentClassService::toDto).toList();
    }

    public StudentDto addStudent(Integer classId, StudentRequest req, AuthUser user) {
        require(user, classId);
        String code = RosterCodes.studentCode(req == null ? null : req.studentCode());
        if (code == null) throw ApiException.badRequest(BAD_CODE);
        String name = validStudentName(req.fullName());
        if (name == null) throw ApiException.badRequest("Họ tên 1–100 ký tự");
        if (students.findByClassIdAndStudentCode(classId, code).isPresent()) throw duplicate(code);
        try {
            return toDto(students.saveAndFlush(new Student(classId, code, name)));
        } catch (DataIntegrityViolationException e) {
            throw duplicate(code);
        }
    }

    /**
     * Nhập danh sách: dòng sai → skipped (không hỏng cả lô); mã đã có → cập nhật họ tên (giữ PIN; chỉ đếm updated khi
     * họ tên thật sự đổi); mã lặp trong cùng file → dòng sau bị bỏ qua; replace → xóa người không có trong file.
     */
    public ImportResult importStudents(Integer classId, ImportRequest req, AuthUser user) {
        StudentClass c = require(user, classId);
        if (req == null || req.rows() == null) throw ApiException.badRequest("Thiếu danh sách rows");
        if (req.rows().size() > MAX_IMPORT_ROWS) throw ApiException.badRequest("Tối đa " + MAX_IMPORT_ROWS + " dòng / lần");
        Map<String, Student> existing = new HashMap<>();
        for (Student s : students.findByClassIdOrderByStudentCodeAsc(classId)) existing.put(s.getStudentCode(), s);

        List<SkippedRow> skipped = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        List<Student> toSave = new ArrayList<>();
        int added = 0, updated = 0;
        for (int i = 0; i < req.rows().size(); i++) {
            ImportRow r = req.rows().get(i);
            String raw = r == null ? null : r.studentCode();
            String code = RosterCodes.studentCode(raw);
            if (code == null) {
                skipped.add(new SkippedRow(i + 1, raw, BAD_CODE));
                continue;
            }
            String name = validStudentName(r.fullName());
            if (name == null) {
                skipped.add(new SkippedRow(i + 1, raw, "Họ tên 1–100 ký tự"));
                continue;
            }
            if (!seen.add(code)) {
                skipped.add(new SkippedRow(i + 1, raw, "Mã bị lặp trong danh sách"));
                continue;
            }
            Student cur = existing.get(code);
            if (cur == null) {
                toSave.add(new Student(classId, code, name));
                added++;
            } else if (!cur.getFullName().equals(name)) {
                cur.setFullName(name);
                toSave.add(cur);
                updated++;
            }
        }
        List<Student> toRemove = new ArrayList<>();
        if (Boolean.TRUE.equals(req.replace())) {
            for (Student s : existing.values()) if (!seen.contains(s.getStudentCode())) toRemove.add(s);
        }
        if (!toRemove.isEmpty()) students.deleteAll(toRemove);
        if (!toSave.isEmpty()) students.saveAll(toSave);
        audit.log(user.id(), null, "CLASS_IMPORT", "class=#" + c.getId() + ", added=" + added + ", updated=" + updated
                + ", removed=" + toRemove.size() + ", skipped=" + skipped.size());
        return new ImportResult(added, updated, toRemove.size(), skipped);
    }

    public void deleteStudent(Integer classId, Integer studentId, AuthUser user) {
        require(user, classId);
        students.delete(requireStudent(classId, studentId));
    }

    public StudentDto resetPin(Integer classId, Integer studentId, AuthUser user) {
        require(user, classId);
        Student s = requireStudent(classId, studentId);
        s.resetPin();
        s = students.save(s);
        audit.log(user.id(), null, "STUDENT_RESET_PIN", "class=#" + classId + ", " + s.getStudentCode());
        return toDto(s);
    }

    // ------------------------------------------------------------------ helpers

    private Student requireStudent(Integer classId, Integer studentId) {
        return students.findById(studentId).filter(s -> s.getClassId().equals(classId))
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy người #" + studentId + " trong lớp"));
    }

    private String uniqueActivationCode() {
        for (int i = 0; i < 20; i++) {
            String code = RosterCodes.random(RosterCodes.ACTIVATION_CODE_LEN);
            if (!classes.existsByActivationCode(code)) return code;
        }
        throw new IllegalStateException("Không sinh được mã kích hoạt duy nhất");
    }

    private static String validName(String name) {
        String t = name == null ? "" : name.trim();
        if (t.isEmpty() || t.length() > 100) throw ApiException.badRequest("Tên lớp 1–100 ký tự");
        return t;
    }

    static String validStudentName(String name) {
        String t = name == null ? "" : name.trim().replaceAll("\\s+", " ");
        return t.isEmpty() || t.length() > 100 ? null : t;
    }

    private static ApiException duplicate(String code) {
        return ApiException.conflict("DUPLICATE", "Mã " + code + " đã có trong lớp");
    }

    private static String describe(StudentClass c) {
        return "class=#" + c.getId() + " \"" + c.getName() + "\"";
    }

    ClassDto toDto(StudentClass c) {
        String owner = c.getOwnerId() == null ? null : users.findById(c.getOwnerId()).map(User::getUsername).orElse(null);
        return new ClassDto(c.getId(), c.getName(), RosterCodes.display(c.getActivationCode()), owner,
                students.countByClassId(c.getId()), students.countByClassIdAndPinHashIsNotNull(c.getId()), c.getCreatedAt());
    }

    static StudentDto toDto(Student s) {
        return new StudentDto(s.getId(), s.getStudentCode(), s.getFullName(), s.isActivated(), s.getActivatedAt());
    }
}
