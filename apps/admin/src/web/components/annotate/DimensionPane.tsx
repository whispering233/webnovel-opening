import type { Dimension } from '@webnovel/schema';
import { DIMENSIONS, LAYER_LABELS, LAYER_ORDER } from '../../annotate/dimensions.ts';
import { clearPositions, emptyItem, type DimensionItem, type FormState, type ItemMap, type Selection } from '../../annotate/model.ts';

type DimensionPaneProps = {
  items: ItemMap;
  selection: Selection | null;
  onItemChange: (dimensionId: string, updater: (item: DimensionItem) => DimensionItem) => void;
  onLocate: (dimensionId: string, mode: 'point' | 'range') => void;
  onRemoveEvidence: (dimensionId: string, index: number) => void;
  disabled: boolean;
};

const STATE_OPTIONS: Array<{ value: FormState; label: string }> = [
  { value: 'unset', label: '未评估' },
  { value: 'assessed', label: '已评估' },
  { value: 'absent', label: '评估过无' },
  { value: 'na', label: '不适用' },
];

const DimensionCard = ({
  dimension,
  item,
  selection,
  onItemChange,
  onLocate,
  onRemoveEvidence,
  disabled,
}: {
  dimension: Dimension;
  item: DimensionItem;
  selection: Selection | null;
  onItemChange: DimensionPaneProps['onItemChange'];
  onLocate: DimensionPaneProps['onLocate'];
  onRemoveEvidence: DimensionPaneProps['onRemoveEvidence'];
  disabled: boolean;
}) => {
  const change = (updater: (current: DimensionItem) => DimensionItem): void => onItemChange(dimension.id, updater);
  const setState = (next: FormState): void => {
    if (next === 'unset') {
      change(() => emptyItem(dimension.id));
      return;
    }
    if (next === 'assessed') {
      change((current) => ({ ...current, state: 'assessed' }));
      return;
    }
    change((current) => ({ ...clearPositions(current), state: next, valueText: '', multiValues: [], evidences: [] }));
  };
  const positionFields =
    item.state === 'assessed'
      ? {
          from: item.fromChapter !== null || item.fromChar !== null || item.fromCumulativeChar !== null,
          to: item.toChapter !== null || item.toChar !== null || item.toCumulativeChar !== null,
        }
      : { from: false, to: false };

  return (
    <div className="dimension-card">
      <div className="row-between">
        <div>
          <strong>{dimension.label}</strong>
          <span className="table-sub mono">
            {dimension.id} · {dimension.valueType} · {dimension.cardinality}
          </span>
        </div>
        <div className="row">
          {STATE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={item.state === option.value}
              className={`button button-small ${item.state === option.value ? 'button-active' : ''}`}
              onClick={() => setState(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {dimension.notes ? <p className="small muted">{dimension.notes}</p> : null}

      {item.state === 'unset' ? <p className="small muted">未评估：不写入 observation。</p> : null}
      {item.state === 'absent' || item.state === 'na' ? (
        <p className="hint-box">
          {item.state === 'absent' ? '评估过，未出现或未闭合' : '该维度对此书不适用'}；六个位置字段与引文已清空。
        </p>
      ) : null}

      {dimension.valueType === 'position' && item.state !== 'absent' && item.state !== 'na' ? (
        <div className="stack">
          <div className="row">
            <button
              type="button"
              className="button button-small"
              onClick={() => onLocate(dimension.id, 'point')}
              disabled={disabled || !selection}
            >
              单点定位（选区起点）
            </button>
            <button
              type="button"
              className="button button-small"
              onClick={() => onLocate(dimension.id, 'range')}
              disabled={disabled || !selection}
            >
              区间定位（选区起止）
            </button>
            <button
              type="button"
              className="button button-small"
              onClick={() => change((current) => clearPositions(current))}
            >
              清除位置与引文
            </button>
          </div>
          {!selection ? <p className="small muted">先在左侧正文选中文本，再点击定位。</p> : null}
          {item.state === 'unset' ? <p className="small muted">点击「单点定位」或「区间定位」即设为已评估并填入位置。</p> : null}
          {positionFields.from ? (
            <dl className="kv-grid">
              <div className="kv-item">
                <dt>起点（章 / 文件偏移 / 累计）</dt>
                <dd className="mono">
                  第 {item.fromChapter} 章 · {item.fromChar} · 累计 {item.fromCumulativeChar}
                </dd>
              </div>
              {positionFields.to ? (
                <div className="kv-item">
                  <dt>终点（章 / 文件偏移 / 累计）</dt>
                  <dd className="mono">
                    第 {item.toChapter} 章 · {item.toChar} · 累计 {item.toCumulativeChar}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="hint-box">尚未定位：位置型维度 assessed 需要至少给出起点。</p>
          )}
        </div>
      ) : null}

      {item.state === 'assessed' && dimension.valueType === 'enum' ? (
        dimension.cardinality === 'multi' ? (
          <label className="field">
            <span className="label-text">取值（可多选，每个取值生成一条观测）</span>
            <select
              multiple
              value={item.multiValues}
              onChange={(event) =>
                change((current) => ({
                  ...current,
                  multiValues: Array.from(event.target.selectedOptions).map((option) => option.value),
                }))
              }
            >
              {(dimension.options ?? []).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="field">
            <span className="label-text">取值</span>
            <select value={item.valueText} onChange={(event) => change((current) => ({ ...current, valueText: event.target.value }))}>
              <option value="">— 选择 —</option>
              {(dimension.options ?? []).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        )
      ) : null}

      {item.state === 'assessed' && dimension.valueType === 'boolean' ? (
        <label className="field">
          <span className="label-text">取值</span>
          <select value={item.valueText} onChange={(event) => change((current) => ({ ...current, valueText: event.target.value }))}>
            <option value="">— 选择 —</option>
            <option value="true">是</option>
            <option value="false">否</option>
          </select>
        </label>
      ) : null}

      {item.state === 'assessed' && dimension.valueType === 'ref' ? (
        <label className="field">
          <span className="label-text">ref id（{dimension.refTable ?? 'ref'}）</span>
          <input value={item.valueText} onChange={(event) => change((current) => ({ ...current, valueText: event.target.value }))} />
        </label>
      ) : null}

      {item.state === 'assessed' && (dimension.valueType === 'number' || dimension.valueType === 'ratio' || dimension.valueType === 'scale') ? (
        <label className="field">
          <span className="label-text">
            数值
            {dimension.valueType === 'ratio' ? '（0–1）' : dimension.range ? `（${dimension.range.min}–${dimension.range.max}）` : ''}
          </span>
          <input
            type="number"
            step="any"
            value={item.valueText}
            onChange={(event) => change((current) => ({ ...current, valueText: event.target.value }))}
          />
        </label>
      ) : null}

      {item.state !== 'unset' ? (
        <div className="stack">
          <div className="form-grid">
            <label className="field">
              <span className="label-text">置信度</span>
              <select
                value={item.confidence}
                onChange={(event) =>
                  change((current) => ({
                    ...current,
                    confidence: event.target.value as DimensionItem['confidence'],
                  }))
                }
              >
                <option value="high">high</option>
                <option value="medium">medium</option>
                <option value="low">low</option>
              </select>
            </label>
            <label className="field field-full">
              <span className="label-text">判定备注（≤200 字）</span>
              <input value={item.note} onChange={(event) => change((current) => ({ ...current, note: event.target.value }))} />
            </label>
          </div>
          {item.evidences.length > 0 ? (
            <div>
              <p className="label-text">引文与定位</p>
              <ul className="list-plain stack">
                {item.evidences.map((evidence, index) => (
                  <li key={`${evidence.locatorChapter}-${evidence.locatorCharStart}-${evidence.locatorCharEnd}-${index}`} className="evidence-item">
                    <div className="row-between">
                      <span className="small mono">
                        第 {evidence.locatorChapter} 章 · 文件偏移 {evidence.locatorCharStart}–{evidence.locatorCharEnd}
                      </span>
                      <button
                        type="button"
                        className="button button-small"
                        onClick={() => onRemoveEvidence(dimension.id, index)}
                      >
                        删除引文
                      </button>
                    </div>
                    <blockquote className="quote-preview">{evidence.quoteText}</blockquote>
                    <span className="table-sub">sourceRef：{evidence.sourceRef}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export const DimensionPane = ({ items, selection, onItemChange, onLocate, onRemoveEvidence, disabled }: DimensionPaneProps) => (
  <div className="annotate-right">
    {LAYER_ORDER.map((layer) => {
      const dimensions = DIMENSIONS.filter((dimension) => dimension.layer === layer);
      if (dimensions.length === 0) return null;
      return (
        <div key={layer} className="card">
          <h2 className="card-title">
            {LAYER_LABELS[layer] ?? layer}层（{dimensions.length}）
          </h2>
          <div className="stack">
            {dimensions.map((dimension) => (
              <DimensionCard
                key={dimension.id}
                dimension={dimension}
                item={items[dimension.id] ?? emptyItem(dimension.id)}
                selection={selection}
                onItemChange={onItemChange}
                onLocate={onLocate}
                onRemoveEvidence={onRemoveEvidence}
                disabled={disabled}
              />
            ))}
          </div>
        </div>
      );
    })}
  </div>
);
