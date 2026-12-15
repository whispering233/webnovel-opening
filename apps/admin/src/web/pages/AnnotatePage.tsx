import { useCallback, useEffect, useState } from 'react';
import type { BookFile } from '@webnovel/schema';
import type { DraftSummary } from '../api.ts';
import { getBook, getChapter, getDrafts, saveBook } from '../api.ts';
import { DIMENSIONS } from '../annotate/dimensions.ts';
import {
  applyDraftToItems,
  buildBookFromItems,
  emptyItem,
  itemsFromBook,
  type DimensionItem,
  type ItemMap,
  type Selection,
} from '../annotate/model.ts';
import { ChapterPane } from '../components/annotate/ChapterPane.tsx';
import { DimensionPane } from '../components/annotate/DimensionPane.tsx';
import { DraftQueuePane } from '../components/annotate/DraftQueuePane.tsx';
import { BookWorkspaceHeader } from '../components/BookWorkspaceHeader.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { NavLink } from '../components/NavLink.tsx';

export const AnnotatePage = ({ id }: { id: string }) => {
  const [book, setBook] = useState<BookFile | null>(null);
  const [mtimeMs, setMtimeMs] = useState<string | null>(null);
  const [bookError, setBookError] = useState<unknown>(null);
  const [items, setItems] = useState<ItemMap>({});
  const [chapterNo, setChapterNo] = useState(1);
  const [chapterText, setChapterText] = useState('');
  const [chapterSha, setChapterSha] = useState('');
  const [chapterError, setChapterError] = useState<unknown>(null);
  const [staleMessage, setStaleMessage] = useState<string | null>(null);
  const [chapterLoading, setChapterLoading] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [annotator, setAnnotator] = useState('admin');
  const [sourceRef, setSourceRef] = useState('');
  const [drafts, setDrafts] = useState<DraftSummary[]>([]);
  const [draftsError, setDraftsError] = useState<unknown>(null);
  const [acceptedDraftId, setAcceptedDraftId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saveSucceeded, setSaveSucceeded] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadDrafts = useCallback(async () => {
    setDraftsError(null);
    try {
      setDrafts(await getDrafts(id));
    } catch (requestError: unknown) {
      setDraftsError(requestError);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    setBookError(null);
    setBook(null);
    setItems({});
    setMessage(null);
    setSaveError(null);
    setSaveSucceeded(false);
    setAcceptedDraftId(null);
    setAnnotator('admin');
    getBook(id)
      .then((result) => {
        if (cancelled) return;
        setBook(result.book);
        setMtimeMs(result.mtimeMs);
        setItems(itemsFromBook(result.book, DIMENSIONS));
        setSourceRef(`${result.book.book.platformId} / ${result.book.book.title}`);
        setChapterNo(result.book.chapters[0]?.index ?? 1);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) setBookError(requestError);
      });
    void loadDrafts();
    return () => {
      cancelled = true;
    };
  }, [id, loadDrafts]);

  useEffect(() => {
    if (!book) return;
    if (book.chapters.length === 0) {
      setChapterText('');
      setChapterSha('');
      setChapterError(null);
      setStaleMessage(null);
      setSelection(null);
      return;
    }
    let cancelled = false;
    setChapterLoading(true);
    setChapterError(null);
    setStaleMessage(null);
    setSelection(null);
    getChapter(id, chapterNo)
      .then((result) => {
        if (cancelled) return;
        setChapterText(result.text);
        setChapterSha(result.sha256);
        const fact = book.chapters.find((chapter) => chapter.index === chapterNo);
        if (!fact) {
          setStaleMessage(`事实源缺少第 ${chapterNo} 章；请先完成切章写回。`);
        } else if (result.sha256 !== fact.sha256) {
          setStaleMessage(`本机第 ${chapterNo} 章切章样本指纹与事实源不一致；请重新切章后刷新页面，当前禁止保存。`);
        }
      })
      .catch((requestError: unknown) => {
        if (cancelled) return;
        setChapterText('');
        setChapterSha('');
        setChapterError(requestError);
      })
      .finally(() => {
        if (!cancelled) setChapterLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [book, chapterNo, id]);

  const assessedCount = DIMENSIONS.filter((dimension) => {
    const state = items[dimension.id]?.state;
    return state === 'assessed' || state === 'absent' || state === 'na';
  }).length;

  const missingMessage =
    book !== null && book.chapters.length === 0
      ? '该书尚无切章事实（novelSource/chapters）；请先上传原文并完成切章后再标注。'
      : null;
  const blockedReason = !book
    ? '书目尚未加载'
    : book.chapters.length === 0
      ? missingMessage
      : chapterError !== null
        ? '本机缺少切章样本，当前禁止保存；请先上传原文并完成切章。'
        : staleMessage
          ? staleMessage
          : chapterText === ''
            ? '章节正文尚未加载，当前禁止保存。'
            : null;

  const changeItem = (dimensionId: string, updater: (item: DimensionItem) => DimensionItem): void => {
    setItems((previous) => {
      const current = previous[dimensionId] ?? emptyItem(dimensionId);
      return { ...previous, [dimensionId]: updater(current) };
    });
  };

  const handleLocate = (dimensionId: string, mode: 'point' | 'range'): void => {
    if (!selection || !book) return;
    setSaveError(null);
    if (selection.cumStart === null || (mode === 'range' && selection.cumEnd === null)) {
      setSaveError(new Error('无法计算累计坐标：事实源缺少章节累计字数或选区偏移越界。'));
      return;
    }
    const sourceRefValue = sourceRef.trim() || `${book.book.platformId} / ${book.book.title}`;
    const newEvidence = {
      existingId: null,
      quoteText: selection.quoteText,
      locatorChapter: selection.chapterIndex,
      locatorCharStart: selection.startChar,
      locatorCharEnd: selection.endChar,
      chapterSha256: chapterSha,
      sourceRef: sourceRefValue,
      quoteKind: 'evidence' as const,
      notes: null,
    };
    changeItem(dimensionId, (current) => {
      const duplicate = current.evidences.some(
        (evidence) =>
          evidence.locatorChapter === newEvidence.locatorChapter &&
          evidence.locatorCharStart === newEvidence.locatorCharStart &&
          evidence.locatorCharEnd === newEvidence.locatorCharEnd &&
          evidence.quoteText === newEvidence.quoteText,
      );
      return {
        ...current,
        state: 'assessed',
        fromChapter: selection.chapterIndex,
        fromChar: selection.startChar,
        fromCumulativeChar: selection.cumStart,
        toChapter: mode === 'range' ? selection.chapterIndex : null,
        toChar: mode === 'range' ? selection.endChar : null,
        toCumulativeChar: mode === 'range' ? selection.cumEnd : null,
        evidences: duplicate ? current.evidences : [...current.evidences, newEvidence],
      };
    });
  };

  const handleAcceptDraft = (draft: DraftSummary): void => {
    if (!book) return;
    setSaveError(null);
    setMessage(null);
    setSaveSucceeded(false);
    try {
      const observations = draft.observations ?? [];
      if (observations.length === 0) throw new Error('草稿不含 observations 内容，无法载入表单');
      const nextItems = applyDraftToItems({ current: items, book, dimensions: DIMENSIONS, draftObservations: observations });
      setItems(nextItems);
      setAnnotator(`draft:${draft.producer}`.slice(0, 40));
      setAcceptedDraftId(draft.draftId);
      setMessage(`已接受草稿 ${draft.draftId}（producer：${draft.producer}）并填入表单；请核对后点击「保存标注」写入事实源。`);
      const evidenceChapter = observations.flatMap((entry) => entry.evidences)[0]?.locatorChapter;
      if (evidenceChapter && evidenceChapter !== chapterNo && book.chapters.some((chapter) => chapter.index === evidenceChapter)) {
        setChapterNo(evidenceChapter);
      }
    } catch (requestError: unknown) {
      setSaveError(requestError);
    }
  };

  const handleRejectDraft = (draftId: string): void => {
    setSaveSucceeded(false);
    setDrafts((previous) => previous.filter((draft) => draft.draftId !== draftId));
    if (acceptedDraftId === draftId) setAcceptedDraftId(null);
    setMessage(`已拒绝草稿 ${draftId}（未写入事实源）。`);
  };

  const handleSave = async (): Promise<void> => {
    if (!book) return;
    setSaving(true);
    setSaveError(null);
    setMessage(null);
    setSaveSucceeded(false);
    try {
      if (blockedReason) throw new Error(blockedReason);
      const updated = buildBookFromItems({
        book,
        dimensions: DIMENSIONS,
        items,
        annotator,
        defaultSourceRef: sourceRef.trim() || `${book.book.platformId} / ${book.book.title}`,
        loadedChapter: chapterText !== '' ? { index: chapterNo, text: chapterText } : null,
        nowDate: new Date().toISOString().slice(0, 10),
      });
      const saved = await saveBook(id, updated, mtimeMs);
      setMessage(`已保存到 ${saved.path}（观测 ${updated.observations.length} 条 / 引文 ${updated.evidences.length} 条；updatedAt=${saved.updatedAt}）`);
      setSaveSucceeded(true);
      if (acceptedDraftId) {
        setDrafts((previous) => previous.filter((draft) => draft.draftId !== acceptedDraftId));
        setAcceptedDraftId(null);
      }
      const fresh = await getBook(id);
      setBook(fresh.book);
      setMtimeMs(fresh.mtimeMs);
      setItems(itemsFromBook(fresh.book, DIMENSIONS));
    } catch (requestError: unknown) {
      setSaveError(requestError);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section>
      <BookWorkspaceHeader
        id={id}
        title={book ? book.book.title : id}
        current="annotate"
        lede={
          <>
            <strong>已评估 {assessedCount}/{DIMENSIONS.length}</strong>。左侧只读本机 <code>NN.txt</code>，右侧 18 维度四态表单。保存时按公式计算并校验累计坐标，经 <code>PUT /api/books/{'{id}'}</code> 写入事实源；不内置 LLM，不请求付费/锁定章节。
          </>
        }
      />

      {bookError ? <ErrorNotice title="读取书目失败" error={bookError} /> : null}
      {saveError ? <ErrorNotice title="无法保存" error={saveError} /> : null}
      {message ? (
        <div className="notice notice-success" role="status">
          <p className="notice-title">{message}</p>
          {saveSucceeded ? (
            <div className="row next-step-row">
              <NavLink className="button button-small" to="/annotate">
                返回标注工作台列表
              </NavLink>
              <NavLink className="button button-small" to="/check">
                去数据体检
              </NavLink>
            </div>
          ) : null}
        </div>
      ) : null}

      {book ? (
        <div className="card">
          <div className="form-grid">
            <label className="field">
              <span className="label-text">标注者 annotator（≤40 字）</span>
              <input value={annotator} onChange={(event) => setAnnotator(event.target.value)} />
            </label>
            <label className="field">
              <span className="label-text">默认 sourceRef（平台 / 作者 / 书名）</span>
              <input value={sourceRef} onChange={(event) => setSourceRef(event.target.value)} />
            </label>
          </div>
          <div className="row">
            <button type="button" className="button button-primary" onClick={() => void handleSave()} disabled={saving || blockedReason !== null}>
              {saving ? '保存中…' : '保存标注'}
            </button>
            <span className="small muted">mtime：{mtimeMs ?? '—'}</span>
          </div>
          {blockedReason ? (
            <div className="notice notice-error" role="alert">
              <p className="notice-title">禁止保存</p>
              <p>{blockedReason}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {!book && !bookError ? <p className="hint-box">正在读取书目与本机语料…</p> : null}

      {book ? (
        <div className="annotate-layout">
          <ChapterPane
            book={book}
            chapterNo={chapterNo}
            chapterText={chapterText}
            chapterError={chapterError}
            staleMessage={staleMessage}
            missingMessage={missingMessage}
            loading={chapterLoading}
            selection={selection}
            onChapterChange={(nextChapter) => {
              setChapterNo(nextChapter);
              setSelection(null);
            }}
            onSelectionChange={setSelection}
          />
          <DimensionPane
            items={items}
            selection={selection}
            onItemChange={changeItem}
            onLocate={handleLocate}
            onRemoveEvidence={(dimensionId, index) =>
              changeItem(dimensionId, (current) => ({
                ...current,
                evidences: current.evidences.filter((_, evidenceIndex) => evidenceIndex !== index),
              }))
            }
            disabled={blockedReason !== null}
          />
        </div>
      ) : null}

      {book ? (
        <DraftQueuePane
          bookId={id}
          drafts={drafts}
          error={draftsError}
          onAccept={handleAcceptDraft}
          onReject={handleRejectDraft}
          onRefresh={() => void loadDrafts()}
          disabled={blockedReason !== null}
        />
      ) : null}
    </section>
  );
};
