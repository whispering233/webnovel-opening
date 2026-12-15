import { useState } from 'react';
import type { DraftSummary } from '../../api.ts';
import { importAnnotationDraft } from '../../api.ts';
import { DIMENSIONS } from '../../annotate/dimensions.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';

type DraftQueuePaneProps = {
  bookId: string;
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

export const DraftQueuePane = ({ bookId, drafts, error, onAccept, onReject, onRefresh, disabled }: DraftQueuePaneProps) => {
  const [draftFile, setDraftFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<unknown>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [inputKey, setInputKey] = useState(0);

  const handleImport = async (): Promise<void> => {
    setImportError(null);
    setImportMessage(null);
    if (!draftFile) {
      setImportError(new Error('请选择草稿 JSON 文件'));
      return;
    }
    setImporting(true);
    try {
      const result = await importAnnotationDraft(bookId, draftFile);
      setImportMessage(
        `已导入草稿 ${result.draftId}（status：${result.status}，${result.itemCount} 条观测${result.warnings.length > 0 ? `，警告 ${result.warnings.length} 条` : ''}）；已刷新队列，仍需人工接受并保存后才会写入事实源。`,
      );
      setDraftFile(null);
      setInputKey((value) => value + 1);
      onRefresh();
    } catch (requestError: unknown) {
      setImportError(requestError);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="card">
      <div className="row-between">
        <h2 className="card-title">外部草稿审核队列</h2>
        <button type="button" className="button button-small" onClick={onRefresh}>
          刷新队列
        </button>
      </div>
      <div className="stack draft-import">
        <label className="field">
          <span className="label-text">导入外部草稿 JSON（校验后仍为 pending，需人工审核）</span>
          <input
            key={inputKey}
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              setDraftFile(event.target.files?.[0] ?? null);
              setImportError(null);
              setImportMessage(null);
            }}
          />
        </label>
        <div className="row">
          <button type="button" className="button" onClick={() => void handleImport()} disabled={importing}>
            {importing ? '导入中…' : '导入草稿'}
          </button>
        </div>
      </div>
      {importError ? <ErrorNotice title="导入草稿失败" error={importError} /> : null}
      {importMessage ? (
        <div className="notice notice-success" role="status">
          <p className="notice-title">{importMessage}</p>
        </div>
      ) : null}
      <p className="small muted">
        草稿来自外部生成工具，存放于本机 <code>.data/annotation-drafts/</code>，不是事实源。只有人工接受并保存后才会写入 <code>observations</code>/<code>evidences</code>；拒绝草稿不产生事实源 diff。
      </p>
      {error ? <ErrorNotice title="读取草稿队列失败" error={error} /> : null}
      {!error && drafts.length === 0 ? (
        <p className="hint-box">暂无待审草稿。外部工具生成的草稿经导入校验后会显示在这里。</p>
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
};
