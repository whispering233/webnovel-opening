import { useState } from 'react';
import type { RankHistoryData } from '../../api.ts';
import { getRankHistory } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { NavLink } from '../NavLink.tsx';
import { sourceLabel } from './rank-display.ts';

export const HistoryView = () => {
  const [qInput, setQInput] = useState('');
  const [data, setData] = useState<RankHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSearch = async (): Promise<void> => {
    const keyword = qInput.trim();
    if (keyword === '') {
      setLocalError('请输入书名、作者或平台书号');
      setError(null);
      setData(null);
      return;
    }
    setLocalError(null);
    setLoading(true);
    setError(null);
    try {
      const result = await getRankHistory(keyword);
      setData(result);
    } catch (requestError) {
      setData(null);
      setError(requestError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="card">
        <div className="form-grid">
          <label className="field">
            <span className="label-text">书名 / 作者 / 平台书号</span>
            <input
              type="search"
              value={qInput}
              onChange={(event) => setQInput(event.target.value)}
              placeholder="输入关键词"
            />
          </label>
        </div>
        <div className="row">
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              void handleSearch();
            }}
            disabled={loading}
          >
            {loading ? '查询中…' : '查询'}
          </button>
        </div>
      </div>

      {localError ? (
        <div className="notice notice-warn" role="status">
          <p>{localError}</p>
        </div>
      ) : null}
      {error ? <ErrorNotice title="查询按书历史失败" error={error} /> : null}
      {!data && !error && !localError ? (
        <p className="hint-box">输入书名、作者或平台书号，查看单本书各期名次。</p>
      ) : null}
      {data && data.books.length === 0 ? <p className="hint-box">没有匹配的榜单记录。</p> : null}
      {data && data.books.length > 0 ? (
        <>
          <div className="notice notice-info" role="status">
            <p>
              匹配 {data.matchedBooks} 本{data.truncated ? '，仅显示前 50 本，请缩小关键词' : ''}。
            </p>
          </div>
          {data.books.map((book) => (
            <div className="card" key={`${book.platformId}:${book.platformBookId}`}>
              <div className="row-between">
                <div>
                  <strong>{book.platformTitle ?? '—'}</strong>
                  <span className="table-sub">
                    {book.platformId} / {book.platformBookId} · {book.platformAuthorName ?? '—'}
                  </span>
                </div>
                <div className="row">
                  {book.bookId ? (
                    <NavLink to={`/books/${encodeURIComponent(book.bookId)}/edit`} className="button button-small">
                      书目：{book.bookId}
                    </NavLink>
                  ) : (
                    <span className="table-sub">未绑定书目</span>
                  )}
                  {book.sourceUrl ? (
                    <a href={book.sourceUrl} target="_blank" rel="noreferrer">
                      DaoSearch
                    </a>
                  ) : null}
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>期号</th>
                      <th>名次</th>
                      <th>书名</th>
                      <th>来源</th>
                      <th>采集时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {book.records.map((record, index) => (
                      <tr key={`${record.periodKey}-${record.sourceKind}-${record.capturedAt}-${index}`}>
                        <td>{record.periodKey ?? '—'}</td>
                        <td>{record.rank ?? '—'}</td>
                        <td className="cell-wrap">{record.platformTitle ?? '—'}</td>
                        <td>{sourceLabel(record.sourceKind)}</td>
                        <td className="mono">{record.capturedAt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </>
      ) : null}
    </>
  );
};
