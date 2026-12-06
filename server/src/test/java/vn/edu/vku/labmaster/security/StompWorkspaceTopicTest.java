package vn.edu.vku.labmaster.security;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.entity.Role;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.entity.Workspace;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.service.AuditService;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

/** v1.10: /topic/workspaces/{id}/progress – danh sách trắng + phạm vi phòng của bài tập (như /topic/exams/**). */
class StompWorkspaceTopicTest {

    @Test
    void parse_strict() {
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/5/progress"))
                .isEqualTo(new StompDestinations.Target(StompDestinations.Kind.WORKSPACE, 5));
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/*/progress")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/5")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/5/progress/x")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/abc/progress")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/1234567890/progress")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/**")).isNull();
    }

    @Test
    void subscribe_requiresAssignmentOfWorkspaceRoom() {
        RoomAccessService access = mock(RoomAccessService.class);
        when(access.canAccessWorkspace(5, 1)).thenReturn(true);
        when(access.canAccessWorkspace(5, 2)).thenReturn(false);
        StompAuthInterceptor i = new StompAuthInterceptor(mock(JwtService.class), access, new StompSessionUsers());
        assertThat(i.canSubscribe(5, "/topic/workspaces/1/progress")).isTrue();
        assertThat(i.canSubscribe(5, "/topic/workspaces/2/progress")).isFalse();
    }

    @Test
    void roomAccessService_canAccessWorkspace_usesWorkspaceRoom() {
        UserRepository users = mock(UserRepository.class);
        RoomAssignmentRepository assignments = mock(RoomAssignmentRepository.class);
        WorkspaceRepository workspaces = mock(WorkspaceRepository.class);
        User u = mock(User.class);
        when(u.getRole()).thenReturn(Role.ROLE_TEACHER);
        when(users.findById(3)).thenReturn(Optional.of(u));
        when(assignments.findRoomIdsByUserId(3)).thenReturn(List.of(1));
        Workspace inRoom1 = new Workspace();
        inRoom1.setRoomId(1);
        Workspace inRoom2 = new Workspace();
        inRoom2.setRoomId(2);
        ReflectionTestUtils.setField(inRoom1, "id", 10);
        ReflectionTestUtils.setField(inRoom2, "id", 11);
        when(workspaces.findById(10)).thenReturn(Optional.of(inRoom1));
        when(workspaces.findById(11)).thenReturn(Optional.of(inRoom2));
        RoomAccessService svc = new RoomAccessService(users, assignments, mock(ComputerRepository.class),
                mock(ComputerRoomRepository.class), mock(ExamRepository.class), mock(AuditService.class),
                mock(ApplicationEventPublisher.class), System::currentTimeMillis);
        svc.setWorkspaces(workspaces);
        assertThat(svc.canAccessWorkspace(3, 10)).isTrue();
        assertThat(svc.canAccessWorkspace(3, 11)).isFalse();
        assertThat(svc.canAccessWorkspace(3, 99)).isFalse();
        assertThat(svc.canAccessWorkspace(null, 10)).isFalse();
    }
}
