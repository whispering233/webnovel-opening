import type { DraftSummary } from '../../api.ts';
import { DIMENSIONS } from '../../annotate/dimensions.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';

type DraftQueuePaneProps = {
  drafts: DraftSummary[];
  error: unknown;
  onAccept: (draft: DraftSummary) => void;
  onReject: (draftId: string) => void;
  onRefresh: () => void;
  disabled: boolean;
};

const dimensionLabel = (id: string): string => DIMENSIONS.find((dimension) => dimension.id === id)?.label ?? id;

const draftValueText = (value: unknown): string => {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
};

export const DraftQueuePane = ({ drafts, error, onAccept, onReject, onRefresh, disabled }: DraftQueuePaneProps) => (
  <div className="card">
    <div className="row-between">
      <h2 className="card-title">外部草稿审核队列</h2>
      <button type="button" className="button button-small" onClick={onRefresh}>
        刷新队列
      </button>
    </div>
    <p className="small muted">
      草稿来自外部 agent CLI 等工具，存放于本机 <code>.data/annotation-drafts/</code>，不是事实源。只有人工接受并保存后才会写入 <code>observations</code>/<code>evidences</code>；拒绝草稿不产生事实源 diff。
    </p>
    {error ? <ErrorNotice title="读取草稿队列失败" error={error} /> : null}
    {!error && drafts.length === 0 ? (
      <p className="hint-box">
        暂无待审草稿。可用 <code>pnpm data:annotate:import --book &lt;id&gt; --file &lt;draft.json&gt;</code> 导入外部草稿。
      </p>
    ) : null}
    <div className="stack">
      {drafts.map((draft) => (
        <div key={draft.draftId} className="draft-card">
          <div className="row-between">
            <div>
              <strong>{draft.draftId}</strong>
              <span className="table-sub">
                producer：{draft.producer} · status：{draft.status} · {draft.itemCount} 条观测 · {draft.createdAt}
              </span>
            </div>
            <div className="row">
              <button
                type="button"
                className="button button-primary button-small"
                onClick={() => onAccept(draft)}
                disabled={disabled || !draft.observations || draft.observations.length === 0}
              >
                接受并填入表单
              </button>
              <button type="button" className="button button-small" onClick={() => onReject(draft.draftId)}>
                拒绝
              </button>
            </div>
          </div>
          {draft.warnings.length > 0 ? (
            <div className="notice notice-warn">
              <p className="notice-title">警告</p>
              <ul>
                {draft.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {draft.observations && draft.observations.length > 0 ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>维度</th>
                    <th>状态 / 取值</th>
                    <th>位置（章 / 偏移 / 累计）</th>
                    <th>引文</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.observations.map((observation, index) => (
                    <tr key={`${draft.draftId}-${index}`}>
                      <td>
                        {dimensionLabel(observation.dimensionId)}
                        <span className="table-sub mono">{observation.dimensionId}</span>
                      </td>
                      <td>
                        {observation.state}
                        <span className="table-sub">{draftValueText(observation.value)}</span>
                      </td>
                      <td className="mono small">
                        {observation.fromChapter === null
                          ? '—'
                          : `第 ${observation.fromChapter} 章 · ${observation.fromChar ?? '—'} · 累计 ${observation.fromCumulativeChar ?? '—'}`}
                        {observation.toChapter === null
                          ? ''
                          : ` → 第 ${observation.toChapter} 章 · ${observation.toChar ?? '—'} · 累计 ${observation.toCumulativeChar ?? '—'}`}
                      </td>
                      <td className="cell-wide">
                        {observation.evidences.length === 0
                          ? '—'
                          : observation.evidences.map((evidence, evidenceIndex) => (
                              <div key={`${draft.draftId}-${index}-${evidenceIndex}`} className="small">
                                <span className="mono">
                                  第 {evidence.locatorChapter} 章 {evidence.locatorCharStart}–{evidence.locatorCharEnd}
                                </span>
                                ：{evidence.quoteText}
                              </div>
                            ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  </div>
);
