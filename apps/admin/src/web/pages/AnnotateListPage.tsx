import { useEffect, useState } from 'react';
import type { BookSummary, SampleStatus } from '../api.ts';
import { listBooks } from '../api.ts';
import { DIMENSIONS } from '../annotate/dimensions.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { NavLink } from '../components/NavLink.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';

const DIMENSION_COUNT = DIMENSIONS.length;

const STATUS_OPTIONS: Array<{ value: '' | SampleStatus; label: string }> = [
  { value: '', label: '全部' },
  { value: 'missing', label: '缺少状态' },
  { value: 'unqualified', label: '不合格' },
  { value: 'qualified', label: '合格' },
];

const COMPLETION_OPTIONS = [
  { value: '', label: '全部' },
  { value: 'incomplete', label: `未完成（<${DIMENSION_COUNT}）` },
  { value: 'complete', label: `已完成（=${DIMENSION_COUNT}）` },
];

type CompletionFilter = '' | 'incomplete' | 'complete';

const completionMatches = (count: number, completion: CompletionFilter): boolean => {
  if (completion === 'incomplete') return count < DIMENSION_COUNT;
  if (completion === 'complete') return count === DIMENSION_COUNT;
  return true;
};

export const AnnotateListPage = () => {
  const [q, setQ] = useState('');
  const [platform, setPlatform] = useState('');
  const [status, setStatus] = useState<'' | SampleStatus>('');
  const [completion, setCompletion] = useState<CompletionFilter>('');
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listBooks({ q: q.trim(), platform })
      .then((data) => {
        if (!cancelled) setBooks(data);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) {
          setBooks(null);
          setError(requestError);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [q, platform, refreshToken]);

  const hasActiveFilters = q.trim() !== '' || platform !== '' || status !== '' || completion !== '';
  const clearFilters = (): void => {
    setQ('');
    setPlatform('');
    setStatus('');
    setCompletion('');
  };
  const visibleBooks =
    books === null
      ? null
      : books.filter(
          (book) =>
            (status === '' || book.sampleStatus === status) &&
            completionMatches(book.assessedDimensionCount, completion),
        );

  return (
    <section>
      <header className="page-head">
        <h1 className="page-title">标注工作台</h1>
        <p className="page-lede">展示全部书目的样本状态与标注完成度，进入单书后可阅读章节、填写 18 维度表单并审核草稿。</p>
      </header>

      <div className="card">
        <div className="form-grid">
          <label className="field">
            <span className="label-text">搜索书名 / 作者</span>
            <input type="search" value={q} onChange={(event) => setQ(event.target.value)} placeholder="输入关键词" />
          </label>
          <label className="field">
            <span className="label-text">平台 id</span>
            <input value={platform} onChange={(event) => setPlatform(event.target.value.trim())} placeholder="如 qidian / fanqie" />
          </label>
          <label className="field">
            <span className="label-text">样本状态</span>
            <select value={status} onChange={(event) => setStatus(event.target.value as '' | SampleStatus)}>
              {STATUS_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label-text">标注完成度</span>
            <select value={completion} onChange={(event) => setCompletion(event.target.value as CompletionFilter)}>
              {COMPLETION_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="row">
          <button type="button" className="button" onClick={() => setRefreshToken((value) => value + 1)} disabled={loading}>
            {loading ? '加载中…' : '刷新'}
          </button>
        </div>
      </div>

      {error ? <ErrorNotice title="读取标注列表失败" error={error} /> : null}

      {books === null && !error ? <p className="hint-box">正在读取标注列表…</p> : null}

      {visibleBooks !== null && visibleBooks.length === 0 ? (
        hasActiveFilters ? (
          <div className="hint-box stack">
            <p>没有符合条件的书目。</p>
            <div className="row">
              <button type="button" className="button" onClick={clearFilters}>
                清空筛选
              </button>
            </div>
          </div>
        ) : (
          <div className="hint-box stack">
            <p>事实源尚无书目。榜单是抽样框，需先在榜单页抓取榜单记录并生成书目。</p>
            <div className="row">
              <NavLink className="button button-primary" to="/ranks">
                去榜单页
              </NavLink>
            </div>
          </div>
        )
      ) : null}

      {visibleBooks !== null && visibleBooks.length > 0 ? (
        <div className="card table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>书名 / id</th>
                <th>平台</th>
                <th>样本状态与原因</th>
                <th>标注完成度</th>
                <th>观测 / 引文</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {visibleBooks.map((book) => (
                <tr key={book.id}>
                  <td>
                    <strong>{book.title}</strong>
                    <span className="table-sub mono">{book.id}</span>
                  </td>
                  <td>{book.platformId}</td>
                  <td className="cell-wide">
                    <StatusBadge status={book.sampleStatus} />
                    <span className="table-sub">{book.sampleReason}</span>
                  </td>
                  <td>
                    <span className="badge">
                      已评估 {book.assessedDimensionCount}/{DIMENSION_COUNT}
                    </span>
                  </td>
                  <td>
                    {book.observationCount} / {book.evidenceCount}
                  </td>
                  <td>{book.updatedAt}</td>
                  <td>
                    <NavLink className="button button-small button-primary" to={`/novels/${encodeURIComponent(book.id)}/annotate`}>
                      进入标注工作台
                    </NavLink>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
};
