import { useCallback, useEffect, useState } from 'react';
import type { BookFile } from '@webnovel/schema';
import type { DraftSummary } from '../api.ts';
import { getBook, getDrafts } from '../api.ts';
import { BookWorkspaceHeader } from '../components/BookWorkspaceHeader.tsx';
import { DraftQueuePane } from '../components/annotate/DraftQueuePane.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { navigate } from '../router.ts';

export const DraftsPage = ({ id }: { id: string }) => {
  const [book, setBook] = useState<BookFile | null>(null);
  const [bookError, setBookError] = useState<unknown>(null);
  const [drafts, setDrafts] = useState<DraftSummary[]>([]);
  const [draftsError, setDraftsError] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    setBookError(null);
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

  const loadDrafts = useCallback(async () => {
    setDraftsError(null);
    try {
      setDrafts(await getDrafts(id));
    } catch (requestError: unknown) {
      setDraftsError(requestError);
    }
  }, [id]);

  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts]);

  const handleAccept = (draft: DraftSummary): void => {
    navigate(`/novels/${encodeURIComponent(id)}/annotate?draft=${encodeURIComponent(draft.draftId)}`);
  };

  const handleReject = (draftId: string): void => {
    setDrafts((previous) => previous.filter((draft) => draft.draftId !== draftId));
  };

  return (
    <section>
      <BookWorkspaceHeader id={id} title={book ? book.book.title : id} current="drafts" />
      {bookError ? <ErrorNotice title="读取书目失败" error={bookError} /> : null}
      <DraftQueuePane
        bookId={id}
        drafts={drafts}
        error={draftsError}
        onAccept={handleAccept}
        onReject={handleReject}
        onRefresh={() => void loadDrafts()}
        disabled={false}
      />
    </section>
  );
};
