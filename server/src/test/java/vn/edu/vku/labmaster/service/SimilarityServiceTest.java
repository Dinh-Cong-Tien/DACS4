package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.entity.SimilarityLevel;
import vn.edu.vku.labmaster.entity.SimilarityReview;
import vn.edu.vku.labmaster.entity.WorkspaceSimilarity;
import vn.edu.vku.labmaster.security.StompDestinations;
import vn.edu.vku.labmaster.service.grading.SimilarityAnalyzer;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** v1.16 – phân tích lại GIỮ quyết định xem xét của giảng viên; đặt lại xem xét; topic grading. */
class SimilarityServiceTest {

    static final LocalDateTime T0 = LocalDateTime.of(2026, 12, 5, 9, 0);
    static final LocalDateTime T1 = LocalDateTime.of(2026, 12, 5, 10, 0);

    static WorkspaceSimilarity row(int a, int b, SimilarityLevel level, SimilarityReview review) {
        WorkspaceSimilarity w = new WorkspaceSimilarity(5, a, b);
        w.setStructural(new BigDecimal("0.900"));
        w.setVerbatim(new BigDecimal("0.900"));
        w.setLevel(level);
        w.setReasons(SimilarityService.reasonsJson(List.of()));
        w.setComputedAt(T0);
        SimilarityService.applyReview(w, review, review == SimilarityReview.PENDING ? null : "Giống do đề", 7, T0);
        return w;
    }

    static SimilarityAnalyzer.Pair pair(int a, int b, double s, SimilarityLevel level) {
        return new SimilarityAnalyzer.Pair(a, b, s, s / 2, level,
                List.of(new SimilarityAnalyzer.Reason("STRUCTURE", "Cấu trúc giống " + Math.round(s * 100) + "%")));
    }

    @Test
    void reanalysis_keepsReviews_updatesNumbers_dropsStalePairs() {
        WorkspaceSimilarity reviewed = row(1, 2, SimilarityLevel.HIGH, SimilarityReview.NOT_COPIED);
        WorkspaceSimilarity pending = row(1, 3, SimilarityLevel.REVIEW, SimilarityReview.PENDING);
        WorkspaceSimilarity reviewedNowNone = row(2, 3, SimilarityLevel.LOW, SimilarityReview.SUSPECTED);
        WorkspaceSimilarity gone = row(3, 9, SimilarityLevel.LOW, SimilarityReview.SUSPECTED); // máy 9 không còn trong kết quả

        SimilarityService.Merge m = SimilarityService.merge(5, List.of(
                pair(1, 2, 0.81, SimilarityLevel.REVIEW),
                pair(1, 3, 0.2, SimilarityLevel.NONE),
                pair(2, 3, 0.1, SimilarityLevel.NONE),
                pair(1, 4, 0.55, SimilarityLevel.LOW),
                pair(2, 4, 0.1, SimilarityLevel.NONE)), List.of(reviewed, pending, reviewedNowNone, gone), T1);

        assertThat(m.toSave()).contains(reviewed, reviewedNowNone);
        // số liệu / mức / lý do cập nhật, quyết định xem xét giữ nguyên
        assertThat(reviewed.getStructural()).isEqualByComparingTo("0.810");
        assertThat(reviewed.getLevel()).isEqualTo(SimilarityLevel.REVIEW);
        assertThat(reviewed.getReasons().get(0).get("code").asText()).isEqualTo("STRUCTURE");
        assertThat(reviewed.getReviewStatus()).isEqualTo(SimilarityReview.NOT_COPIED);
        assertThat(reviewed.getReviewNote()).isEqualTo("Giống do đề");
        assertThat(reviewed.getReviewedBy()).isEqualTo(7);
        assertThat(reviewed.getReviewedAt()).isEqualTo(T0);
        assertThat(reviewed.getComputedAt()).isEqualTo(T1);
        // cặp đã xem xét nay NONE → vẫn giữ (mức NONE), không mất quyết định
        assertThat(reviewedNowNone.getLevel()).isEqualTo(SimilarityLevel.NONE);
        assertThat(reviewedNowNone.getReviewStatus()).isEqualTo(SimilarityReview.SUSPECTED);
        // cặp mới mức LOW → thêm (PENDING); cặp NONE mới → không lưu
        WorkspaceSimilarity added = m.toSave().stream().filter(x -> x.getComputerA() == 1 && x.getComputerB() == 4)
                .findFirst().orElseThrow();
        assertThat(added.getReviewStatus()).isEqualTo(SimilarityReview.PENDING);
        assertThat(m.toSave()).noneMatch(x -> x.getComputerA() == 2 && x.getComputerB() == 4);
        // chưa xem xét + NONE → xóa; không còn trong kết quả → xóa
        assertThat(m.toDelete()).containsExactlyInAnyOrder(pending, gone);
    }

    @Test
    void merge_normalizesPairOrder() {
        SimilarityService.Merge m = SimilarityService.merge(5, List.of(pair(8, 3, 0.7, SimilarityLevel.REVIEW)), List.of(), T1);
        assertThat(m.toSave()).singleElement().satisfies(x -> {
            assertThat(x.getComputerA()).isEqualTo(3);
            assertThat(x.getComputerB()).isEqualTo(8);
        });
    }

    @Test
    void review_resetClearsReviewer() {
        WorkspaceSimilarity w = row(1, 2, SimilarityLevel.HIGH, SimilarityReview.SUSPECTED);
        assertThat(w.getReviewedBy()).isEqualTo(7);
        SimilarityService.applyReview(w, SimilarityReview.PENDING, null, 9, T1);
        assertThat(w.getReviewStatus()).isEqualTo(SimilarityReview.PENDING);
        assertThat(w.getReviewedBy()).isNull();
        assertThat(w.getReviewedAt()).isNull();
    }

    @Test
    void levelOrder() {
        assertThat(SimilarityService.rank(SimilarityLevel.HIGH)).isLessThan(SimilarityService.rank(SimilarityLevel.REVIEW));
        assertThat(SimilarityService.rank(SimilarityLevel.REVIEW)).isLessThan(SimilarityService.rank(SimilarityLevel.LOW));
    }

    @Test
    void gradingTopic_whitelistedWithWorkspaceScope() {
        assertThat(GradingService.topic(5)).isEqualTo("/topic/workspaces/5/grading");
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/5/grading"))
                .isEqualTo(new StompDestinations.Target(StompDestinations.Kind.WORKSPACE, 5));
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/5/grading/x")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/workspaces/*/grading")).isNull();
    }
}
