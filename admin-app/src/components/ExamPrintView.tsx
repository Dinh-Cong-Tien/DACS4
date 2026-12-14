// FT-08 – bản in A4 báo cáo bài kiểm tra (chỉ hiện khi in / printToPDF; dùng chung CSS .print-root với báo cáo buổi học).
import { createPortal } from 'react-dom';
import type { ExamDetail as Exam, ExamResults } from '../api/types';
import { fmtDateTime, VIOLATION_LABEL } from '../lib/format';
import { finalScoreOf } from '../lib/integrity';
import { perMachineCount } from './ExamVariantsPanel';
import { useTerms } from '../store/termsStore';

/** Phổ điểm theo 5 khoảng (thang 10) – hàm thuần, có test. */
export function scoreBuckets(scores: number[]): { label: string; count: number }[] {
  const edges = [0, 2, 4, 6, 8, 10.0001];
  const labels = ['0 – <2', '2 – <4', '4 – <6', '6 – <8', '8 – 10'];
  return labels.map((label, i) => ({ label, count: scores.filter((s) => s >= edges[i] && s < edges[i + 1]).length }));
}

export function examPdfFileName(exam: Pick<Exam, 'id' | 'title'>): string {
  const base = exam.title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\w.\- ()]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80);
  return `BaoCao_${base || 'BaiKiemTra'}_${exam.id}.pdf`;
}

