package vn.edu.vku.labmaster.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.RosterDtos.*;
import vn.edu.vku.labmaster.dto.SessionDtos.SessionDto;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.ClassSessionService;
import vn.edu.vku.labmaster.service.ParticipantService;
import vn.edu.vku.labmaster.service.StudentClassService;

import java.util.List;

/**
 * v1.8 – lớp, danh sách lớp (quyền theo owner: ADMIN mọi lớp, TEACHER lớp mình tạo, khác → 404), mã phòng và người vào
 * buổi (quyền ROOM: buổi không tồn tại → 404, phòng không được phân công → 403). docs/03 Mục 14.
 */
@RestController
@RequestMapping("/api/v1")
public class RosterController {

    private final StudentClassService classes;
    private final ClassSessionService sessions;
    private final ParticipantService participants;
    private final RoomAccessService access;

    public RosterController(StudentClassService classes, ClassSessionService sessions, ParticipantService participants,
                            RoomAccessService access) {
        this.classes = classes;
        this.sessions = sessions;
        this.participants = participants;
        this.access = access;
    }

    // ---- 14.1 lớp

    @GetMapping("/classes")
    public List<ClassDto> list(@AuthenticationPrincipal AuthUser user) {
        return classes.list(user);
    }

    @PostMapping("/classes")
    public ResponseEntity<ClassDto> create(@RequestBody(required = false) ClassRequest req, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        return ResponseEntity.status(HttpStatus.CREATED).body(classes.create(req, user));
    }

    @PutMapping("/classes/{id}")
    public ClassDto update(@PathVariable Integer id, @RequestBody(required = false) ClassRequest req,
                           @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        return classes.update(id, req, user);
    }

    @DeleteMapping("/classes/{id}")
    public ResponseEntity<Void> delete(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        classes.delete(id, user);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/classes/{id}/activation-code")
    public ClassDto rotateActivationCode(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        return classes.rotateActivationCode(id, user);
    }

    // ---- 14.2 danh sách lớp

    @GetMapping("/classes/{id}/students")
    public List<StudentDto> students(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        return classes.students(id, user);
    }

    @PostMapping("/classes/{id}/students")
    public ResponseEntity<StudentDto> addStudent(@PathVariable Integer id, @RequestBody(required = false) StudentRequest req,
                                                 @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        return ResponseEntity.status(HttpStatus.CREATED).body(classes.addStudent(id, req, user));
    }

    @PostMapping("/classes/{id}/students/import")
    public ImportResult importStudents(@PathVariable Integer id, @RequestBody(required = false) ImportRequest req,
                                       @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        return classes.importStudents(id, req, user);
    }

    @DeleteMapping("/classes/{id}/students/{studentId}")
    public ResponseEntity<Void> deleteStudent(@PathVariable Integer id, @PathVariable Integer studentId,
                                              @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        classes.deleteStudent(id, studentId, user);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/classes/{id}/students/{studentId}/reset-pin")
    public StudentDto resetPin(@PathVariable Integer id, @PathVariable Integer studentId, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        return classes.resetPin(id, studentId, user);
    }

    // ---- 14.3 mã phòng, 14.4 người vào buổi

    @PostMapping("/sessions/{id}/room-code")
    public SessionDto rotateRoomCode(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        requireSessionRoom(id, user);
        return sessions.rotateRoomCode(id, user.id());
    }

    @GetMapping("/sessions/{id}/participants")
    public List<ParticipantDto> participants(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        requireSessionRoom(id, user);
        return participants.list(id);
    }

    @PostMapping("/sessions/{id}/participants/{pid}/admit")
    public List<ParticipantDto> admit(@PathVariable Integer id, @PathVariable Integer pid, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        requireSessionRoom(id, user);
        return participants.admit(id, pid, user.id());
    }

    @PostMapping("/sessions/{id}/participants/{pid}/reject")
    public List<ParticipantDto> reject(@PathVariable Integer id, @PathVariable Integer pid, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        requireSessionRoom(id, user);
        return participants.reject(id, pid, user.id());
    }

    private void requireSessionRoom(Integer id, AuthUser user) {
        ClassSession s = sessions.require(id);
        access.checkRoom(user, s.getRoomId());
    }
}
