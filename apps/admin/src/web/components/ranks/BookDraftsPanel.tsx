import type { BookDraftItemResult } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import type { RankSelectionMap } from './rank-display.ts';

type BookDraftsPanelProps = {
  selected: RankSelectionMap;
  generating: boolean;
  error: unknown;
  results: BookDraftItemResult[] | null;
  onSlugChange: (key: string, value: string) => void;
  onGenerate: () => void;
  onClear: () => void;
};

const resultStatusText = (status: BookDraftItemResult['status']): string => {
  if (status === 'created') return '已创建';
  if (status === 'skipped') return '已跳过';
  return '失败';
};

export const BookDraftsPanel = ({
  selected,
  generating,
  error,
  results,
  onSlugChange,
  onGenerate,
  onClear,
}: BookDraftsPanelProps) => {
  const items = Object.entries(selected);
  return (
    <>
      {items.length > 0 ? (
        <div className="card">
          <h2 className="card-title">生成书目草稿（已选 {items.length} 本）</h2>
          <p className="page-lede">slug 默认为 {'{platformId}-{platformBookId}'}，可逐行修改后生成；已有同 slug 或同平台书籍书目会跳过。</p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>书名</th>
                  <th>平台书号</th>
                  <th>slug</th>
                </tr>
              </thead>
              <tbody>
                {items.map(([key, item]) => (
                  <tr key={key}>
                    <td className="cell-wide">{item.title}</td>
                    <td className="mono">{item.platformBookId}</td>
                    <td>
                      <input
                        className="table-input"
                        value={item.slug}
                        aria-label={`${item.title} 的书目 id`}
                        onChange={(event) => onSlugChange(key, event.target.value)}
                        disabled={generating}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button type="button" className="button button-primary" onClick={onGenerate} disabled={generating}>
              {generating ? '生成中…' : '生成书目草稿'}
            </button>
            <button type="button" className="button" onClick={onClear} disabled={generating}>
              清除选择
            </button>
          </div>
          {error ? <ErrorNotice title="生成书目失败" error={error} /> : null}
        </div>
      ) : null}
      {items.length === 0 && error ? <ErrorNotice title="生成书目失败" error={error} /> : null}
      {results ? (
        <div className="card">
          <h2 className="card-title">生成结果</h2>
          <ul className="list-clean">
            {results.map((item, index) => (
              <li key={`${item.platformId}-${item.platformBookId}-${item.slug}-${index}`}>
                <strong>{item.slug}</strong>：{resultStatusText(item.status)}
                {item.status === 'created'
                  ? `（期号 ${item.periodKey ?? '—'}，作者 ${item.authorId ?? '—'}）`
                  : null}
                {item.code ? `（${item.code}）` : ''}
                {item.reason ? ` ${item.reason}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
};