export function ExamPrintView({ exam, results }: { exam: Exam; results: ExamResults }) {
  const tm = useTerms();
  const subs = [...results.submissions].sort((a, b) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }));
  // Điểm cuối cùng như màn hình chấm: điểm đã chỉnh tay > hủy bài (gian lận) = 0 > điểm máy chấm
  const finals = subs.map((s) => finalScoreOf(s));
  const scores = finals.filter((x): x is number => x != null);
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const buckets = scoreBuckets(scores);
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count));
  const violators = new Set(results.violations.map((v) => v.computerId)).size;
  const right = { textAlign: 'right' } as const;
  const stat = (k: string, v: string | number) => (
    <td style={{ textAlign: 'center', width: '16.66%' }}>
      <div style={{ fontSize: '8.5pt', color: '#555' }}>{k}</div>
      <div style={{ fontSize: '13pt', fontWeight: 700 }}>{v}</div>
    </td>
  );

  return createPortal(
    <div className="print-root" aria-hidden>
      <header className="pr-head">
        <div>
          <div className="pr-school">TRƯỜNG ĐẠI HỌC CÔNG NGHỆ THÔNG TIN VÀ TRUYỀN THÔNG VIỆT – HÀN</div>
          <div className="pr-sub">Hệ thống quản lý phòng máy Hybrid LabMaster</div>
        </div>
        <div className="pr-right">
          Mã báo cáo: BKT-{exam.id}
          <br />
          In lúc {fmtDateTime(new Date().toISOString())}
        </div>
      </header>
      <h1>BÁO CÁO {tm.exam.toUpperCase()}</h1>
      <table className="pr-info">
        <tbody>
          <tr>
            <th>{tm.Exam}</th>
            <td>{exam.title}</td>
            <th>Thời gian làm bài</th>
            <td>{exam.durationMinutes} phút</td>
          </tr>
          <tr>
            <th>Bắt đầu</th>
            <td>{exam.startedAt ? fmtDateTime(exam.startedAt) : '—'}</td>
            <th>Kết thúc</th>
            <td>{exam.endedAt ? fmtDateTime(exam.endedAt) : 'Chưa kết thúc'}</td>
          </tr>
          <tr>
            <th>Số câu</th>
            <td>{perMachineCount(exam.examData)}</td>
            <th>Người tạo</th>
            <td>{exam.createdByUsername ?? '—'}</td>
          </tr>
        </tbody>
      </table>
      <table className="pr-stats" style={{ marginTop: 8 }}>
        <tbody>
          <tr>
            {stat('Tham gia', subs.length + results.notSubmitted.length)}
            {stat('Đã nộp', subs.length)}
            {stat('Chưa nộp', results.notSubmitted.length)}
            {stat('Điểm TB', avg == null ? '—' : avg.toFixed(2))}
            {stat('Cao / thấp nhất', scores.length ? `${Math.max(...scores).toFixed(1)} / ${Math.min(...scores).toFixed(1)}` : '—')}
            {stat('Máy vi phạm', violators)}
          </tr>
        </tbody>
      </table>

      <section className="pr-section">
        <h2>I. Phổ điểm</h2>
        {scores.length ? (
          <table>
            <tbody>
              {buckets.map((b) => (
                <tr key={b.label}>
                  <td style={{ width: '16%' }}>{b.label}</td>
                  <td>
                    <div style={{ height: 10, width: `${(b.count / maxBucket) * 100}%`, minWidth: b.count ? 4 : 0, background: '#1d3a8a' }} />
                  </td>
                  <td style={{ ...right, width: '10%' }}>{b.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="pr-muted">Chưa có bài nộp.</p>
        )}
      </section>

      <section className="pr-section">
        <h2>II. Bảng điểm ({subs.length})</h2>
        {subs.length ? (
          <table>
            <thead>
              <tr>
                <th style={{ width: '6%' }}>STT</th>
                <th style={{ width: '14%' }}>Máy</th>
                <th style={{ width: '14%' }}>{tm.UserCode}</th>
                <th>Họ tên</th>
                <th style={{ width: '10%' }}>Đúng</th>
                <th style={{ width: '9%' }}>Điểm</th>
                <th style={{ width: '18%' }}>Nộp lúc</th>
              </tr>
            </thead>
            <tbody>
              {subs.map((s, i) => (
                <tr key={s.computerId}>
                  <td style={right}>{i + 1}</td>
                  <td>{s.computerName}</td>
                  <td>{s.studentCode || '—'}</td>
                  <td>{s.studentName || '—'}</td>
                  <td style={right}>
                    {s.correctCount}/{s.totalQuestions}
                  </td>
                  <td style={right}>
                    {s.finalScore == null && s.verdict === 'CHEATING' && s.voidScore ? 'Hủy (0)' : (finals[i]?.toFixed(2) ?? '—')}
                  </td>
                  <td>
                    {fmtDateTime(s.submittedAt)}
                    {s.autoSubmitted ? ' (tự nộp)' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="pr-muted">Chưa có bài nộp.</p>
        )}
      </section>

      <section className="pr-section">
        <h2>III. Vi phạm ({results.violations.length})</h2>
        {results.violations.length ? (
          <table>
            <thead>
              <tr>
                <th style={{ width: '18%' }}>Thời điểm</th>
                <th style={{ width: '14%' }}>Máy</th>
                <th style={{ width: '22%' }}>Loại</th>
                <th>Chi tiết / bằng chứng</th>
              </tr>
            </thead>
            <tbody>
              {results.violations.map((v, i) => (
                <tr key={i}>
                  <td>{fmtDateTime(v.detectedAt)}</td>
                  <td>{v.computerName}</td>
                  <td>{VIOLATION_LABEL[v.violationType] ?? v.violationType}</td>
                  <td>{v.details || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="pr-muted">Không ghi nhận vi phạm.</p>
        )}
      </section>

      {results.notSubmitted.length > 0 && (
        <section className="pr-section">
          <h2>IV. Máy chưa nộp ({results.notSubmitted.length})</h2>
          <p>{results.notSubmitted.map((m) => m.computerName).join(', ')}</p>
        </section>
      )}

      <table className="pr-sign" style={{ marginTop: 28, width: '100%' }}>
        <tbody>
          <tr>
            <td style={{ width: '50%' }} />
            <td style={{ textAlign: 'center' }}>
              <b>{tm.Manager}</b>
              <br />
              <span className="pr-muted">(Ký và ghi rõ họ tên)</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>,
    document.body,
  );
}
