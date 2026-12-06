package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ExamDtos.CreatedExam;
import vn.edu.vku.labmaster.dto.ExamDtos.FromBankRequest;
import vn.edu.vku.labmaster.dto.ExamDtos.MatrixRow;
import vn.edu.vku.labmaster.dto.QuestionBankDtos.*;
import vn.edu.vku.labmaster.entity.ExamStatus;
import vn.edu.vku.labmaster.entity.QuestionBankItem;
import vn.edu.vku.labmaster.repository.QuestionBankRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static vn.edu.vku.labmaster.service.ExamLogicTest.json;

/** v1.17 – ngân hàng câu hỏi: quyền chủ câu hỏi, trùng, nhập, thao tác hàng loạt, tạo đề từ ngân hàng (mock repo). */
class QuestionBankServiceTest {

    static final AuthUser ME = new AuthUser(2, "gv.an", "ROLE_TEACHER");
    static final AuthUser ADMIN = new AuthUser(1, "admin", "ROLE_ADMIN");
    static final String Q = "{\"question\":\"Cổng HTTP?\",\"options\":[\"A. 80\",\"B. 443\"],\"correctAnswer\":\"A\"}";

    QuestionBankRepository bank = mock(QuestionBankRepository.class);
    UserRepository users = mock(UserRepository.class);
    ExamService exams = mock(ExamService.class);
    AuditService audit = mock(AuditService.class);
    QuestionBankService svc;

    @BeforeEach
    void setUp() {
        svc = new QuestionBankService(bank, users, exams, audit);
        when(bank.saveAndFlush(any())).thenAnswer(inv -> {
            QuestionBankItem it = inv.getArgument(0);
            if (it.getId() == null) it.setId(500);
            return it;
        });
        when(bank.saveAll(anyList())).thenAnswer(inv -> {
            List<QuestionBankItem> l = inv.getArgument(0);
            int id = 600;
            for (QuestionBankItem it : l) if (it.getId() == null) it.setId(id++);
            return l;
        });
        when(bank.findFirstByOwnerIdAndContentHash(anyInt(), anyString())).thenReturn(Optional.empty());
    }

    static QuestionBankItem item(int id, Integer owner, String topic, String diff, boolean shared) {
        QuestionBankItem it = new QuestionBankItem();
        it.setId(id);
        it.setOwnerId(owner);
        it.setTopic(topic);
        it.setDifficulty(diff);
        it.setType("SINGLE");
        it.setContent(json(Q.replace("HTTP", "HTTP " + id)));
        it.setShared(shared);
        return it;
    }

    @Test
    void create_savesCleanContent_hashTypeAndAudit() {
        QuestionDto d = svc.create(new QuestionUpsert("  Mạng   máy tính ", "easy", true, json(Q)), ME);
        assertThat(d.id()).isEqualTo(500);
        assertThat(d.topic()).isEqualTo("Mạng máy tính");
        assertThat(d.difficulty()).isEqualTo("EASY");
        assertThat(d.type()).isEqualTo("SINGLE");
        assertThat(d.mine()).isTrue();
        assertThat(d.ownerUsername()).isEqualTo("gv.an");
        assertThat(d.correctRate()).isNull();
        assertThat(d.actualDifficulty()).isNull();
        assertThat(d.content().has("id")).isFalse();
        verify(audit).log(2, null, "QBANK_CREATE", "question=#500, topic=Mạng máy tính");
    }

