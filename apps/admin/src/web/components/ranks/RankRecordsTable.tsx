import type { MouseEvent } from 'react';
import type { RankRecord } from '@webnovel/schema';
import type { RankSnapshotBook } from '../../api.ts';
import { navigate } from '../../router.ts';
import { bookPlatformKey, sourceAbbr, sourceLabel, statusLabel } from './rank-display.ts';

type RankRecordsTableProps = {
  periodKey: string;
  totalCount: number;
  records: RankRecord[];
  books: RankSnapshotBook[];
  platformId: string;
  capturedAt: string | null;
  sourceSummary: string | null;
  multiSourceBookIds: Set<string>;
  generatingKey: string | null;
  onGenerate: (record: RankRecord) => void;
};

const BookFetchIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path d="M4 1.5h5.2L12.5 4.8V14.5H4z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    <path d="M8 6.5v5M5.5 9H10.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

const BookOpenIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path d="M2.5 3.5h4c.8 0 1.5.7 1.5 1.5v8c0-.6-.7-1-1.5-1h-4z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    <path d="M13.5 3.5h-4C8.7 3.5 8 4.2 8 5v8c0-.6.7-1 1.5-1h4z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
  </svg>
);

const BookOpenLink = ({ to, label }: { to: string; label: string }) => {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return (
    <a
      href={to}
      className="icon-link"
      title={`打开书目：${label}`}
      aria-label={`打开书目：${label}`}
      onClick={handleClick}
    >
      <BookOpenIcon />
    </a>
  );
};

export const RankRecordsTable = ({
  periodKey,
  totalCount,
  records,
  books,
  platformId,
  capturedAt,
  sourceSummary,
  multiSourceBookIds,
  generatingKey,
  onGenerate,
}: RankRecordsTableProps) => {
  const bookMap = new Map(books.map((book) => [book.id, book]));
  return (
    <div className="card ranks-table-card">
      <div className="row-between ranks-table-head">
        <h2 className="card-title">{periodKey} 快照</h2>
        <span className="muted small">
          {records.length === totalCount ? `共 ${totalCount} 条` : `筛选 ${records.length} / ${totalCount} 条`}
          {' · '}抓取时间：{capturedAt ?? '—'}
        </span>
      </div>
      {sourceSummary ? <p className="small muted ranks-source-summary">{sourceSummary}</p> : null}
      <div className="table-wrap ranks-table-scroll">
        <table className="data-table ranks-snapshot-table">
          <colgroup>
            <col className="rank-col-rank" />
            <col className="rank-col-title" />
            <col className="rank-col-author" />
            <col className="rank-col-category" />
            <col className="rank-col-status" />
            <col className="rank-col-books" />
          </colgroup>
          <thead>
            <tr>
              <th>名次</th>
              <th>书名</th>
              <th>作者</th>
              <th>分类</th>
              <th>连载状态</th>
              <th className="rank-col-books">书目状态</th>
            </tr>
          </thead>
          <tbody>
            {records.map((record, index) => {
              const title = record.platformTitle ?? '—';
              const author = record.platformAuthorName ?? '—';
              const category = record.platformCategory.length > 0 ? record.platformCategory.join(' / ') : '—';
              const boundBook = record.bookId ? bookMap.get(record.bookId) : undefined;
              const bookLabel = boundBook?.title ?? record.bookId ?? '';
              const rowKey = bookPlatformKey(platformId, record.platformBookId);
              const busy = generatingKey !== null;
              const rowBusy = generatingKey === rowKey;
              const multiSource = multiSourceBookIds.has(record.platformBookId);
              return (
                <tr key={`${record.platformBookId}-${record.sourceKind}-${record.capturedAt}-${index}`}>
                  <td className="rank-col-rank" title={record.rank === null ? undefined : String(record.rank)}>
                    <span className="rank-cell-text">{record.rank ?? '—'}</span>
                  </td>
                  <td className="rank-col-title" title={record.platformTitle ?? undefined}>
                    <span className="rank-title-wrap">
                      <span className="rank-title-text">{title}</span>
                      {multiSource ? (
                        <span className="source-badge" title={sourceLabel(record.sourceKind)}>
                          {sourceAbbr(record.sourceKind)}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className="rank-col-author" title={record.platformAuthorName ?? undefined}>
                    <span className="rank-cell-text">{author}</span>
                  </td>
                  <td className="rank-col-category" title={category === '—' ? undefined : category}>
                    <span className="rank-cell-text">{category}</span>
                  </td>
                  <td className="rank-col-status">
                    <span className="rank-cell-text">{statusLabel(record.platformStatus)}</span>
                  </td>
                  <td className="rank-col-books">
                    {record.bookId ? (
                      <BookOpenLink to={`/books/${encodeURIComponent(record.bookId)}/edit`} label={bookLabel} />
                    ) : (
                      <button
                        type="button"
                        className="icon-button"
                        title={`抓取书目数据：${record.platformTitle ?? record.platformBookId}`}
                        aria-label={`抓取书目数据：${record.platformTitle ?? record.platformBookId}`}
                        aria-busy={rowBusy}
                        onClick={() => onGenerate(record)}
                        disabled={platformId === '' || busy}
                      >
                        <BookFetchIcon />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
