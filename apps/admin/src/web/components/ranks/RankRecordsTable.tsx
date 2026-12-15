import type { RankRecord } from '@webnovel/schema';
import type { RankSnapshotBook } from '../../api.ts';
import { NavLink } from '../NavLink.tsx';
import { rankSelectionKey, sourceLabel, statusLabel, type RankSelectionMap } from './rank-display.ts';

type RankRecordsTableProps = {
  periodKey: string;
  totalCount: number;
  records: RankRecord[];
  books: RankSnapshotBook[];
  platformId: string;
  selected: RankSelectionMap;
  onToggle: (record: RankRecord) => void;
};

export const RankRecordsTable = ({ periodKey, totalCount, records, books, platformId, selected, onToggle }: RankRecordsTableProps) => {
  const bookMap = new Map(books.map((book) => [book.id, book]));
  return (
    <div className="card ranks-table-card">
      <div className="row-between ranks-table-head">
        <h2 className="card-title">{periodKey} 快照</h2>
        <span className="muted small">
          {records.length === totalCount ? `共 ${totalCount} 条` : `筛选 ${records.length} / ${totalCount} 条`}
        </span>
      </div>
      <div className="table-wrap ranks-table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>选</th>
              <th>名次</th>
              <th>书名 / 书目</th>
              <th>作者</th>
              <th>分类</th>
              <th>状态</th>
              <th>来源 / 采集时间</th>
              <th>归因链接</th>
            </tr>
          </thead>
          <tbody>
            {records.map((record, index) => {
              const key = rankSelectionKey(platformId, record.platformBookId);
              const boundBook = record.bookId ? bookMap.get(record.bookId) : undefined;
              const disabled = record.bookId !== null || platformId === '';
              return (
                <tr key={`${record.platformBookId}-${record.sourceKind}-${record.capturedAt}-${index}`}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`选择 ${record.platformTitle ?? record.platformBookId}`}
                      checked={Boolean(selected[key])}
                      disabled={disabled}
                      title={record.bookId !== null ? '已绑定书目' : undefined}
                      onChange={() => onToggle(record)}
                    />
                  </td>
                  <td>{record.rank ?? '—'}</td>
                  <td className="cell-wide">
                    <strong>{record.platformTitle ?? '—'}</strong>
                    {record.bookId ? (
                      <span className="table-sub">
                        <NavLink to={`/books/${encodeURIComponent(record.bookId)}/edit`}>
                          书目：{boundBook?.title ?? record.bookId}
                        </NavLink>
                      </span>
                    ) : (
                      <span className="table-sub">未绑定书目</span>
                    )}
                  </td>
                  <td className="cell-wrap">{record.platformAuthorName ?? '—'}</td>
                  <td className="cell-wrap">{record.platformCategory.length > 0 ? record.platformCategory.join(' / ') : '—'}</td>
                  <td>{statusLabel(record.platformStatus)}</td>
                  <td>
                    {sourceLabel(record.sourceKind)}
                    <span className="table-sub mono">{record.capturedAt}</span>
                  </td>
                  <td>
                    {boundBook?.sourceUrl ? (
                      <a href={boundBook.sourceUrl} target="_blank" rel="noreferrer">
                        DaoSearch
                      </a>
                    ) : (
                      '—'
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