    @Test
    void create_duplicateInOwnBank_is409WithExistingId() {
        when(bank.findFirstByOwnerIdAndContentHash(eq(2), anyString())).thenReturn(Optional.of(item(812, 2, "x", "EASY", false)));
        assertThatThrownBy(() -> svc.create(new QuestionUpsert("x", "EASY", false, json(Q)), ME))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.status()).isEqualTo(HttpStatus.CONFLICT);
                    assertThat(e.error()).isEqualTo("DUPLICATE");
                    assertThat(e.getMessage()).isEqualTo("Câu hỏi này đã có trong kho của bạn (#812)");
                });
        verify(bank, never()).saveAndFlush(any());
    }

    @Test
    void updateOrDelete_otherOwnersQuestion_is403_evenIfShared() {
        when(bank.findById(9)).thenReturn(Optional.of(item(9, 7, "x", "EASY", true)));
        for (Runnable r : List.<Runnable>of(
                () -> svc.update(9, new QuestionUpsert("x", "EASY", null, json(Q)), ME),
                () -> svc.delete(9, ME))) {
            assertThatThrownBy(r::run).isInstanceOfSatisfying(ApiException.class, e -> {
                assertThat(e.status()).isEqualTo(HttpStatus.FORBIDDEN);
                assertThat(e.error()).isEqualTo("FORBIDDEN");
                assertThat(e.getMessage()).isEqualTo(QuestionBankService.OWNER_ONLY)
                        .isEqualTo("Chỉ người tạo được sửa câu hỏi này");
            });
        }
        verify(bank, never()).delete(any());
        when(bank.findById(10)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> svc.delete(10, ME)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.status()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void update_ownQuestion_keepsStatsAndSharedWhenNull() {
        QuestionBankItem it = item(9, 2, "x", "EASY", true);
        it.setAttempts(20);
        it.setCorrectCount(5);
        when(bank.findById(9)).thenReturn(Optional.of(it));
        QuestionDto d = svc.update(9, new QuestionUpsert("y", "HARD", null, json(Q)), ME);
        assertThat(d.shared()).isTrue();
        assertThat(d.attempts()).isEqualTo(20);
        assertThat(d.correctRate()).isEqualTo(0.25);
        assertThat(d.actualDifficulty()).isEqualTo("HARD");
        assertThat(d.mismatch()).isFalse();
        verify(audit).log(2, null, "QBANK_UPDATE", "question=#9, topic=y");
    }

    @Test
    void list_scopeVisibilityMismatchAndPaging() {
        QuestionBankItem mine = item(1, 2, "B", "HARD", false);
        QuestionBankItem mine2 = item(2, 2, "A", "EASY", false);
        mine2.setAttempts(10);
        mine2.setCorrectCount(1); // gắn Dễ, thực tế Khó → lệch
        QuestionBankItem shared = item(3, 7, "A", "MEDIUM", true);
        when(bank.findVisible(2, false)).thenReturn(List.of(mine, mine2, shared));
        when(users.findAllById(any())).thenReturn(List.of());
        QuestionPage all = svc.list(ME, null, null, null, null, null, null, null, null);
        assertThat(all.items()).extracting(QuestionDto::id).containsExactly(2, 3, 1); // topic, rồi EASY→HARD, rồi id
        assertThat(svc.list(ME, "mine", null, null, null, null, null, 0, 50).total()).isEqualTo(2);
        assertThat(svc.list(ME, "shared", null, null, null, null, null, 0, 50).items()).extracting(QuestionDto::id).containsExactly(3);
        assertThat(svc.list(ME, null, null, null, null, null, true, 0, 50).items()).extracting(QuestionDto::id).containsExactly(2);
        assertThat(svc.list(ME, null, " a ", null, null, null, null, 0, 50).total()).isEqualTo(2);
        assertThat(svc.list(ME, null, null, null, null, "http 3", null, 0, 50).items()).extracting(QuestionDto::id).containsExactly(3);
        QuestionPage p = svc.list(ME, null, null, null, null, null, null, 1, 2);
        assertThat(p.items()).extracting(QuestionDto::id).containsExactly(1);
        assertThat(p.total()).isEqualTo(3);
        assertThat(svc.list(ME, null, null, null, null, null, null, 0, 1000).size()).isEqualTo(200);
        assertThatThrownBy(() -> svc.list(ME, "everything", null, null, null, null, null, 0, 50)).isInstanceOf(ApiException.class);
    }

    @Test
    void bulk_onlyOwnQuestions_othersSkipped() {
        when(bank.findAllById(any())).thenReturn(List.of(item(1, 2, "x", "EASY", false), item(2, 7, "x", "EASY", true)));
        BulkResult r = svc.bulk(new BulkRequest(List.of(1, 2, 3), "SHARE", null), ME);
        assertThat(r.updated()).isEqualTo(1);
        assertThat(r.skipped()).isEqualTo(2);
        verify(audit).log(2, null, "QBANK_BULK", "action=SHARE, n=1");
        assertThatThrownBy(() -> svc.bulk(new BulkRequest(List.of(1), "SET_DIFFICULTY", "IMPOSSIBLE"), ME))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.bulk(new BulkRequest(List.of(1), "PUBLISH", null), ME)).isInstanceOf(ApiException.class);
    }

    @Test
    void import_validSavedDuplicatesAndErrorsReported() {
        String q2 = Q.replace("HTTP", "HTTPS");
        QuestionBankItem existing = item(812, 2, "x", "EASY", false);
        existing.setContentHash(QuestionBankService.contentHash("SINGLE", QuestionBankService.cleanContent(json(q2))));
        when(bank.findByOwnerIdAndContentHashIn(eq(2), any())).thenReturn(List.of(existing));
        ImportResult r = svc.importItems(new ImportRequest("Mạng", null, false, List.of(
                new ImportItem(null, "EASY", json(Q)),               // 0 hợp lệ
                new ImportItem(null, "EASY", json(Q)),               // 1 trùng dòng 0
                new ImportItem("Web", "HARD", json(q2)),             // 2 trùng kho (#812)
                new ImportItem(null, null, json(Q.replace("80", "81"))), // 3 thiếu độ khó
                new ImportItem("Web", "EASY", json("{\"question\":\"\"}")))), ME); // 4 lỗi nội dung
        assertThat(r.created()).isEqualTo(1);
        assertThat(r.duplicates()).extracting(ImportDuplicate::index).containsExactly(1, 2);
        assertThat(r.duplicates().get(0).existingId()).isEqualTo(600);
        assertThat(r.duplicates().get(1).existingId()).isEqualTo(812);
        assertThat(r.errors()).extracting(ImportError::index).containsExactly(3, 4);
        verify(audit).log(2, null, "QBANK_IMPORT", "created=1, duplicates=2, errors=2");
    }

    // ------------------------------------------------------------------ tạo đề từ ngân hàng

    static QuestionBankRepository.Brief brief(int id, Integer owner, String topic, String diff, boolean shared) {
        return new QuestionBankRepository.Brief() {
            public Integer getId() { return id; }
            public Integer getOwnerId() { return owner; }
            public String getTopic() { return topic; }
            public String getDifficulty() { return diff; }
            public String getType() { return "SINGLE"; }
            public boolean isShared() { return shared; }
        };
    }

    void bankWith(int easy, int hard) {
        List<QuestionBankRepository.Brief> b = new ArrayList<>();
        List<QuestionBankItem> items = new ArrayList<>();
        int id = 1;
        for (int i = 0; i < easy; i++, id++) { b.add(brief(id, 2, "Mạng máy tính", "EASY", false)); items.add(item(id, 2, "Mạng máy tính", "EASY", false)); }
        for (int i = 0; i < hard; i++, id++) { b.add(brief(id, 7, "Mạng máy tính", "HARD", true)); items.add(item(id, 7, "Mạng máy tính", "HARD", true)); }
        when(bank.findVisibleBrief(2, false)).thenReturn(b);
        when(bank.findByIdIn(any())).thenReturn(items);
        when(bank.findAllById(any())).thenReturn(items);
    }

    @Test
    void fromBank_overlapAndInsufficient_are400_noExamCreated() {
        bankWith(6, 3);
        assertThatThrownBy(() -> svc.createExam(new FromBankRequest(1, "Giữa kỳ", 30, List.of(
                new MatrixRow("Mạng máy tính", "EASY", 2, null), new MatrixRow("Mạng máy tính", null, 1, null)),
                "PER_MACHINE", null), ME)).hasMessage("Dòng 2 trùng phạm vi với dòng 1");
        assertThatThrownBy(() -> svc.createExam(new FromBankRequest(1, "Giữa kỳ", 30, List.of(
                new MatrixRow("Mạng máy tính", "HARD", 5, null)), "PER_MACHINE", null), ME))
                .hasMessage("Dòng 1 (Mạng máy tính · Khó): cần 5 câu, kho chỉ có 3");
        assertThatThrownBy(() -> svc.createExam(new FromBankRequest(1, "Giữa kỳ", 30, List.of(
                new MatrixRow("Mạng máy tính", "HARD", 1, null)), "VARIANTS", 9), ME)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.createExam(new FromBankRequest(1, "Giữa kỳ", 30, List.of(), "PER_MACHINE", null), ME))
                .isInstanceOf(ApiException.class);
        verify(exams, never()).createValidated(any(), any(), any(), any(), any(), any());
    }

    @Test
    void fromBank_buildsSectionsVariantsSource_viaCommonCreatePath() {
        bankWith(6, 3);
        when(exams.createValidated(any(), any(), any(), any(), any(), any())).thenReturn(new CreatedExam(77, ExamStatus.DRAFT));
        CreatedExam c = svc.createExam(new FromBankRequest(1, "Giữa kỳ", 30, List.of(
                new MatrixRow("mạng máy tính ", "EASY", 3, 1.5), new MatrixRow("Mạng máy tính", "HARD", 2, null)),
                "VARIANTS", 4), ME);
        assertThat(c.id()).isEqualTo(77);
        ArgumentCaptor<JsonNode> data = ArgumentCaptor.forClass(JsonNode.class);
        verify(exams).createValidated(eq(1), eq("Giữa kỳ"), eq(30), data.capture(), eq(ME),
                eq("source=BANK, mode=VARIANTS, variants=4, questions=5"));
        JsonNode clean = ExamValidator.validateExamData(data.getValue()); // validator chung chấp nhận
        assertThat(clean.path("questions").size()).isEqualTo(9);
        assertThat(clean.at("/sections/0/pick").asInt()).isEqualTo(3);
        assertThat(clean.at("/sections/1/questionIds").size()).isEqualTo(3);
        assertThat(clean.at("/questions/0/points").asDouble()).isEqualTo(1.5);
        assertThat(clean.at("/variants/count").asInt()).isEqualTo(4);
        assertThat(clean.at("/source/matrix/1/difficulty").asText()).isEqualTo("HARD");
    }

    @Test
    void matrixCheck_rowsAvailableTotals() {
        bankWith(6, 3);
        MatrixCheckResult r = svc.matrixCheck(new MatrixCheckRequest(List.of(
                new MatrixRow("Mạng máy tính", "EASY", 3, 2.0), new MatrixRow("Mạng máy tính", "HARD", 4, null))), ME);
        assertThat(r.rows()).extracting(MatrixRowCheck::available).containsExactly(6, 3);
        assertThat(r.rows().get(1).ok()).isFalse();
        assertThat(r.totalQuestions()).isEqualTo(7);
        assertThat(r.totalPoints()).isEqualTo(10.0); // 3×2 + 4×1
        assertThat(r.ok()).isFalse();
    }

    @Test
    void topics_groupCaseInsensitive_countsMine() {
        when(bank.findVisibleBrief(2, false)).thenReturn(List.of(
                brief(1, 2, "Mạng", "EASY", false), brief(2, 7, "mạng", "HARD", true), brief(3, 2, "CSDL", "MEDIUM", false)));
        var t = svc.topics(ME, null);
        assertThat(t).hasSize(2);
        assertThat(t.get(0).topic()).isEqualTo("CSDL");
        assertThat(t.get(1).total()).isEqualTo(2);
        assertThat(t.get(1).mine()).isEqualTo(1);
        assertThat(t.get(1).easy()).isEqualTo(1);
        assertThat(t.get(1).hard()).isEqualTo(1);
        // ADMIN đọc mọi câu
        when(bank.findVisibleBrief(1, true)).thenReturn(List.of(brief(9, 7, "Riêng", "EASY", false)));
        assertThat(svc.topics(ADMIN, "all")).hasSize(1);
    }
}
