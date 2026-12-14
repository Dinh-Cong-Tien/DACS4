// v1.17 – Trang "Ngân hàng câu hỏi" (docs/06 Mục 15, docs/03 Mục 21): kho riêng mỗi giảng viên + chia sẻ tùy chọn,
// độ khó thực tế, soạn / nhập / xuất Excel, thao tác hàng loạt. ADMIN: xem mọi câu, ẩn mọi nút ghi.
import { AlertTriangle, Copy, CopyPlus, FileSpreadsheet, FileUp, Image as ImageIcon, Library, Pencil, Plus, RefreshCw, Search, Share2, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { apiError, errorMessage } from '../api/http';
import type { BankPage, BankQuestion, BankScope, BankTopic, Difficulty, QuestionType } from '../api/types';
import { OversightCallout, useOversight } from '../components/Oversight';
import { QuestionEditor, type EditorMode } from '../components/QuestionEditor';
import { QuestionImportDialog } from '../components/QuestionImportDialog';
import { Badge, Button, Card, ConfirmDialog, Empty, ErrorState, IconButton, Loading, Modal, Page, PageHeader, Segmented, Spinner, Toggle, cx, toast } from '../components/ui';
import { fmtPoints } from '../lib/examStats';
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  DIFFICULTY_SHORT,
  DIFFICULTY_TONE,
  TYPE_LABEL,
  actualText,
  exportFileName,
  exportSheet,
  mismatchText,
  shortText,
} from '../lib/questionBank';
import { downloadSheetsXlsx } from '../lib/reportXlsx';
import { isUnsupported, useQbank } from '../store/qbankStore';

