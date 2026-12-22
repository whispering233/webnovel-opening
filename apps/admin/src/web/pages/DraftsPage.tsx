import { useCallback, useEffect, useRef, useState } from 'react';
import type { BookFile } from '@webnovel/schema';
import type { AiReviewSummary, DraftSummary } from '../api.ts';
import { getAiReview, getBook, getDrafts, importAiReview } from '../api.ts';
import { createDraftsWorkflow } from '../ai-review.ts';
import { BookWorkspaceHeader } from '../components/BookWorkspaceHeader.tsx';
import { DraftQueuePane } from '../components/annotate/DraftQueuePane.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { navigate } from '../router.ts';

const draftsWorkflow = createDraftsWorkflow({ getDrafts, getAiReview, importAiReview });

type DraftsView = {
  bookId: string;
  drafts: DraftSummary[];
  draftsError: unknown;
  aiReview: AiReviewSummary | null;
  aiReviewError: unknown;
  aiReviewScanning: boolean;
  aiImporting: boolean;
  aiImportError: unknown;
  aiImportMessage: string | null;
};

const emptyView = (bookId: string): DraftsView => ({
  bookId,
  drafts: [],
  draftsError: null,
  aiReview: null,
  aiReviewError: null,
  aiReviewScanning: false,
  aiImporting: false,
  aiImportError: null,
  aiImportMessage: null,
});

export const DraftsPage = ({ id }: { id: string }) => {
  const [book, setBook] = useState<BookFile | null>(null);
  const [bookError, setBookError] = useState<unknown>(null);
  const [viewState, setViewState] = useState<DraftsView>(() => emptyView(id));
  const view = viewState.bookId === id ? viewState : emptyView(id);
  const draftsSeqRef = useRef(0);
  const aiReviewSeqRef = useRef(0);
  const importSeqRef = useRef(0);

  const patchView = useCallback((bookId: string, patch: Partial<Omit<DraftsView, 'bookId'>>): void => {
    setViewState((previous) => ({
      ...(previous.bookId === bookId ? previous : emptyView(bookId)),
      ...patch,
      bookId,
    }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setBookError(null);
    setBook(null);
    getBook(id)
      .then((result) => {
        if (!cancelled) setBook(result.book);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) setBookError(requestError);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const loadAll = useCallback(
    async (targetId: string): Promise<void> => {
      const draftsSeq = ++draftsSeqRef.current;
      const aiReviewSeq = ++aiReviewSeqRef.current;
      patchView(targetId, { draftsError: null, aiReviewError: null, aiReviewScanning: true });
      const outcome = await draftsWorkflow.load(targetId);
      if (draftsSeqRef.current === draftsSeq) {
        patchView(targetId, { drafts: outcome.drafts, draftsError: outcome.draftsError });
      }
      if (aiReviewSeqRef.current === aiReviewSeq) {
        patchView(targetId, { aiReview: outcome.aiReview, aiReviewError: outcome.aiReviewError, aiReviewScanning: false });
      }
    },
    [patchView],
  );

  const loadDrafts = useCallback(
    async (targetId: string): Promise<void> => {
      const seq = ++draftsSeqRef.current;
      patchView(targetId, { draftsError: null });
      try {
        const next = await draftsWorkflow.loadDrafts(targetId);
        if (draftsSeqRef.current !== seq) return;
        patchView(targetId, { drafts: next });
      } catch (requestError: unknown) {
        if (draftsSeqRef.current !== seq) return;
        patchView(targetId, { draftsError: requestError });
      }
    },
    [patchView],
  );

  const scanAiReview = useCallback(
    async (targetId: string): Promise<void> => {
      const seq = ++aiReviewSeqRef.current;
      patchView(targetId, { aiReviewError: null, aiReviewScanning: true, aiImportError: null, aiImportMessage: null });
      try {
        const summary = await draftsWorkflow.scan(targetId);
        if (aiReviewSeqRef.current !== seq) return;
        patchView(targetId, { aiReview: summary });
      } catch (requestError: unknown) {
        if (aiReviewSeqRef.current !== seq) return;
        patchView(targetId, { aiReview: null, aiReviewError: requestError });
      } finally {
        if (aiReviewSeqRef.current === seq) patchView(targetId, { aiReviewScanning: false });
      }
    },
    [patchView],
  );

  useEffect(() => {
    setViewState(emptyView(id));
    draftsSeqRef.current += 1;
    aiReviewSeqRef.current += 1;
    importSeqRef.current += 1;
    void loadAll(id);
    return () => {
      draftsSeqRef.current += 1;
      aiReviewSeqRef.current += 1;
      importSeqRef.current += 1;
    };
  }, [id, loadAll]);

  const handleScanAiReview = (): void => {
    void scanAiReview(id);
  };

  const handleImportAiReview = async (): Promise<void> => {
    if (view.aiImporting) return;
    const importSeq = ++importSeqRef.current;
    patchView(id, { aiImportError: null, aiImportMessage: null, aiImporting: true });
    try {
      const outcome = await draftsWorkflow.importDraft(id);
      if (importSeqRef.current !== importSeq) return;
      draftsSeqRef.current += 1;
      aiReviewSeqRef.current += 1;
      const { result } = outcome;
      patchView(id, {
        aiImportMessage: `已导入 ${result.itemCount} 条建议${result.warnings.length > 0 ? `，警告 ${result.warnings.length} 条` : ''}；请接受并核对后保存。`,
        drafts: outcome.drafts,
        draftsError: null,
        aiReview: outcome.aiReview,
        aiReviewError: null,
        aiReviewScanning: false,
      });
    } catch (requestError: unknown) {
      if (importSeqRef.current !== importSeq) return;
      patchView(id, { aiImportError: requestError });
    } finally {
      if (importSeqRef.current === importSeq) patchView(id, { aiImporting: false });
    }
  };

  const handleAccept = (draft: DraftSummary): void => {
    navigate(`/novels/${encodeURIComponent(id)}/annotate?draft=${encodeURIComponent(draft.draftId)}`);
  };

  const handleReject = (draftId: string): void => {
    patchView(id, { drafts: view.drafts.filter((draft) => draft.draftId !== draftId) });
  };

  return (
    <section>
      <BookWorkspaceHeader id={id} title={book ? book.book.title : id} current="drafts" />
      {bookError ? <ErrorNotice title="读取书目失败" error={bookError} /> : null}
      <DraftQueuePane
        bookId={id}
        drafts={view.drafts}
        error={view.draftsError}
        onAccept={handleAccept}
        onReject={handleReject}
        onRefresh={() => void loadDrafts(id)}
        disabled={false}
        aiReview={view.aiReview}
        aiReviewError={view.aiReviewError}
        aiReviewScanning={view.aiReviewScanning}
        onScanAiReview={handleScanAiReview}
        aiImporting={view.aiImporting}
        aiImportError={view.aiImportError}
        aiImportMessage={view.aiImportMessage}
        onImportAiReview={() => void handleImportAiReview()}
      />
    </section>
  );
};
