import { useEffect, useState } from 'react';
import type { BookSummary } from '../api.ts';
import { listBooks } from '../api.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { NavLink } from '../components/NavLink.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';

const TIERS = [
  { value: '', label: '全部分层' },
  { value: 'head', label: '头部' },
  { value: 'waist', label: '腰部' },
  { value: 'tail', label: '尾部' },
  { value: 'untiered', label: '未分层' },
];

type PrimaryAction = 'edit' | 'novel' | 'annotate';

const primaryActionOf = (book: BookSummary): PrimaryAction => {
  if (book.sampleStatus !== 'qualified') return 'novel';
  if (book.observationCount === 0) return 'annotate';
  return 'edit';
};

export const BooksPage = () => {
  const [q, setQ] = useState('');
  const [platform, setPlatform] = useState('');
  const [tier, setTier] = useState('');
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listBooks({ q, platform, tier })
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
  }, [q, platform, tier, refreshToken]);

  const hasActiveFilters = q.trim() !== '' || platform !== '' || tier !== '';
  const clearFilters = (): void => {
    setQ('');
    setPlatform('');
    setTier('');
  };

  return (
    <section>
      <header className="page-head">
        <h1 className="page-title">书目列表</h1>
        <p className="page-lede">事实源书目与本地获取/样本状态。样本状态来自本机 data/raw-novel/{'{id}'}.meta.json，不属于事实源。</p>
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
            <span className="label-text">重要性分层</span>
            <select value={tier} onChange={(event) => setTier(event.target.value)}>
              {TIERS.map((item) => (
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

      {error ? <ErrorNotice title="读取书目失败" error={error} /> : null}

      {books === null && !error ? <p className="hint-box">正在读取书目…</p> : null}

      {books !== null && books.length === 0 ? (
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
            <p>已有书目缺少本机语料时，可在书目详情的「正文获取与切章」中上传原文或抓取免费章节。</p>
            <div className="row">
              <NavLink className="button button-primary" to="/ranks">
                去榜单页
              </NavLink>
            </div>
          </div>
        )
      ) : null}

      {books !== null && books.length > 0 ? (
        <div className="card table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>书名 / id</th>
                <th>平台</th>
                <th>分层</th>
                <th>样本状态与原因</th>
                <th>观测 / 引文</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {books.map((book) => {
                const primary = primaryActionOf(book);
                return (
                  <tr key={book.id}>
                    <td>
                      <strong>{book.title}</strong>
                      <span className="table-sub mono">{book.id}</span>
                    </td>
                    <td>{book.platformId}</td>
                    <td>{book.importanceTier}</td>
                    <td className="cell-wide">
                      <StatusBadge status={book.sampleStatus} />
                      <span className="table-sub">{book.sampleReason}</span>
                    </td>
                    <td>
                      {book.observationCount} / {book.evidenceCount}
                    </td>
                    <td>{book.updatedAt}</td>
                    <td>
                      <div className="row">
                        <NavLink className={`button button-small ${primary === 'edit' ? 'button-primary' : ''}`} to={`/books/${encodeURIComponent(book.id)}/edit`}>
                          编辑
                        </NavLink>
                        <NavLink className={`button button-small ${primary === 'novel' ? 'button-primary' : ''}`} to={`/novels/${encodeURIComponent(book.id)}`}>
                          正文获取与切章
                        </NavLink>
                        <NavLink className={`button button-small ${primary === 'annotate' ? 'button-primary' : ''}`} to={`/novels/${encodeURIComponent(book.id)}/annotate`}>
                          标注工作台
                        </NavLink>
                        <NavLink className="button button-small" to={`/novels/${encodeURIComponent(book.id)}?focus=download`}>
                          重新抓取
                        </NavLink>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
};