const PAGE_SIZE = 50;
const TYPES: QuestionType[] = ['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'SHORT'];

export function DifficultyBadge({ d, size = 'sm' }: { d: Difficulty; size?: 'sm' | 'md' }) {
  return (
    <Badge size={size} tone={DIFFICULTY_TONE[d]}>
      {DIFFICULTY_LABEL[d]}
    </Badge>
  );
}

type Bulk = 'topic' | 'difficulty' | 'delete' | null;

export default function QuestionBank() {
  const readOnly = useOversight();
  const supported = useQbank((s) => s.supported);
  const [scope, setScope] = useState<BankScope>('all');
  const [topic, setTopic] = useState<string | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty | ''>('');
  const [type, setType] = useState<QuestionType | ''>('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const [page, setPage] = useState(0);
  const [data, setData] = useState<BankPage | null>(null);
  const [topics, setTopics] = useState<BankTopic[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editor, setEditor] = useState<EditorMode | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [importing, setImporting] = useState(false);
  const [bulk, setBulk] = useState<Bulk>(null);
  const [deleteOne, setDeleteOne] = useState<BankQuestion | null>(null);
  const [acting, setActing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [bulkTopic, setBulkTopic] = useState('');
  const [bulkDiff, setBulkDiff] = useState<Difficulty>('MEDIUM');
  const [togglingId, setTogglingId] = useState<number | null>(null);

  // Tìm kiếm: gõ xong 300 ms mới gọi.
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(0), [scope, topic, difficulty, type, q, mismatch]);

  const query = useMemo(
    () => ({ scope: readOnly ? ('all' as const) : scope, topic: topic ?? undefined, difficulty: difficulty || undefined, type: type || undefined, q, mismatch, page, size: PAGE_SIZE }),
    [readOnly, scope, topic, difficulty, type, q, mismatch, page],
  );

  const seq = useRef(0);
  const load = useCallback(async () => {
    const my = ++seq.current;
    setLoading(true);
    try {
      const [p, t] = await Promise.all([api.bankList(query), api.bankTopics(query.scope)]);
      if (my !== seq.current) return;
      useQbank.getState().setSupported(true);
      setData(p);
      setTopics(t);
      setError(null);
      // Bỏ chọn câu không còn trong trang
      setSelected((s) => new Set([...s].filter((id) => p.items.some((x) => x.id === id))));
    } catch (e) {
      if (my !== seq.current) return;
      if (isUnsupported(e)) useQbank.getState().setSupported(false);
      else setError(errorMessage(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [query]);
  useEffect(() => {
    void load();
  }, [load]);

  const topicNames = useMemo(() => (topics ?? []).map((t) => t.topic), [topics]);
  const items = data?.items ?? [];
  const mineOnPage = items.filter((x) => x.mine);
  const allMineSelected = mineOnPage.length > 0 && mineOnPage.every((x) => selected.has(x.id));
  const pages = data ? Math.max(1, Math.ceil(data.total / (data.size || PAGE_SIZE))) : 1;
  const totalAll = (topics ?? []).reduce((a, t) => a + t.total, 0);

  const toggleSel = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const runBulk = async (action: 'SHARE' | 'UNSHARE' | 'DELETE' | 'SET_TOPIC' | 'SET_DIFFICULTY', value?: string, ids = [...selected]) => {
    if (!ids.length) return;
    setActing(true);
    try {
      const r = await api.bankBulk(ids, action, value);
      const verb = { SHARE: 'Đã bật dùng chung', UNSHARE: 'Đã bỏ dùng chung', DELETE: 'Đã xóa', SET_TOPIC: 'Đã đổi chủ đề', SET_DIFFICULTY: 'Đã đổi độ khó' }[action];
      toast('success', `${verb} ${r.updated} câu hỏi`, r.skipped ? `Bỏ qua ${r.skipped} câu không phải của bạn` : undefined);
      setBulk(null);
      if (action === 'DELETE') setSelected(new Set());
      await load();
    } catch (e) {
      toast('error', 'Thao tác thất bại', errorMessage(e));
    } finally {
      setActing(false);
    }
  };

  const toggleShared = async (x: BankQuestion, v: boolean) => {
    setTogglingId(x.id);
    try {
      await api.bankBulk([x.id], v ? 'SHARE' : 'UNSHARE');
      setData((d) => (d ? { ...d, items: d.items.map((it) => (it.id === x.id ? { ...it, shared: v } : it)) } : d));
    } catch (e) {
      toast('error', 'Không đổi được chế độ dùng chung', errorMessage(e));
    } finally {
      setTogglingId(null);
    }
  };

  const copyToMine = async (x: BankQuestion) => {
    try {
      const c = await api.bankCreate({ topic: x.topic, difficulty: x.difficulty, shared: false, content: x.content });
      toast('success', 'Đã nhân bản về kho của bạn', `Câu #${c.id} · ${c.topic}`);
      await load();
    } catch (e) {
      toast('error', 'Không nhân bản được', apiError(e).message);
    }
  };

  const doDeleteOne = async () => {
    if (!deleteOne) return;
    setActing(true);
    try {
      await api.bankDelete(deleteOne.id);
      toast('success', `Đã xóa câu hỏi #${deleteOne.id}`);
      setDeleteOne(null);
      await load();
    } catch (e) {
      toast('error', 'Không xóa được câu hỏi', errorMessage(e));
    } finally {
      setActing(false);
    }
  };

  const exportXlsx = async () => {
    setExporting(true);
    try {
      const all: BankQuestion[] = [];
      for (let p = 0; ; p++) {
        const r = await api.bankList({ ...query, page: p, size: 200 });
        all.push(...r.items);
        if (!r.items.length || all.length >= r.total) break;
      }
      if (!all.length) {
        toast('info', 'Không có câu hỏi nào để xuất');
        return;
      }
      await downloadSheetsXlsx([exportSheet(all)], exportFileName());
      toast('success', `Đã xuất ${all.length} câu hỏi`, 'File cùng mẫu nhập – sửa rồi nhập lại được.');
    } catch (e) {
      toast('error', 'Không xuất được file Excel', errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const openEditor = (m: EditorMode) => {
    setEditorKey((k) => k + 1);
    setEditor(m);
  };

  if (supported === false) {
    return (
      <Page>
        <PageHeader title="Ngân hàng câu hỏi" />
        <div className="card">
          <Empty icon={<Library />} title="Máy chủ chưa hỗ trợ ngân hàng câu hỏi">
            Máy chủ đang dùng phiên bản cũ (chưa có /question-bank). Cập nhật Máy chủ để soạn, nhập và tạo đề theo ma trận.
          </Empty>
        </div>
      </Page>
    );
  }

  return (
    <Page wide>
      <PageHeader
        title="Ngân hàng câu hỏi"
        subtitle={
          readOnly
            ? 'Mọi câu hỏi của các giảng viên – chỉ xem.'
            : 'Kho câu hỏi riêng của bạn + câu giảng viên khác bật "Dùng chung". Tạo đề theo ma trận chủ đề × độ khó ở trang Bài kiểm tra.'
        }
        meta={
          topics && (
            <Badge tone="muted" size="sm">
              <span className="num">{totalAll}</span> câu · <span className="num">{topics.length}</span> chủ đề
            </Badge>
          )
        }
        actions={
          <>
            <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
              Làm mới
            </Button>
            <Button icon={<FileSpreadsheet className="h-4 w-4" />} loading={exporting} onClick={() => void exportXlsx()} title="Xuất các câu đang lọc ra Excel (cùng mẫu nhập)">
              Xuất Excel
            </Button>
            {/* Ngân hàng trống → nút Nhập / Soạn chỉ nằm giữa khung trống (không lặp 2 lần) */}
            {!readOnly && totalAll !== 0 && (
              <>
                <Button icon={<FileUp className="h-4 w-4" />} onClick={() => setImporting(true)}>
                  Nhập câu hỏi
                </Button>
                <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => openEditor({ kind: 'create', topic: topic ?? undefined })}>
                  Soạn câu hỏi
                </Button>
              </>
            )}
          </>
        }
      />
      {readOnly && <OversightCallout />}

      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Card title="Chủ đề" icon={<Library />} bodyClassName="p-1.5">
          {!topics ? (
            <div className="flex justify-center py-6">
              <Spinner />
            </div>
          ) : (
            <ul className="space-y-0.5" aria-label="Danh sách chủ đề">
              <TopicItem label="Tất cả chủ đề" total={totalAll} active={topic == null} onClick={() => setTopic(null)} />
              {topics.map((t) => (
                <TopicItem key={t.topic} label={t.topic} total={t.total} t={t} active={topic === t.topic} onClick={() => setTopic(t.topic)} />
              ))}
              {!topics.length && <li className="px-2 py-3 text-center text-xs text-muted">Chưa có chủ đề nào</li>}
            </ul>
          )}
        </Card>

        <section className="card min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
            {!readOnly && (
              <Segmented
                label="Phạm vi"
                value={scope}
                onChange={setScope}
                items={[
                  { key: 'mine', label: 'Của tôi' },
                  { key: 'shared', label: 'Dùng chung' },
                  { key: 'all', label: 'Tất cả' },
                ]}
              />
            )}
            <select className="field w-auto" aria-label="Lọc độ khó" value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty | '')}>
              <option value="">Mọi độ khó</option>
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {DIFFICULTY_LABEL[d]}
                </option>
              ))}
            </select>
            <select className="field w-auto" aria-label="Lọc loại câu" value={type} onChange={(e) => setType(e.target.value as QuestionType | '')}>
              <option value="">Mọi loại câu</option>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input className="field pl-8" aria-label="Tìm câu hỏi" placeholder="Tìm trong nội dung câu hỏi..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Toggle checked={mismatch} onChange={setMismatch}>
              Chỉ câu lệch độ khó
            </Toggle>
          </div>

          {!readOnly && selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-b border-accent/30 bg-accent/[0.06] px-3 py-2" role="toolbar" aria-label="Thao tác hàng loạt">
              <span className="mr-1 text-xs font-semibold text-accent">Đã chọn {selected.size} câu</span>
              <Button size="sm" icon={<Share2 className="h-3.5 w-3.5" />} disabled={acting} onClick={() => void runBulk('SHARE')}>
                Dùng chung
              </Button>
              <Button size="sm" disabled={acting} onClick={() => void runBulk('UNSHARE')}>
                Bỏ dùng chung
              </Button>
              <Button
                size="sm"
                disabled={acting}
                onClick={() => {
                  setBulkTopic(topic ?? '');
                  setBulk('topic');
                }}
              >
                Đổi chủ đề
              </Button>
              <Button size="sm" disabled={acting} onClick={() => setBulk('difficulty')}>
                Đổi độ khó
              </Button>
              <Button size="sm" variant="danger-outline" icon={<Trash2 className="h-3.5 w-3.5" />} disabled={acting} onClick={() => setBulk('delete')}>
                Xóa
              </Button>
              <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} className="ml-auto" onClick={() => setSelected(new Set())}>
                Bỏ chọn
              </Button>
            </div>
          )}

          {error && !data ? (
            <ErrorState title="Không tải được ngân hàng câu hỏi" message={error} onRetry={() => void load()} />
          ) : !data ? (
            <Loading />
          ) : !items.length ? (
            <Empty
              icon={<Library />}
              title={totalAll ? 'Không có câu hỏi khớp bộ lọc' : 'Ngân hàng chưa có câu hỏi'}
              action={
                !readOnly && !totalAll ? (
                  <div className="flex gap-2">
                    <Button size="sm" icon={<FileUp className="h-3.5 w-3.5" />} onClick={() => setImporting(true)}>
                      Nhập câu hỏi
                    </Button>
                    <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => openEditor({ kind: 'create' })}>
                      Soạn câu hỏi
                    </Button>
                  </div>
                ) : undefined
              }
            >
              {totalAll ? 'Đổi chủ đề, độ khó, loại câu hoặc từ khóa tìm kiếm.' : readOnly ? 'Các giảng viên chưa soạn câu hỏi nào.' : 'Soạn từng câu, hoặc nhập nhanh từ file Excel theo mẫu / file đề JSON.'}
            </Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base min-w-[820px]">
                <thead>
                  <tr>
                    {!readOnly && (
                      <th className="w-9">
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả câu của tôi trong trang"
                          checked={allMineSelected}
                          disabled={!mineOnPage.length}
                          onChange={() =>
                            setSelected((s) => {
                              const n = new Set(s);
                              for (const x of mineOnPage) {
                                if (allMineSelected) n.delete(x.id);
                                else n.add(x.id);
                              }
                              return n;
                            })
                          }
                        />
                      </th>
                    )}
                    <th>Nội dung</th>
                    <th className="w-28">Độ khó</th>
                    <th className="w-44">Độ khó thực tế</th>
                    <th className="w-14 text-right">Điểm</th>
                    <th className="w-24">Dùng chung</th>
                    <th className="w-px text-right">
                      <span className="sr-only">Thao tác</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x) => {
                    const warn = mismatchText(x);
                    return (
                      <tr key={x.id} className={cx('align-top', selected.has(x.id) && 'bg-accent/[0.05]')}>
                        {!readOnly && (
                          <td>
                            <input type="checkbox" aria-label={`Chọn câu #${x.id}`} disabled={!x.mine} title={x.mine ? undefined : 'Chỉ chọn được câu của bạn'} checked={selected.has(x.id)} onChange={() => toggleSel(x.id)} />
                          </td>
                        )}
                        <td>
                          <div className="flex items-start gap-1.5 text-sm" title={x.content.question}>
                            <span className="num shrink-0 text-2xs text-muted">#{x.id}</span>
                            <span className="line-clamp-2">{shortText(x.content.question, 220)}</span>
                            {x.content.image && <ImageIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-label="Có ảnh" />}
                          </div>
                          {/* Chủ đề · loại câu · người tạo gộp 1 dòng phụ – bảng vừa màn 1440 px, nút Sửa/Xóa luôn thấy */}
                          <div className="mt-0.5 text-2xs text-muted">
                            {x.topic} · {TYPE_LABEL[x.type ?? x.content.type]}
                            {!x.mine && <> · của {x.ownerUsername ?? 'tài khoản đã xóa'}</>}
                          </div>
                        </td>
                        <td>
                          <DifficultyBadge d={x.difficulty} />
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5 text-xs">
                            {x.actualDifficulty && (
                              <Badge size="sm" tone={DIFFICULTY_TONE[x.actualDifficulty]} title={`Thực tế: ${DIFFICULTY_LABEL[x.actualDifficulty]}`}>
                                {DIFFICULTY_SHORT[x.actualDifficulty]}
                              </Badge>
                            )}
                            <span className={cx('num', x.attempts ? 'text-ink/85' : 'text-muted')}>{actualText(x)}</span>
                          </div>
                          {warn && (
                            <div className="mt-1 flex items-center gap-1 text-2xs font-medium text-warn">
                              <AlertTriangle className="h-3 w-3" /> {warn}
                            </div>
                          )}
                          {x.timesUsed > 0 && <div className="num mt-0.5 text-2xs text-muted">Đã dùng trong {x.timesUsed} ca</div>}
                        </td>
                        <td className="num text-right text-xs">{fmtPoints(x.content.points ?? 1)}</td>
                        <td>
                          {x.mine && !readOnly ? (
                            togglingId === x.id ? (
                              <Spinner className="h-4 w-4" />
                            ) : (
                              <Toggle checked={x.shared} label={`Dùng chung câu #${x.id}`} onChange={(v) => void toggleShared(x, v)} />
                            )
                          ) : x.shared ? (
                            <Badge size="sm" tone="info">
                              Dùng chung
                            </Badge>
                          ) : (
                            <span className="text-2xs text-muted">Riêng</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap text-right">
                          {!readOnly &&
                            (x.mine ? (
                              <span className="inline-flex gap-0.5">
                                <IconButton aria-label="Sửa" title="Sửa" onClick={() => openEditor({ kind: 'edit', q: x })}>
                                  <Pencil className="h-3.5 w-3.5" />
                                </IconButton>
                                <IconButton aria-label="Nhân bản" title="Nhân bản (soạn câu mới từ câu này)" onClick={() => openEditor({ kind: 'copy', q: x })}>
                                  <Copy className="h-3.5 w-3.5" />
                                </IconButton>
                                <IconButton aria-label="Xóa" title="Xóa" className="hover:text-crit" onClick={() => setDeleteOne(x)}>
                                  <Trash2 className="h-3.5 w-3.5" />
                                </IconButton>
                              </span>
                            ) : (
                              <Button size="xs" variant="ghost" icon={<CopyPlus className="h-3.5 w-3.5" />} onClick={() => void copyToMine(x)}>
                                Nhân bản về kho của tôi
                              </Button>
                            ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {data && data.total > 0 && (
            <div className="flex items-center justify-between border-t border-line px-3 py-2 text-xs text-muted">
              <span>
                <span className="num">{data.total}</span> câu hỏi
              </span>
              {pages > 1 && (
                <span className="flex items-center gap-2">
                  <Button size="xs" disabled={page <= 0} onClick={() => setPage((p) => p - 1)}>
                    Trang trước
                  </Button>
                  <span className="num">
                    Trang {page + 1}/{pages}
                  </span>
                  <Button size="xs" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
                    Trang sau
                  </Button>
                </span>
              )}
            </div>
          )}
        </section>
      </div>

      {editor && <QuestionEditor key={editorKey} mode={editor} topics={topicNames} onClose={() => setEditor(null)} onSaved={() => void load()} />}
      {importing && <QuestionImportDialog topics={topicNames} onClose={() => setImporting(false)} onImported={() => void load()} />}

      <Modal
        open={bulk === 'topic'}
        onClose={() => setBulk(null)}
        dismissable={!acting}
        title={`Đổi chủ đề ${selected.size} câu hỏi`}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setBulk(null)} disabled={acting}>
              Hủy
            </Button>
            <Button variant="primary" loading={acting} disabled={!bulkTopic.trim()} onClick={() => void runBulk('SET_TOPIC', bulkTopic.trim())}>
              Đổi chủ đề
            </Button>
          </>
        }
      >
        <label className="label" htmlFor="bulk-topic">
          Chủ đề mới
        </label>
        <input id="bulk-topic" data-autofocus className="input" list="bulk-topic-list" maxLength={100} value={bulkTopic} onChange={(e) => setBulkTopic(e.target.value)} />
        <datalist id="bulk-topic-list">
          {topicNames.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </Modal>
      <Modal
        open={bulk === 'difficulty'}
        onClose={() => setBulk(null)}
        dismissable={!acting}
        title={`Đổi độ khó ${selected.size} câu hỏi`}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setBulk(null)} disabled={acting}>
              Hủy
            </Button>
            <Button variant="primary" loading={acting} onClick={() => void runBulk('SET_DIFFICULTY', bulkDiff)}>
              Đổi độ khó
            </Button>
          </>
        }
      >
        <div className="label">Độ khó mới</div>
        <Segmented
          label="Độ khó mới"
          value={bulkDiff}
          onChange={setBulkDiff}
          items={DIFFICULTIES.map((k) => ({ key: k, label: DIFFICULTY_LABEL[k], tone: DIFFICULTY_TONE[k] }))}
        />
      </Modal>
      <ConfirmDialog open={bulk === 'delete'} danger title={`Xóa ${selected.size} câu hỏi?`} confirmText="Xóa" loading={acting} onCancel={() => setBulk(null)} onConfirm={() => void runBulk('DELETE')}>
        Các câu đã chọn bị xóa khỏi ngân hàng. Ca thi đã tạo vẫn giữ bản sao câu hỏi nên không bị ảnh hưởng.
      </ConfirmDialog>
      <ConfirmDialog open={!!deleteOne} danger title={`Xóa câu hỏi #${deleteOne?.id ?? ''}?`} confirmText="Xóa" loading={acting} onCancel={() => setDeleteOne(null)} onConfirm={() => void doDeleteOne()}>
        <b>{deleteOne ? shortText(deleteOne.content.question, 160) : ''}</b>
        <br />
        Ca thi đã tạo vẫn giữ bản sao câu hỏi nên không bị ảnh hưởng.
      </ConfirmDialog>
    </Page>
  );
}

function TopicItem({ label, total, t, active, onClick }: { label: string; total: number; t?: BankTopic; active: boolean; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={active}
        onClick={onClick}
        className={cx('w-full rounded-lg px-2.5 py-1.5 text-left transition-colors', active ? 'bg-accent/[0.12] text-accent' : 'text-ink/85 hover:bg-surface3/70')}
      >
        <span className="flex items-center justify-between gap-2 text-sm">
          <span className="truncate font-medium">{label}</span>
          <span className="num shrink-0 text-2xs text-muted">{total}</span>
        </span>
        {t && (
          <span className="num mt-0.5 flex gap-2 text-2xs">
            <span className="text-ok">Dễ {t.easy}</span>
            <span className="text-warn">TB {t.medium}</span>
            <span className="text-crit">Khó {t.hard}</span>
            {t.mine > 0 && t.mine < t.total && <span className="text-muted">· của tôi {t.mine}</span>}
          </span>
        )}
      </button>
    </li>
  );
}
