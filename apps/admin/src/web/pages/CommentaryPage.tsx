import { useEffect, useState } from 'react';
import type { BookFile } from '@webnovel/schema';
import { getBook } from '../api.ts';
import { CommentaryEditor } from '../components/annotate/CommentaryEditor.tsx';
import { BookWorkspaceHeader } from '../components/BookWorkspaceHeader.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';

export const CommentaryPage = ({ id }: { id: string }) => {
  const [book, setBook] = useState<BookFile | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    getBook(id)
      .then((result) => {
        if (!cancelled) setBook(result.book);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) setError(requestError);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <section>
      <BookWorkspaceHeader id={id} title={book ? book.book.title : id} current="commentary" />
      {error ? <ErrorNotice title="读取书目失败" error={error} /> : null}
      <CommentaryEditor bookId={id} />
    </section>
  );
};
