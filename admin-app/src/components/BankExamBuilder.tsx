// v1.17 – tab "Từ ngân hàng câu hỏi" của hộp Tạo ca thi: ma trận đề (chủ đề × độ khó × số câu × điểm/câu) với
// "Kho có N câu" trực tiếp (21.9, gộp 400 ms), cách phát đề (mỗi máy 1 đề / K mã đề theo chỗ ngồi) + sơ đồ thu nhỏ dự kiến.
import { AlertTriangle, CheckCircle2, Grid3x3, Plus, Shuffle, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/endpoints';
import type { BankTopic, Computer, Difficulty, MatrixCheck, RoomLayout } from '../api/types';
import {
  MAX_MATRIX_ROWS,
  MAX_VARIANT_COUNT,
  MIN_VARIANT_COUNT,
  assignVariants,
  localAvailable,
  matrixPoints,
  quickRows,
  type MatrixDraftRow,
  type MatrixValidation,
} from '../lib/examMatrix';
import { fmtPoints } from '../lib/examStats';
import { DIFFICULTIES, DIFFICULTY_LABEL } from '../lib/questionBank';
import { useTerms } from '../store/termsStore';
import { Button, IconButton, cx } from './ui';
import { VariantSeatMap, type VariantCell } from './VariantSeatMap';

export type DispatchMode = 'PER_MACHINE' | 'VARIANTS';

let keySeq = 0;
export const nextRowKey = () => ++keySeq;
export const blankRow = (): MatrixDraftRow => ({ key: nextRowKey(), topic: '', difficulty: null, count: '1', points: '' });

/** Kho có bao nhiêu câu cho từng dòng: số chính thức của 21.9 nếu khớp ma trận hiện tại, nếu không ước tính từ 21.2. */
export function rowAvailability(rows: MatrixDraftRow[], topics: BankTopic[], check: MatrixCheck | null) {
  return rows.map((r, i) => {
    const server = check?.rows.find((x) => x.index === i);
    const available = server?.available ?? localAvailable(topics, r.topic, r.difficulty);
    const need = Number(r.count) || 0;
    return { available, ok: server ? server.ok && available >= need : available >= need, message: server && !server.ok ? server.message : null };
  });
}

export interface CheckState {
  key: string;
  c: MatrixCheck;
}
export const matrixKey = (v: MatrixValidation) => (v.ok ? JSON.stringify(v.matrix) : '');
/** Kết quả 21.9 chỉ dùng khi khớp đúng ma trận đang hiển thị. */
export const currentCheck = (v: MatrixValidation, check: CheckState | null) => (check && check.key === matrixKey(v) && v.ok ? check.c : null);

export function BankExamBuilder({
  topics,
  rows,
  onRows,
  validation,
  check,
  onCheck,
  mode,
  onMode,
  variantCount,
  onVariantCount,
  computers,
  layout,
}: {
  topics: BankTopic[];
  rows: MatrixDraftRow[];
  onRows: (rows: MatrixDraftRow[]) => void;
  validation: MatrixValidation;
  check: CheckState | null;
  onCheck: (c: CheckState | null) => void;
  mode: DispatchMode;
  onMode: (m: DispatchMode) => void;
  variantCount: number;
  onVariantCount: (k: number) => void;
  computers: Computer[];
  layout: RoomLayout | null;
}) {
  const tm = useTerms();
  const [checking, setChecking] = useState(false);
  const bodyKey = matrixKey(validation);
  const effective = currentCheck(validation, check);

  // 21.9 – gộp 400 ms; chỉ gửi khi ma trận hợp lệ phía client.
  useEffect(() => {
    if (!bodyKey) {
      onCheck(null);
      return;
    }
    let off = false;
    const t = setTimeout(() => {
      setChecking(true);
      api
        .matrixCheck(JSON.parse(bodyKey))
        .then((c) => !off && onCheck({ key: bodyKey, c }))
        .catch(() => !off && onCheck(null))
        .finally(() => !off && setChecking(false));
    }, 400);
    return () => {
      off = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyKey]);

  const avail = rowAvailability(rows, topics, effective);
  const pts = effective ? effective.totalPoints : matrixPoints(rows);
  const update = (i: number, patch: Partial<MatrixDraftRow>) => onRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const topicNames = topics.map((t) => t.topic);

  const cells: VariantCell[] = useMemo(() => {
    if (mode !== 'VARIANTS') return [];
    const seatOf = new Map((layout?.seats ?? []).map((s) => [s.computerId, s]));
    const list = computers.map((c) => {
      const s = layout ? seatOf.get(c.id) : c.seatRow != null && c.seatCol != null ? { row: c.seatRow, col: c.seatCol } : undefined;
      return { id: c.id, name: c.computerName, seatRow: s?.row ?? null, seatCol: s?.col ?? null };
    });
    const codes = assignVariants(list, variantCount);
    return list.map((c) => ({ computerId: c.id, name: c.name, code: codes.get(c.id)!, row: c.seatRow, col: c.seatCol }));
  }, [mode, computers, layout, variantCount]);

  return (
    <div className="space-y-5">
      <section>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="label mb-0 flex items-center gap-1.5">
            <Grid3x3 className="h-3.5 w-3.5 text-muted" /> Ma trận đề
          </div>
          <div className="flex items-center gap-2">
            <select
              className="field h-7 w-auto text-xs"
              aria-label="Thêm nhanh theo chủ đề"
              value=""
              disabled={rows.length >= MAX_MATRIX_ROWS}
              onChange={(e) => {
                const t = topics.find((x) => x.topic === e.target.value);
                if (!t) return;
                const add = quickRows(t, nextRowKey);
                // Bỏ dòng trống đang có để "thêm nhanh" thay thế dòng chưa điền
                const keep = rows.filter((r) => r.topic.trim());
                onRows([...keep, ...add].slice(0, MAX_MATRIX_ROWS));
              }}
            >
              <option value="">Thêm nhanh theo chủ đề…</option>
              {topics.map((t) => (
                <option key={t.topic} value={t.topic}>
                  {t.topic} ({t.easy}/{t.medium}/{t.hard})
                </option>
              ))}
            </select>
            <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} disabled={rows.length >= MAX_MATRIX_ROWS} onClick={() => onRows([...rows, blankRow()])}>
              Thêm dòng
            </Button>
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="table-base min-w-[720px]">
            <thead>
              <tr>
                <th className="w-8 text-right">#</th>
                <th>Chủ đề</th>
                <th className="w-36">Độ khó</th>
                <th className="w-24">Số câu</th>
                <th className="w-28">Điểm/câu</th>
                <th className="w-52">Kho</th>
                <th className="w-px">
                  <span className="sr-only">Xóa</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const a = avail[i];
                const err = validation.rowErrors[i];
                const options = r.topic && !topicNames.includes(r.topic) ? [r.topic, ...topicNames] : topicNames;
                return (
                  <tr key={r.key} className="align-top">
                    <td className="num pt-3 text-right text-xs text-muted">{i + 1}</td>
                    <td>
                      <select className={cx('field', !r.topic && 'text-muted')} aria-label={`Chủ đề dòng ${i + 1}`} value={r.topic} onChange={(e) => update(i, { topic: e.target.value })}>
                        <option value="">Chọn chủ đề…</option>
                        {options.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      {err && <div className="mt-1 text-2xs text-crit">{err}</div>}
                    </td>
                    <td>
                      <select
                        className="field"
                        aria-label={`Độ khó dòng ${i + 1}`}
                        value={r.difficulty ?? ''}
                        onChange={(e) => update(i, { difficulty: (e.target.value || null) as Difficulty | null })}
                      >
                        <option value="">Mọi độ khó</option>
                        {DIFFICULTIES.map((d) => (
                          <option key={d} value={d}>
                            {DIFFICULTY_LABEL[d]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input className="field num" aria-label={`Số câu dòng ${i + 1}`} inputMode="numeric" value={r.count} onChange={(e) => update(i, { count: e.target.value })} />
                    </td>
                    <td>
                      <input className="field num" aria-label={`Điểm mỗi câu dòng ${i + 1}`} inputMode="decimal" placeholder="Như câu" title="Để trống = giữ điểm của từng câu trong kho" value={r.points} onChange={(e) => update(i, { points: e.target.value })} />
                    </td>
                    <td className="pt-2.5 text-xs">
                      {!r.topic ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <span className={cx('inline-flex items-start gap-1', a.ok ? 'text-ok' : 'text-crit')}>
                          {a.ok ? <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />}
                          <span>
                            Kho có <b className="num">{a.available}</b> câu
                            {!a.ok && (a.message ? <span className="block text-2xs">{a.message}</span> : <> – thiếu {Math.max(0, (Number(r.count) || 0) - a.available)}</>)}
                          </span>
                        </span>
                      )}
                    </td>
                    <td>
                      <IconButton aria-label={`Xóa dòng ${i + 1}`} title="Xóa dòng" disabled={rows.length <= 1} onClick={() => onRows(rows.filter((_, k) => k !== i))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span>
            Mỗi máy nhận <b className="num">{validation.totalQuestions}</b> câu
          </span>
          <span>
            Tổng điểm: <b className="num">{pts == null ? 'theo điểm từng câu' : fmtPoints(pts)}</b>
          </span>
          {checking && <span className="text-muted">Đang kiểm tra kho...</span>}
          {validation.errors.map((e) => (
            <span key={e} className="text-crit">
              {e}
            </span>
          ))}
        </div>
      </section>

      <section>
        <div className="label flex items-center gap-1.5">
          <Shuffle className="h-3.5 w-3.5 text-muted" /> Cách phát đề
        </div>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Cách phát đề">
          <ModeCard active={mode === 'PER_MACHINE'} onClick={() => onMode('PER_MACHINE')} title="Mỗi máy một đề ngẫu nhiên (cùng ma trận)">
            Mỗi máy rút ngẫu nhiên đúng số câu từng dòng ma trận – mọi {tm.user} cùng số câu Dễ / TB / Khó mỗi chủ đề.
          </ModeCard>
          <ModeCard active={mode === 'VARIANTS'} onClick={() => onMode('VARIANTS')} title="Theo mã đề – K mã, xếp theo chỗ ngồi">
            Tạo K mã đề (101, 102…); máy ngồi cạnh nhau nhận mã đề khác nhau. Xem lại từng mã đề sau khi tạo.
          </ModeCard>
        </div>
        {mode === 'VARIANTS' && (
          <div className="mt-3 rounded-xl border border-line bg-surface2/40 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="label mb-0" htmlFor="variant-count">
                Số mã đề
              </label>
              <select id="variant-count" className="field w-20" value={variantCount} onChange={(e) => onVariantCount(Number(e.target.value))}>
                {Array.from({ length: MAX_VARIANT_COUNT - MIN_VARIANT_COUNT + 1 }, (_, i) => MIN_VARIANT_COUNT + i).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <span className="text-xs text-muted">Từ 4 mã đề trở lên, cả máy ngồi chéo cũng khác mã đề</span>
            </div>
            <div className="mt-3">
              <div className="mb-1 text-2xs text-muted">Sơ đồ chỗ ngồi dự kiến (mã đề chính thức được gán khi bắt đầu {tm.exam}):</div>
              {computers.length ? (
                <VariantSeatMap compact rows={layout?.rows ?? 5} cols={layout?.cols ?? 8} count={variantCount} cells={cells} ariaLabel="Sơ đồ chỗ ngồi theo mã đề dự kiến" />
              ) : (
                <div className="text-xs text-muted">Phòng chưa có máy nào.</div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function ModeCard({ active, onClick, title, children }: { active: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cx(
        'rounded-xl border px-3 py-2.5 text-left transition-colors',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        active ? 'border-accent/60 bg-accent/[0.08]' : 'border-line bg-surface2/40 hover:border-line-strong',
      )}
    >
      <span className="flex items-center gap-2 text-sm font-semibold">
        <span className={cx('grid h-4 w-4 shrink-0 place-items-center rounded-full border', active ? 'border-accent' : 'border-line-strong')}>
          {active && <span className="h-2 w-2 rounded-full bg-accent" />}
        </span>
        {title}
      </span>
      <span className="mt-1 block pl-6 text-xs text-muted">{children}</span>
    </button>
  );
}
