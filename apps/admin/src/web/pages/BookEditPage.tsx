import { useEffect, useState } from 'react';
import type { BookFile } from '@webnovel/schema';
import { enrichBookMeta, getBook, saveBook } from '../api.ts';
import { BookWorkspaceHeader } from '../components/BookWorkspaceHeader.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { NavLink } from '../components/NavLink.tsx';

type BookMetaPatch = Partial<BookFile['book']>;

const splitLines = (value: string): string[] =>
  value
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

const splitComma = (value: string): string[] =>
  value
    .split(/[,，]/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

const toNullableInt = (value: string): number | null => {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : null;
};

export const BookEditPage = ({ id }: { id: string }) => {
  const [book, setBook] = useState<BookFile | null>(null);
  const [mtimeMs, setMtimeMs] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichMessage, setEnrichMessage] = useState<string | null>(null);
  const [enrichError, setEnrichError] = useState<unknown>(null);
  const [enrichWarnings, setEnrichWarnings] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    setBook(null);
    getBook(id)
      .then((result) => {
        if (cancelled) return;
        setBook(result.book);
        setMtimeMs(result.mtimeMs);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) setLoadError(requestError);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const patchMeta = (patch: BookMetaPatch): void => {
    setBook((previous) => (previous ? { ...previous, book: { ...previous.book, ...patch } } : previous));
  };

  const handleSave = async (): Promise<void> => {
    if (!book) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const result = await saveBook(id, book, mtimeMs);
      setMessage(`已保存到 ${result.path}（updatedAt=${result.updatedAt}）`);
      const fresh = await getBook(id);
      setBook(fresh.book);
      setMtimeMs(fresh.mtimeMs);
    } catch (requestError: unknown) {
      setError(requestError);
    } finally {
      setSaving(false);
    }
  };

  const handleEnrich = async (): Promise<void> => {
    if (!book) return;
    setEnriching(true);
    setEnrichError(null);
    setEnrichMessage(null);
    setEnrichWarnings([]);
    try {
      const result = await enrichBookMeta(id);
      setEnrichMessage(result.changed ? '已补齐书目元数据。' : '书目元数据无变化。');
      setEnrichWarnings(result.warnings);
      const fresh = await getBook(id);
      setBook(fresh.book);
      setMtimeMs(fresh.mtimeMs);
    } catch (requestError) {
      setEnrichError(requestError);
    } finally {
      setEnriching(false);
    }
  };

  const hasEnrichedMeta = book !== null && book.book.sourceKind === 'api';

  return (
    <section>
      <BookWorkspaceHeader
        id={id}
        title={book ? book.book.title : id}
        current="meta"
        lede={
          <>
            保存走 <code>PUT /api/books/{'{id}'}</code>，服务端按 schema 复核位置字段、引文与累计坐标；写入事实源后需人工 review 与 git commit。
          </>
        }
      />

      {book?.book.sourceUrl ? (
        <div className="notice notice-info">
          <p>
            DaoSearch 归因链接：
            <a href={book.book.sourceUrl} target="_blank" rel="noreferrer">
              {book.book.sourceUrl}
            </a>
          </p>
        </div>
      ) : null}

      {loadError ? <ErrorNotice title="读取书目失败" error={loadError} /> : null}
      {error ? <ErrorNotice title="保存失败" error={error} /> : null}
      {enrichError ? <ErrorNotice title="补齐元数据失败" error={enrichError} /> : null}
      {enrichMessage ? (
        <div className="notice notice-success" role="status">
          <p className="notice-title">{enrichMessage}</p>
          {enrichWarnings.length > 0 ? (
            <ul>
              {enrichWarnings.map((warning, index) => (
                <li key={`${index}-${warning}`}>{warning}</li>
              ))}
            </ul>
          ) : null}
          <div className="row next-step-row">
            <NavLink className="button button-small" to={`/novels/${encodeURIComponent(id)}`}>
              去正文获取与切章
            </NavLink>
          </div>
        </div>
      ) : null}
      {message ? (
        <div className="notice notice-success" role="status">
          <p className="notice-title">{message}</p>
          <div className="row next-step-row">
            <NavLink className="button button-small" to={`/novels/${encodeURIComponent(id)}`}>
              去正文获取与切章
            </NavLink>
          </div>
        </div>
      ) : null}

      {book ? (
        <div className="card">
          <h2 className="card-title">元数据</h2>
          <div className="form-grid">
            <label className="field">
              <span className="label-text">书名</span>
              <input value={book.book.title} onChange={(event) => patchMeta({ title: event.target.value })} />
            </label>
            <label className="field">
              <span className="label-text">平台 id（只读）</span>
              <input value={book.book.platformId} readOnly />
            </label>
            <label className="field">
              <span className="label-text">平台书籍 id（只读）</span>
              <input value={book.book.platformBookId} readOnly />
            </label>
            <label className="field">
              <span className="label-text">连载状态</span>
              <select
                value={book.book.status}
                onChange={(event) => patchMeta({ status: event.target.value as BookFile['book']['status'] })}
              >
                <option value="serializing">serializing</option>
                <option value="completed">completed</option>
                <option value="unknown">unknown</option>
              </select>
            </label>
            <label className="field">
              <span className="label-text">频道</span>
              <select
                value={book.book.genderChannel}
                onChange={(event) => patchMeta({ genderChannel: event.target.value as BookFile['book']['genderChannel'] })}
              >
                <option value="male">male</option>
                <option value="female">female</option>
                <option value="unknown">unknown</option>
              </select>
            </label>
            <label className="field">
              <span className="label-text">重要性分层</span>
              <select
                value={book.book.importanceTier}
                onChange={(event) => patchMeta({ importanceTier: event.target.value as BookFile['book']['importanceTier'] })}
              >
                <option value="head">head（头部）</option>
                <option value="waist">waist（腰部）</option>
                <option value="tail">tail（尾部）</option>
                <option value="untiered">untiered（未分层）</option>
              </select>
            </label>
            <label className="field">
              <span className="label-text">全书字数</span>
              <input
                type="number"
                min={0}
                value={book.book.wordCount ?? ''}
                onChange={(event) => patchMeta({ wordCount: toNullableInt(event.target.value) })}
              />
            </label>
            <label className="field">
              <span className="label-text">开书年份</span>
              <input
                type="number"
                min={1900}
                max={2100}
                value={book.book.publishStartYear ?? ''}
                onChange={(event) => patchMeta({ publishStartYear: toNullableInt(event.target.value) })}
              />
            </label>
            <label className="field field-full">
              <span className="label-text">分类（逗号分隔）</span>
              <input
                value={book.book.platformCategory.join('，')}
                onChange={(event) => patchMeta({ platformCategory: splitComma(event.target.value) })}
              />
            </label>
            <label className="field field-full">
              <span className="label-text">平台标签（逗号分隔）</span>
              <input
                value={book.book.platformTags.join('，')}
                onChange={(event) => patchMeta({ platformTags: splitComma(event.target.value) })}
              />
            </label>
            <label className="field field-full">
              <span className="label-text">别名（每行一个）</span>
              <textarea
                value={book.book.altTitles.join('\n')}
                onChange={(event) => patchMeta({ altTitles: splitLines(event.target.value) })}
              />
            </label>
            <label className="field field-full">
              <span className="label-text">入选理由（每行一条）</span>
              <textarea
                value={book.book.includedReason.join('\n')}
                onChange={(event) => patchMeta({ includedReason: splitLines(event.target.value) })}
              />
            </label>
            <label className="field field-full">
              <span className="label-text">简介</span>
              <textarea
                value={book.book.synopsis ?? ''}
                onChange={(event) => patchMeta({ synopsis: event.target.value === '' ? null : event.target.value })}
              />
            </label>
            <label className="field field-full">
              <span className="label-text">DaoSearch 归因链接（sourceUrl）</span>
              <input
                value={book.book.sourceUrl ?? ''}
                onChange={(event) => patchMeta({ sourceUrl: event.target.value === '' ? null : event.target.value })}
              />
            </label>
            <label className="field field-full">
              <span className="label-text">备注</span>
              <textarea
                value={book.book.notes ?? ''}
                onChange={(event) => patchMeta({ notes: event.target.value === '' ? null : event.target.value })}
              />
            </label>
          </div>
          <div className="row">
            <button type="button" className="button button-primary" onClick={() => void handleSave()} disabled={saving || enriching}>
              {saving ? '保存中…' : '保存书目'}
            </button>
            <button
              type="button"
              className="button"
              onClick={() => {
                void handleEnrich();
              }}
              disabled={enriching || saving}
            >
              {enriching ? '补齐中…' : hasEnrichedMeta ? '重新补齐元数据' : '补齐元数据'}
            </button>
            <span className="small muted">mtime：{mtimeMs ?? '—'}</span>
          </div>
        </div>
      ) : null}

      {book ? (
        <div className="card">
          <h2 className="card-title">当前切章与标注概览</h2>
          <dl className="kv-grid">
            <div className="kv-item">
              <dt>切章状态</dt>
              <dd>{book.novelSource ? `已入库（${book.chapters.length} 章）` : '尚无 novelSource / chapters'}</dd>
            </div>
            <div className="kv-item">
              <dt>样本字数</dt>
              <dd>{book.novelSource ? `${book.novelSource.sampledCharCount} 字 / ${book.novelSource.sampledChapterCount} 章` : '—'}</dd>
            </div>
            <div className="kv-item">
              <dt>观测 / 引文</dt>
              <dd>
                {book.observations.length} / {book.evidences.length}
              </dd>
            </div>
            <div className="kv-item">
              <dt>作者关联</dt>
              <dd>{book.authors.length} 位</dd>
            </div>
          </dl>
        </div>
      ) : null}
    </section>
  );
};
