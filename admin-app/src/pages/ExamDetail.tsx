import { ArrowDown, ArrowLeft, ArrowUp, BarChart3, Eye, Layers, ShieldCheck, CheckCircle2, ClipboardList, Clock, Download, FileDown, FileQuestion, FileSpreadsheet, Play, ShieldAlert, Square, Trophy, UserX } from 'lucide-react';
import { ExamPrintView, examPdfFileName } from '../components/ExamPrintView';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import { apiError, errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { AlertEvent, ExamAnalytics, ExamDetail as Exam, ExamResults, ExamStatusEvent, Submission, SubmissionEvent } from '../api/types';

/** Gộp bài nộp realtime vào bảng điểm (theo computerId, idempotent). */
function mergeSubs(r: ExamResults, subs: Iterable<Submission>): ExamResults {
  const byId = new Map(r.submissions.map((s) => [s.computerId, s]));
  for (const s of subs) byId.set(s.computerId, s);
  return { ...r, submissions: [...byId.values()], notSubmitted: r.notSubmitted.filter((x) => !byId.has(x.computerId)) };
}
import { ExamAnalyticsPanel } from '../components/ExamAnalyticsPanel';
import { ExamPreviewDialog, ExamSourceCard, VariantChip, VariantsTab, effectivePick, perMachineCount, type PreviewTarget } from '../components/ExamVariantsPanel';
import { examModeOf } from '../lib/examMatrix';
import { DIFFICULTY_LABEL, DIFFICULTY_TONE } from '../lib/questionBank';
import { IntegrityTab, RiskLevelBadge, VerdictBadge, useExamIntegrity } from '../components/IntegrityPanel';
import { finalScoreOf, mapLimit, riskLevelOf, violationDetailText } from '../lib/integrity';
import { ExamSummaryStrip, QuestionAnswers, QuestionImage, QuestionMeta } from '../components/ExamQuestionView';
import { ExamStatusPill } from '../components/StatusPill';
import { OversightCallout, useOversight } from '../components/Oversight';
import { listPathFor } from '../lib/training';
import { Badge, Button, Callout, ConfirmDialog, Empty, ErrorState, Loading, Page, PageHeader, Spinner, StatCard, Tabs, cx, toast } from '../components/ui';
import { useExamWatch } from '../hooks/useRoomFeed';
import { downloadCsv, slug, toCsv } from '../lib/csv';
import { summarizeExam } from '../lib/examStats';
import { buildExamSheets, examXlsxFileName } from '../lib/examXlsx';
import { downloadSheetsXlsx } from '../lib/reportXlsx';
import { fmtCountdown, fmtDateTime, fmtTime, VIOLATION_LABEL } from '../lib/format';
import { useAlerts } from '../store/alertStore';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';

type Tab = 'scores' | 'violations' | 'integrity' | 'missing' | 'analytics' | 'variants' | 'questions';

export default function ExamDetail() {
  const tm = useTerms();
  // ADMIN: chỉ xem (bắt đầu / kết thúc ca thi do giảng viên phụ trách thực hiện).
  const readOnly = useOversight();
  const raw = useParams().id ?? '';
  // Mã trong đường dẫn không phải số (gõ tay / link hỏng) → "Không tìm thấy", không gọi API / đăng ký kênh với NaN
  const id = /^\d+$/.test(raw) ? Number(raw) : NaN;
  const validId = Number.isFinite(id);
  const [exam, setExam] = useState<Exam | null>(null);
  const [results, setResults] = useState<ExamResults | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [tab, setTab] = useState<Tab>('scores');
  const [confirm, setConfirm] = useState<'start' | 'end' | null>(null);
  const [busy, setBusy] = useState(false);
  const [dispatchInfo, setDispatchInfo] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [endingAt, setEndingAt] = useState<number | null>(null);
  const [sort, setSort] = useState<'time' | 'score' | 'name'>('time');
  const computers = useComputers((s) => s.computers);
  // Bài nộp nhận qua STOMP được giữ lại để không bị snapshot REST cũ hơn (đang chạy song song) ghi đè.
  const liveSubs = useRef(new Map<number, Submission>());
  const tabsRef = useRef<HTMLDivElement>(null);
  // v1.9 – phân tích sau thi (GET /exams/{id}/analytics), tải khi mở tab "Phân tích"
  const [analytics, setAnalytics] = useState<ExamAnalytics | null>(null);
  const [anaLoading, setAnaLoading] = useState(false);
  const [anaError, setAnaError] = useState<string | null>(null);
  const [xlsxBusy, setXlsxBusy] = useState(false);
  // v1.17 – xem đề có đáp án (theo mã đề / theo máy)
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const anaSeq = useRef(0);
  // v1.15 – chống gian lận (19.1). Server cũ (404) → supported = false → ẩn tab.
  const integ = useExamIntegrity(id, validId && exam != null && exam.status !== 'DRAFT');
  const integById = useMemo(() => new Map((integ.data?.students ?? []).map((x) => [x.computerId, x])), [integ.data]);
  useEffect(() => {
    if (integ.supported === false) setTab((t) => (t === 'integrity' ? 'scores' : t));
  }, [integ.supported]);

  // Chỉ kết quả của lần sync mới nhất được ghi (đổi id giữa chừng → bỏ dữ liệu của ca thi cũ).
  const syncSeq = useRef(0);
  const sync = useCallback(async () => {
    const my = ++syncSeq.current;
    if (!validId) {
      setError({ status: 404, message: '' });
      return;
    }
    try {
      const [e, r] = await Promise.all([api.exam(id), api.examResults(id)]);
      if (my !== syncSeq.current) return;
      setExam(e);
      setResults(mergeSubs(r, liveSubs.current.values()));
      setError(null);
    } catch (e) {
      if (my === syncSeq.current) {
        const a = apiError(e);
        setError({ status: a.status, message: a.message || errorMessage(e) });
      }
    }
  }, [id, validId]);

  // Mỗi lần STOMP kết nối lại → GET exam + GET results (không phụ thuộc sự kiện đã lỡ).
  useEffect(() => {
    syncSeq.current++;
    setExam(null);
    setError(null);
    setResults(null);
    setTab('scores');
    liveSubs.current = new Map();
    setDispatchInfo(null);
    setEndingAt(null);
    anaSeq.current++;
    setAnalytics(null);
    setAnaError(null);
    setAnaLoading(false);
    setPreview(null);
    const off = realtime.onConnected(sync);
    if (!realtime.isConnected) void sync();
    return off;
  }, [sync]);

  useEffect(() => {
    if (!validId) return;
    const u1 = realtime.subscribe(`/topic/exams/${id}/submissions`, ({ examId: _e, ...s }: SubmissionEvent) => {
      liveSubs.current.set(s.computerId, s);
      setResults((r) => (r ? mergeSubs(r, [s]) : r));
    });
    const u2 = realtime.subscribe(`/topic/exams/${id}/alerts`, (a: AlertEvent) => {
      useAlerts.getState().push(a);
      setResults((r) => (r ? { ...r, violations: [...r.violations, a] } : r));
    });
    const u3 = realtime.subscribe(`/topic/exams/${id}/status`, (s: ExamStatusEvent) => {
      setExam((e) => (e ? { ...e, status: s.status } : e));
      if (s.status === 'ENDING') setEndingAt(Date.now());
      if (s.status === 'FINISHED' || s.status === 'ACTIVE') void sync();
    });
    return () => {
      u1();
      u2();
      u3();
    };
  }, [id, sync]);

  const loadAnalytics = useCallback(async () => {
    if (!validId) return;
    const my = ++anaSeq.current;
    setAnaLoading(true);
    try {
      const a = await api.examAnalytics(id);
      if (my !== anaSeq.current) return;
      setAnalytics(a);
      setAnaError(null);
    } catch (e) {
      if (my === anaSeq.current) setAnaError(errorMessage(e));
    } finally {
      if (my === anaSeq.current) setAnaLoading(false);
    }
  }, [id, validId]);

  // Đang mở tab "Phân tích": tải lần đầu, rồi tải lại (gộp 1,5 s) mỗi khi có bài nộp mới / đồng bộ lại / đổi trạng thái.
  const hasResults = results != null;
  const subCount = results?.submissions.length ?? 0;
  const subStamp = results ? results.submissions.reduce((m, x) => (x.submittedAt > m ? x.submittedAt : m), '') : '';
  const hasAnalytics = useRef(false);
  hasAnalytics.current = analytics != null;
  useEffect(() => {
    if (tab !== 'analytics' || !hasResults || !subCount) return;
    const t = setTimeout(() => void loadAnalytics(), hasAnalytics.current ? 1500 : 0);
    return () => clearTimeout(t);
  }, [tab, hasResults, subCount, subStamp, exam?.status, loadAnalytics]);

  useEffect(() => {
    if (exam?.status !== 'ACTIVE' && exam?.status !== 'ENDING') return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [exam?.status]);

  const remaining = useMemo(() => {
    if (!exam?.startedAt) return null;
    return (new Date(exam.startedAt).getTime() + exam.durationMinutes * 60_000 - now) / 1000;
  }, [exam, now]);

  const doStart = async () => {
    setBusy(true);
    try {
      const r = await api.startExam(id);
      setDispatchInfo(
        `Đã gửi đề tới ${r.dispatched} máy.` +
          (r.skippedOffline.length ? ` ${r.skippedOffline.length} máy ngoại tuyến sẽ nhận đề khi kết nối lại.` : ''),
      );
      useExamWatch.getState().refresh();
      await sync();
    } catch (e) {
      const a = apiError(e);
      toast('error', `Không bắt đầu được ${tm.exam}`, a.error === 'EXAM_ALREADY_ACTIVE' ? `Phòng này đang có một ${tm.exam} khác diễn ra.` : a.message);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const doEnd = async () => {
    setBusy(true);
    try {
      await api.endExam(id);
      setExam((e) => (e ? { ...e, status: 'ENDING' } : e));
      setEndingAt(Date.now());
    } catch (e) {
      toast('error', `Không kết thúc được ${tm.exam}`, errorMessage(e));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const exportCsv = () => {
    if (!exam || !results) return;
    // v1.17: cột "Mã đề" khi chế độ MÃ ĐỀ
    const withCode = examModeOf(exam.examData) === 'VARIANTS' || results.submissions.some((s) => s.variantCode != null);
    const code = (s: Submission) => (withCode ? [s.variantCode ?? ''] : []);
    const rows = [...results.submissions]
      .sort((a, b) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }))
      .map((s, i) => [
        i + 1,
        s.computerName,
        s.studentCode,
        s.studentName,
        ...code(s),
        s.correctCount,
        s.totalQuestions,
        s.score.toFixed(2),
        s.autoSubmitted ? 'Tự nộp' : `${tm.User} nộp`,
        `${fmtDateTime(s.submittedAt)}:${s.submittedAt.slice(17, 19)}`,
      ]);
    for (const m of results.notSubmitted) rows.push(['', m.computerName, '', '', ...(withCode ? [''] : []), '', '', '', 'Chưa nộp', '']);
    const csv = toCsv(['STT', 'Máy', tm.UserCode, 'Họ tên', ...(withCode ? ['Mã đề'] : []), 'Số câu đúng', 'Tổng số câu', 'Điểm', 'Hình thức', 'Thời gian nộp'], rows);
    downloadCsv(`BangDiem_${slug(exam.title)}_${exam.id}.csv`, csv);
  };

  // FT-08: bản in A4 (phổ điểm, bảng điểm, vi phạm) → PDF qua Electron printToPDF; trình duyệt → hộp thoại in
  const exportPdf = async () => {
    if (!exam || !results) return;
    const b = window.labmaster;
    if (!b?.saveReportPdf) {
      window.print();
      return;
    }
    setPdfBusy(true);
    try {
      const res = await b.saveReportPdf(examPdfFileName(exam), 'exam');
      if (res.saved) toast('success', 'Đã lưu file PDF', res.path ?? '');
    } catch (e) {
      toast('error', 'Không xuất được PDF', (e as Error).message);
    } finally {
      setPdfBusy(false);
    }
  };

  const exportXlsx = async () => {
    if (!exam || !results) return;
    setXlsxBusy(true);
    try {
      const a = await api.examAnalytics(id);
      setAnalytics(a);
      // v1.15: sheet "Gian lận" – chi tiết từng máy (19.2), tối đa 4 yêu cầu song song.
      let details = null;
      let integMap = integById;
      if (integ.supported) {
        const fresh = await api.examIntegrity(id).catch(() => integ.data);
        if (fresh) {
          integMap = new Map(fresh.students.map((x) => [x.computerId, x]));
          const got = await mapLimit(fresh.students, 4, (x) => api.examIntegrityDetail(id, x.computerId));
          details = got.filter((x): x is NonNullable<typeof x> => x != null);
        }
      }
      await downloadSheetsXlsx(buildExamSheets(exam, results, a, integMap, details), examXlsxFileName(exam));
    } catch (e) {
      toast('error', 'Không xuất được file Excel', errorMessage(e));
    } finally {
      setXlsxBusy(false);
    }
  };

  if (error && !exam) {
    return (
      <Page>
        <PageHeader crumbs={<Back />} title={`Chi tiết ${tm.exam}`} />
        <div className="card">
          {error.status === 404 ? (
            <Empty icon={<ClipboardList />} title={`Không tìm thấy ${tm.exam}`}>
              {tm.Exam} #{raw} không tồn tại hoặc đã bị xóa cùng phòng máy.
            </Empty>
          ) : (
            <ErrorState title={`Không tải được ${tm.exam}`} message={error.message} onRetry={() => void sync()} />
          )}
        </div>
      </Page>
    );
  }
  if (!exam || !results) {
    return (
      <Page>
        <PageHeader crumbs={<Back />} title={`Chi tiết ${tm.exam}`} />
        <Loading text={`Đang tải ${tm.exam}...`} />
      </Page>
    );
  }

  const subs = results.submissions;
  const participants = subs.length + results.notSubmitted.length;
  const avg = subs.length ? subs.reduce((a, s) => a + s.score, 0) / subs.length : null;
  const live = exam.status === 'ACTIVE' || exam.status === 'ENDING';
  const violatorCount = new Set(results.violations.map((v) => v.computerId)).size;
  const endingLeft = endingAt ? Math.max(0, 10 - Math.floor((now - endingAt) / 1000)) : 10;

  const openTab = (t: Tab) => {
    setTab(t);
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const showIntegrity = integ.supported === true && exam.status !== 'DRAFT';
  const riskCols = integ.data != null || subs.some((x) => x.riskScore != null);
  const riskOf = (x: (typeof subs)[number]) => {
    const i = integById.get(x.computerId);
    const score = i?.riskScore ?? x.riskScore ?? null;
    const level = i?.riskLevel ?? x.riskLevel ?? (score == null ? null : riskLevelOf(score));
    const verdict = i ? i.verdict : x.verdict ?? null;
    const voidScore = i ? i.voidScore : x.voidScore;
    return { score, level, verdict, voidScore, final: finalScoreOf({ score: x.score, finalScore: i?.finalScore ?? x.finalScore, verdict, voidScore }) };
  };

  // v1.17
  const mode = examModeOf(exam.examData);
  const variantCol = mode === 'VARIANTS' || subs.some((x) => x.variantCode != null);
  const previewCol = mode === 'VARIANTS' || mode === 'PER_MACHINE';
  const perMachine = perMachineCount(exam.examData);
  const pooled = effectivePick(exam.examData) != null;
  const showSourceCard = mode !== 'LEGACY' || !!exam.examData.source;

  const sortedSubs = [...subs].sort((a, b) =>
    sort === 'score' ? b.score - a.score : sort === 'name' ? a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }) : b.submittedAt.localeCompare(a.submittedAt),
  );

  return (
    <Page>
      <ExamPrintView exam={exam} results={results} />
      <PageHeader
        crumbs={<Back />}
        eyebrow={`${tm.Exam} #${exam.id}`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {exam.title}
            <ExamStatusPill status={exam.status} size="md" />
          </span>
        }
        subtitle={
          <>
            {pooled ? `Ngân hàng ${exam.examData.questions.length} câu · mỗi máy ${perMachine} câu` : `${exam.examData.questions.length} câu`}
            {mode === 'VARIANTS' && ` · ${exam.examData.variants!.count} mã đề`}{' '}
            · {exam.durationMinutes} phút
            {exam.createdByUsername && <> · Tạo bởi {exam.createdByUsername}</>}
            {exam.startedAt && <> · Bắt đầu {fmtDateTime(exam.startedAt)}</>}
            {exam.endedAt && <> · Kết thúc {fmtTime(exam.endedAt)}</>}
          </>
        }
        actions={
          <>
            {(exam.status === 'FINISHED' || subs.length > 0) && (
              <Button icon={<Download className="h-4 w-4" />} onClick={exportCsv}>
                Xuất CSV
              </Button>
            )}
            {subs.length > 0 && (
              <Button
                icon={<FileSpreadsheet className="h-4 w-4" />}
                loading={xlsxBusy}
                title="Bảng điểm, đáp án từng người từng câu và phân tích câu hỏi (.xlsx)"
                onClick={() => void exportXlsx()}
              >
                Xuất Excel chi tiết
              </Button>
            )}
            {exam.status !== 'DRAFT' && (
              <Button icon={<FileDown className="h-4 w-4" />} loading={pdfBusy} title="Báo cáo A4: phổ điểm, bảng điểm, danh sách vi phạm" onClick={() => void exportPdf()}>
                Xuất PDF
              </Button>
            )}
            {!readOnly && exam.status === 'DRAFT' && (
              <Button variant="primary" icon={<Play className="h-4 w-4 fill-current" />} onClick={() => setConfirm('start')}>
                Bắt đầu {tm.exam}
              </Button>
            )}
            {!readOnly && exam.status === 'ACTIVE' && (
              <Button variant="danger" icon={<Square className="h-3.5 w-3.5 fill-current" />} onClick={() => setConfirm('end')}>
                Kết thúc {tm.exam}
              </Button>
            )}
          </>
        }
      />

      {readOnly && <OversightCallout />}
      {dispatchInfo && exam.status === 'ACTIVE' && (
        <Callout tone="ok" icon={<CheckCircle2 />} className="mb-4">
          {dispatchInfo}
        </Callout>
      )}
      {exam.status === 'ENDING' && (
        <Callout tone="warn" icon={<Spinner className="h-4 w-4 text-warn" />} className="mb-4">
          Đang thu bài (<span className="num">{endingLeft}s</span>)... Các máy chưa nộp sẽ tự nộp bài làm hiện tại.
        </Callout>
      )}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard
          label={live ? 'Thời gian còn lại' : 'Thời lượng'}
          icon={<Clock className="h-[18px] w-[18px]" />}
          tone={exam.status === 'ENDING' ? 'warn' : live && remaining != null ? (remaining < 60 ? 'crit' : remaining < 300 ? 'warn' : 'ok') : 'muted'}
          // Đang thu bài: không còn đếm ngược giờ làm bài (đã kết thúc sớm) → hiện đếm ngược thu bài
          value={exam.status === 'ENDING' ? 'Đang thu bài' : live && remaining != null ? fmtCountdown(remaining) : `${exam.durationMinutes} phút`}
          hint={
            exam.status === 'ENDING'
              ? `Các máy chưa nộp tự nộp trong ${endingLeft} giây`
              : live
              ? 'Hết giờ tự thu bài (thêm 30 giây)'
              : exam.status === 'DRAFT'
                ? `Đếm ngược khi ${tm.exam} bắt đầu`
                : exam.endedAt
                  ? `Kết thúc lúc ${fmtTime(exam.endedAt)}`
                  : undefined
          }
        />
        <StatCard
          label="Đã nộp"
          icon={<CheckCircle2 className="h-[18px] w-[18px]" />}
          tone={subs.length ? 'ok' : 'muted'}
          value={exam.status === 'DRAFT' ? '—' : `${subs.length}/${participants}`}
          hint={
            exam.status === 'DRAFT'
              ? `${tm.Exam} chưa bắt đầu`
              : results.notSubmitted.length
                ? `${results.notSubmitted.length} máy chưa nộp`
                : participants
                  ? 'Tất cả máy đã nộp'
                  : 'Chưa có máy nào nhận đề'
          }
          onClick={exam.status === 'DRAFT' ? undefined : () => openTab(results.notSubmitted.length ? 'missing' : 'scores')}
          actionLabel={results.notSubmitted.length ? 'Xem các máy chưa nộp' : 'Xem bảng điểm'}
        />
        <StatCard
          label="Điểm trung bình"
          icon={<Trophy className="h-[18px] w-[18px]" />}
          tone={avg == null ? 'muted' : 'accent'}
          value={avg == null ? '—' : avg.toFixed(2)}
          hint={subs.length ? `Cao nhất ${Math.max(...subs.map((s) => s.score)).toFixed(2)} · thấp nhất ${Math.min(...subs.map((s) => s.score)).toFixed(2)}` : 'Chưa có bài nộp'}
          onClick={
            subs.length
              ? () => {
                  setSort('score');
                  openTab('scores');
                }
              : undefined
          }
          actionLabel="Xem bảng điểm, sắp xếp theo điểm"
        />
        <StatCard
          label="Vi phạm"
          icon={<ShieldAlert className="h-[18px] w-[18px]" />}
          tone={results.violations.length ? 'crit' : 'muted'}
          value={exam.status === 'DRAFT' ? '—' : results.violations.length}
          hint={violatorCount ? `Trên ${violatorCount} máy` : exam.status === 'DRAFT' ? `${tm.Exam} chưa bắt đầu` : 'Không có vi phạm'}
          onClick={results.violations.length ? () => openTab('violations') : undefined}
          actionLabel="Xem danh sách vi phạm"
        />
      </div>

      {showSourceCard && <ExamSourceCard data={exam.examData} />}

      <div ref={tabsRef} className="card mt-6 scroll-mt-4 overflow-hidden">
        <Tabs
          className="px-3"
          value={tab}
          onChange={setTab}
          items={[
            { key: 'scores', label: 'Bảng điểm', icon: <Trophy />, count: subs.length },
            { key: 'violations', label: 'Vi phạm', icon: <ShieldAlert />, count: results.violations.length, tone: 'crit' },
            ...(showIntegrity
              ? [
                  {
                    key: 'integrity' as const,
                    label: 'Giám sát gian lận',
                    icon: <ShieldCheck />,
                    count: integ.data ? integ.data.summary.high + integ.data.summary.medium || undefined : undefined,
                    tone: 'crit' as const,
                  },
                ]
              : []),
            { key: 'missing', label: 'Chưa nộp', icon: <UserX />, count: results.notSubmitted.length },
            { key: 'analytics', label: 'Phân tích', icon: <BarChart3 /> },
            ...(mode === 'VARIANTS' ? [{ key: 'variants' as const, label: 'Mã đề', icon: <Layers />, count: exam.examData.variants!.count }] : []),
            { key: 'questions', label: 'Đề thi', icon: <FileQuestion />, count: exam.examData.questions.length },
          ]}
        />
        <div className="overflow-x-auto">
          {tab === 'scores' &&
            (subs.length ? (
              <table className={cx('table-base', riskCols ? 'min-w-[1240px]' : variantCol || previewCol ? 'min-w-[1000px]' : 'min-w-[860px]')}>
                <thead>
                  <tr>
                    <th className="w-12 text-right">#</th>
                    <SortTh active={sort === 'name'} dir="asc" onClick={() => setSort('name')} className="w-32">
                      Máy
                    </SortTh>
                    <th className="min-w-[180px]">
                      Họ tên <span className="font-normal normal-case text-muted">· {tm.UserCode}</span>
                    </th>
                    {variantCol && <th className="w-20">Mã đề</th>}
                    <th className="w-28 text-right">Số câu đúng</th>
                    <SortTh active={sort === 'score'} dir="desc" onClick={() => setSort('score')} className="w-24 text-right">
                      Điểm
                    </SortTh>
                    <th className="w-32">Hình thức nộp</th>
                    <SortTh active={sort === 'time'} dir="desc" onClick={() => setSort('time')} className="w-28">
                      Giờ nộp
                    </SortTh>
                    {riskCols && (
                      <>
                        <th className="w-24 text-right">Điểm rủi ro</th>
                        <th className="w-36">Mức</th>
                        <th className="w-32">Kết luận</th>
                        <th className="w-28 text-right">Điểm sau xử lý</th>
                      </>
                    )}
                    {previewCol && (
                      <th className="w-px">
                        <span className="sr-only">Xem đề</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sortedSubs.map((s, i) => (
                    <tr key={s.computerId}>
                      <td className="num text-right text-xs text-muted">{i + 1}</td>
                      <td className="whitespace-nowrap">
                        <ComputerLink id={s.computerId} name={s.computerName} />
                      </td>
                      <td>
                        <div className="whitespace-nowrap font-medium">{s.studentName}</div>
                        <div className="font-mono text-2xs text-muted">{s.studentCode === 'UNKNOWN' || !s.studentCode ? <span className="font-sans">Không rõ mã</span> : s.studentCode}</div>
                      </td>
                      {variantCol && (
                        <td>
                          <VariantChip code={s.variantCode} />
                        </td>
                      )}
                      <td className="num text-right text-muted">
                        {s.correctCount}/{s.totalQuestions}
                      </td>
                      <td className="text-right">
                        <span
                          className={cx(
                            'num inline-flex min-w-[52px] justify-center rounded-lg px-2 py-0.5 text-sm font-semibold',
                            s.score < 5 ? 'bg-crit/[0.12] text-crit' : s.score >= 8 ? 'bg-ok/[0.12] text-ok' : 'bg-surface3 text-ink',
                          )}
                        >
                          {s.score.toFixed(2)}
                        </span>
                      </td>
                      <td>
                        {s.autoSubmitted ? (
                          <Badge size="sm" tone="warn">
                            Tự nộp
                          </Badge>
                        ) : (
                          <Badge size="sm" tone="muted">
                            {tm.User} nộp
                          </Badge>
                        )}
                      </td>
                      <td className="num text-xs text-muted">{fmtTime(s.submittedAt)}</td>
                      {riskCols &&
                        (() => {
                          const r = riskOf(s);
                          return (
                            <>
                              <td className="num text-right text-sm font-semibold">{r.score ?? '—'}</td>
                              <td className="whitespace-nowrap">{r.level ? <RiskLevelBadge level={r.level} /> : <span className="text-muted">—</span>}</td>
                              <td className="whitespace-nowrap">
                                <VerdictBadge verdict={r.verdict} voidScore={r.voidScore} />
                              </td>
                              <td className={cx('num text-right text-sm font-semibold', r.final != null && r.final !== s.score && 'text-crit')}>{r.final == null ? '—' : r.final.toFixed(2)}</td>
                            </>
                          );
                        })()}
                      {previewCol && (
                        <td className="whitespace-nowrap text-right">
                          {(mode === 'PER_MACHINE' || s.variantCode != null) && (
                            <Button
                              size="xs"
                              variant="ghost"
                              icon={<Eye className="h-3.5 w-3.5" />}
                              title={mode === 'PER_MACHINE' ? 'Xem đề của máy (có đáp án, đúng thứ tự máy thấy)' : `Xem đề mã ${s.variantCode}`}
                              aria-label={`Xem đề của máy ${s.computerName}`}
                              onClick={() =>
                                setPreview(mode === 'PER_MACHINE' || s.variantCode == null ? { computerId: s.computerId, computerName: s.computerName } : { variant: s.variantCode })
                              }
                            >
                              Xem đề
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty icon={<Trophy />} title={exam.status === 'DRAFT' ? `${tm.Exam} chưa bắt đầu` : 'Chưa có bài nộp'}>
                {exam.status === 'DRAFT' ? (readOnly ? `${tm.Exam} chưa bắt đầu – ${tm.manager} phụ trách sẽ gửi đề tới các máy.` : `Bấm “Bắt đầu ${tm.exam}” để gửi đề tới các máy đang trực tuyến trong phòng.`) : `Bài nộp sẽ hiện ở đây ngay khi ${tm.user} bấm Nộp bài.`}
              </Empty>
            ))}

          {tab === 'violations' &&
            (results.violations.length ? (
              <table className="table-base min-w-[860px]">
                <thead>
                  <tr>
                    <th className="w-28">Thời điểm</th>
                    <th className="w-32">Máy</th>
                    <th className="w-52">Loại vi phạm</th>
                    <th>Chi tiết</th>
                    <th className="w-60">{tm.User}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...results.violations]
                    .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt))
                    .map((v, i) => {
                      const sv = subs.find((s) => s.computerId === v.computerId);
                      return (
                        <tr key={i}>
                          <td className="num text-xs text-muted">{fmtTime(v.detectedAt)}</td>
                          <td>
                            <ComputerLink id={v.computerId} name={v.computerName} />
                          </td>
                          <td>
                            <Badge tone="crit" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
                              {VIOLATION_LABEL[v.violationType] ?? v.violationType}
                            </Badge>
                          </td>
                          <td className="font-mono text-xs text-muted">{violationDetailText(v.details) || '—'}</td>
                          <td className="text-ink/85">{sv ? `${sv.studentName} (${sv.studentCode === 'UNKNOWN' ? 'không rõ mã' : sv.studentCode})` : <span className="text-muted">Chưa nộp bài</span>}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            ) : (
              <Empty icon={<ShieldAlert />} title="Không có vi phạm">
                Máy ảo, cắm thêm màn hình, rời cửa sổ thi và mất kết nối giữa giờ sẽ được ghi lại tại đây.
              </Empty>
            ))}

          {tab === 'integrity' && showIntegrity && <IntegrityTab examId={id} examStatus={exam.status} readOnly={readOnly} state={integ} />}

          {tab === 'missing' &&
            (results.notSubmitted.length ? (
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="w-40">Máy</th>
                    <th>Trạng thái hiện tại</th>
                  </tr>
                </thead>
                <tbody>
                  {results.notSubmitted.map((m) => {
                    const c = computers[m.computerId];
                    return (
                      <tr key={m.computerId}>
                        <td>
                          <ComputerLink id={m.computerId} name={m.computerName} />
                        </td>
                        <td className="text-ink/85">
                          {!c ? (
                            <span className="text-muted">Không rõ</span>
                          ) : c.status === 'OFFLINE' ? (
                            <span className="flex items-center gap-2">
                              <Badge size="sm" tone="muted" dot>
                                Ngoại tuyến
                              </Badge>
                              <span className="text-xs text-muted">Bài làm sẽ được gửi khi máy kết nối lại</span>
                            </span>
                          ) : c.status === 'IN_EXAM' ? (
                            <Badge size="sm" tone="info" dot>
                              Đang làm bài
                            </Badge>
                          ) : c.status === 'LOCKED' ? (
                            <Badge size="sm" tone="warn" dot>
                              Đang bị khóa
                            </Badge>
                          ) : (
                            <Badge size="sm" tone="ok" dot>
                              Trực tuyến
                            </Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <Empty icon={<CheckCircle2 />} title={exam.status === 'DRAFT' ? `${tm.Exam} chưa bắt đầu` : participants ? 'Tất cả máy đã nộp bài' : 'Chưa có máy nào nhận đề'}>
                {exam.status === 'DRAFT' ? `Danh sách máy chưa nộp bài sẽ hiện ở đây sau khi ${tm.exam} bắt đầu.` : undefined}
              </Empty>
            ))}

          {tab === 'analytics' &&
            (subs.length ? (
              <ExamAnalyticsPanel exam={exam} analytics={analytics} loading={anaLoading} error={anaError} onRetry={() => void loadAnalytics()} />
            ) : (
              <Empty icon={<BarChart3 />} title={exam.status === 'DRAFT' ? `${tm.Exam} chưa bắt đầu` : 'Chưa có bài nộp'}>
                Phổ điểm, độ khó từng câu và ma trận đáp án của từng {tm.user} sẽ có sau khi có bài nộp đầu tiên.
              </Empty>
            ))}

          {tab === 'variants' && mode === 'VARIANTS' && <VariantsTab examId={id} examStatus={exam.status} onPreview={setPreview} />}

          {tab === 'questions' && (
            <>
              <div className="border-b border-line px-5 py-2.5">
                <ExamSummaryStrip s={summarizeExam(exam.examData.questions, effectivePick(exam.examData))} termUser={tm.user} />
              </div>
              <div className="flex items-center gap-2 border-b border-line bg-surface2/40 px-5 py-2.5 text-xs text-muted">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-ok" /> Đáp án đúng được tô xanh – chỉ hiện trên ứng dụng quản lý, không gửi xuống máy {tm.user}.
              </div>
              <ol className="divide-y divide-line">
              {exam.examData.questions.map((q, i) => (
                <li key={q.id} className="px-5 py-4">
                  <div className="flex gap-3 text-sm">
                    <span className="num grid h-6 min-w-[24px] shrink-0 place-items-center rounded-md bg-accent/10 px-1 text-2xs font-semibold text-accent">{i + 1}</span>
                    <span className="flex-1 font-medium">{q.question}</span>
                    {q.topic && <span className="max-w-[180px] shrink-0 truncate text-2xs text-muted">{q.topic}</span>}
                    {q.difficulty && (
                      <Badge size="sm" tone={DIFFICULTY_TONE[q.difficulty]}>
                        {DIFFICULTY_LABEL[q.difficulty]}
                      </Badge>
                    )}
                    <QuestionMeta q={q} showType />
                  </div>
                  {q.image && (
                    <div className="mt-2 pl-9">
                      <QuestionImage src={q.image} />
                    </div>
                  )}
                  <div className="mt-2 pl-9">
                    <QuestionAnswers q={q} />
                  </div>
                </li>
              ))}
              </ol>
            </>
          )}
        </div>
      </div>

      {preview && <ExamPreviewDialog examId={id} target={preview} onClose={() => setPreview(null)} />}

      <ConfirmDialog
        open={confirm === 'start'}
        title={`Bắt đầu ${tm.exam}?`}
        confirmText="Bắt đầu"
        loading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={doStart}
      >
        Đề thi ({pooled ? `mỗi máy ${perMachine}/${exam.examData.questions.length}` : exam.examData.questions.length} câu, {exam.durationMinutes} phút
        {mode === 'VARIANTS' ? `, ${exam.examData.variants!.count} mã đề gán theo chỗ ngồi` : ''}) sẽ được gửi tới mọi máy đang trực tuyến trong phòng. Các máy chuyển sang
        chế độ thi toàn màn hình và bị chặn Alt+Tab, phím Windows. Máy đang bị khóa cũng sẽ vào {tm.exam}.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'end'}
        title={`Kết thúc ${tm.exam} ngay?`}
        confirmText="Kết thúc và thu bài"
        danger
        loading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={doEnd}
      >
        {remaining != null && remaining > 0 ? <>Còn {fmtCountdown(remaining)} làm bài. </> : null}Các máy chưa nộp sẽ tự nộp bài làm hiện tại trong vòng 10 giây và vẫn được chấm điểm. Không thể hoàn tác.
      </ConfirmDialog>
    </Page>
  );
}

function Back() {
  const tm = useTerms();
  const admin = useOversight();
  return (
    <Link to={listPathFor('exams', admin)} className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-accent">
      <ArrowLeft className="h-3.5 w-3.5" /> Danh sách {tm.exam}
    </Link>
  );
}

function SortTh({ children, active, dir, onClick, className }: { children: React.ReactNode; active: boolean; dir: 'asc' | 'desc'; onClick: () => void; className?: string }) {
  const Icon = dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th className={className} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button onClick={onClick} title="Sắp xếp theo cột này" className={cx('inline-flex items-center gap-1 text-xs font-medium transition hover:text-ink', active && 'text-accent')}>
        {children}
        <Icon className={cx('h-3 w-3', !active && 'opacity-0')} />
      </button>
    </th>
  );
}

function ComputerLink({ id, name }: { id: number; name: string }) {
  return (
    <Link to={`/computers/${id}`} className="text-sm font-medium text-ink transition hover:text-accent hover:underline" title="Mở chi tiết máy">
      {name}
    </Link>
  );
}
