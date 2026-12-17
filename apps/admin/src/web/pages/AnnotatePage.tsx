import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Space } from 'antd';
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
import { CommentaryEditor } from '../components/annotate/CommentaryEditor.tsx';
import { DimensionPane } from '../components/annotate/DimensionPane.tsx';
import { DraftQueuePane } from '../components/annotate/DraftQueuePane.tsx';
import { BookWorkspaceHeader } from '../components/BookWorkspaceHeader.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { navigate } from '../router.ts';

const PANEL_OPEN_KEY = 'wn-annotate-panel-open-v1';

const readPanelOpen = (): boolean => {
  try {
    return window.localStorage.getItem(PANEL_OPEN_KEY) !== 'false';
  } catch {
    return true;
  }
};

const writePanelOpen = (open: boolean): void => {
  try {
    window.localStorage.setItem(PANEL_OPEN_KEY, open ? 'true' : 'false');
  } catch {
    return;
  }
};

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
  const [panelOpen, setPanelOpen] = useState(readPanelOpen);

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
          setStaleMessage(`本书缺少第 ${chapterNo} 章记录；请重新切章后刷新页面。`);
        } else if (result.sha256 !== fact.sha256) {
          setStaleMessage(`本机第 ${chapterNo} 章正文与事实源记录不一致；请重新切章后刷新页面，当前禁止保存。`);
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
      ? '该书尚未完成切章；请先上传原文并完成切章后再标注。'
      : null;
  const blockedReason = !book
    ? '书目尚未加载'
    : book.chapters.length === 0
      ? missingMessage
      : chapterError !== null
        ? '本机缺少切章样本，当前无法保存；请先上传原文并完成切章。'
        : staleMessage
          ? staleMessage
          : chapterText === ''
            ? '章节正文尚未加载，当前无法保存。'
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
      setSaveError(new Error('无法使用当前选区：请重新选择文本后再试。'));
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

  const handleAddEvidence = (dimensionId: string): void => {
    if (!selection || !book || chapterSha === '') {
      setSaveError(new Error('请先在正文中选中文本'));
      return;
    }
    if (selection.quoteText.length > 100) {
      setSaveError(new Error('引文超过单条 100 字上限，请缩小选区。'));
      return;
    }
    setSaveError(null);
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
      return duplicate ? current : { ...current, evidences: [...current.evidences, newEvidence] };
    });
  };

  const handleAcceptDraft = (draft: DraftSummary): void => {
    if (!book) return;
    setSaveError(null);
    setMessage(null);
    setSaveSucceeded(false);
    try {
      const observations = draft.observations ?? [];
      if (observations.length === 0) throw new Error('草稿不含可载入的建议内容');
      const nextItems = applyDraftToItems({ current: items, book, dimensions: DIMENSIONS, draftObservations: observations });
      setItems(nextItems);
      setAnnotator(`draft:${draft.producer}`.slice(0, 40));
      setAcceptedDraftId(draft.draftId);
      setMessage('已接受外部草稿并填入表单；请核对后点击「保存标注」保存。');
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
    setMessage('已忽略该草稿。');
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
      await saveBook(id, updated, mtimeMs);
      setMessage(`已保存：结论 ${updated.observations.length} 条、引文 ${updated.evidences.length} 条。`);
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

  const setPanelOpenPreference = (next: boolean): void => {
    setPanelOpen(next);
    writePanelOpen(next);
  };

  const handleSelectionChange = (next: Selection | null): void => {
    setSelection(next);
    if (next && !panelOpen) setPanelOpenPreference(true);
  };

  const chapterNode = book ? (
    <ChapterPane
      book={book}
      chapterNo={chapterNo}
      chapterText={chapterText}
      chapterError={chapterError}
      staleMessage={staleMessage}
      missingMessage={missingMessage}
      loading={chapterLoading}
      onChapterChange={(nextChapter) => {
        setChapterNo(nextChapter);
        setSelection(null);
      }}
      onSelectionChange={handleSelectionChange}
    />
  ) : null;

  const dimensionNode = book ? (
    <DimensionPane
      items={items}
      selection={selection}
      onItemChange={changeItem}
      onLocate={handleLocate}
      onAddEvidence={handleAddEvidence}
      onRemoveEvidence={(dimensionId, index) =>
        changeItem(dimensionId, (current) => ({
          ...current,
          evidences: current.evidences.filter((_, evidenceIndex) => evidenceIndex !== index),
        }))
      }
      disabled={blockedReason !== null}
    />
  ) : null;

  return (
    <section>
      <BookWorkspaceHeader id={id} title={book ? book.book.title : id} current="annotate" />

      {bookError ? <ErrorNotice title="读取书目失败" error={bookError} /> : null}
      {saveError ? <ErrorNotice title="无法保存" error={saveError} /> : null}
      {book && blockedReason ? (
        <Alert className="section-alert" type="error" showIcon title="当前无法保存" description={blockedReason} />
      ) : null}
      {message ? (
        <Alert
          type="success"
          showIcon
          title={message}
          description={
            saveSucceeded ? (
              <Space wrap size={8}>
                <Button size="small" onClick={() => navigate('/annotate')}>
                  返回标注工作台列表
                </Button>
                <Button size="small" onClick={() => navigate('/check')}>
                  去数据体检
                </Button>
              </Space>
            ) : null
          }
        />
      ) : null}

      {!book && !bookError ? <Alert type="info" showIcon title="正在读取书目与本机语料…" /> : null}

      {book ? (
        <div className="annotate-page">
          <div className="annotate-main">{chapterNode}</div>
          <div className="annotate-panel-slot">
            {panelOpen ? (
              <aside className="annotate-panel" aria-label="批注">
                <div className="annotate-panel-header">
                  <strong>已完成 {assessedCount}/{DIMENSIONS.length}</strong>
                  <Space size={8} wrap>
                    <Button
                      type="primary"
                      onClick={() => void handleSave()}
                      loading={saving}
                      disabled={saving || blockedReason !== null}
                    >
                      保存标注
                    </Button>
                    <Button onClick={() => setPanelOpenPreference(false)}>收起</Button>
                  </Space>
                </div>
                {selection ? (
                  <div className="annotate-selection">
                    <div className="row-between">
                      <strong className="small">
                        已选：第 {selection.chapterIndex} 章
                        {selection.cumStart !== null
                          ? ` · 累计第 ${selection.cumStart}${selection.cumEnd !== null && selection.cumEnd !== selection.cumStart ? `–${selection.cumEnd}` : ''} 字`
                          : ''}
                      </strong>
                      <Button size="small" onClick={() => setSelection(null)}>
                        清除选区
                      </Button>
                    </div>
                    <blockquote className="quote-preview">{selection.quoteText}</blockquote>
                    {selection.quoteText.length > 100 ? (
                      <Alert
                        type="error"
                        showIcon
                        title={`选区 ${selection.quoteText.length} 字，引文超过单条 100 字上限；保存将被拒绝，请缩小选区。`}
                      />
                    ) : null}
                  </div>
                ) : null}
                {dimensionNode}
              </aside>
            ) : (
              <div className="annotate-panel-collapsed">
                <strong>批注已收起</strong>
                <span className="small">已完成 {assessedCount}/{DIMENSIONS.length}</span>
                <Button onClick={() => setPanelOpenPreference(true)}>展开批注</Button>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {book ? <CommentaryEditor bookId={id} /> : null}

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
