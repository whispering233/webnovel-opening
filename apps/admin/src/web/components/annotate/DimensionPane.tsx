import {
  Anchor,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Dropdown,
  Input,
  InputNumber,
  Radio,
  Segmented,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd';
import { DownOutlined } from '@ant-design/icons';
import type { Dimension } from '@webnovel/schema';
import { DIMENSIONS, LAYER_LABELS, LAYER_ORDER } from '../../annotate/dimensions.ts';
import { clearPositions, emptyItem, type DimensionItem, type ItemMap, type Selection } from '../../annotate/model.ts';
import { refOptionsFor } from './ref-options.ts';

type DimensionPaneProps = {
  items: ItemMap;
  selection: Selection | null;
  onItemChange: (dimensionId: string, updater: (item: DimensionItem) => DimensionItem) => void;
  onLocate: (dimensionId: string, mode: 'point' | 'range') => void;
  onAddEvidence: (dimensionId: string) => void;
  onRemoveEvidence: (dimensionId: string, index: number) => void;
  disabled: boolean;
};

const CONFIDENCE_LABELS: Record<DimensionItem['confidence'], string> = { high: '高', medium: '中', low: '低' };
const CONFIDENCE_VALUES: Record<string, DimensionItem['confidence']> = { 高: 'high', 中: 'medium', 低: 'low' };

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

const noteText = (dimension: Dimension): string | null => {
  if (!dimension.notes) return null;
  let text = dimension.notes;
  for (const option of dimension.options ?? []) {
    text = text.replace(new RegExp(`\\b${escapeRegExp(option)}\\b\\s*`, 'gu'), '');
  }
  text = text
    .replace(/motifs\s*中\s*axis=trigger\s*的词条/gu, '触发类词条')
    .replace(/motifs\s*中\s*axis=event\s*的词条/gu, '事件类词条')
    .replace(/用\s*state=na/gu, '标记为不适用')
    .replace(/用\s*state=absent\s*表达，不是留空或\s*na/gu, '标记为未出现或未闭合')
    .replace(/state=absent/gu, '未出现或未闭合')
    .replace(/state=na/gu, '不适用');
  return text;
};

const optionLabel = (dimension: Dimension, option: string): string => dimension.optionLabels?.[option] ?? option;

const DimensionCard = ({
  dimension,
  item,
  selection,
  onItemChange,
  onLocate,
  onAddEvidence,
  onRemoveEvidence,
  disabled,
}: {
  dimension: Dimension;
  item: DimensionItem;
  selection: Selection | null;
  onItemChange: DimensionPaneProps['onItemChange'];
  onLocate: DimensionPaneProps['onLocate'];
  onAddEvidence: DimensionPaneProps['onAddEvidence'];
  onRemoveEvidence: DimensionPaneProps['onRemoveEvidence'];
  disabled: boolean;
}) => {
  const change = (updater: (current: DimensionItem) => DimensionItem): void => onItemChange(dimension.id, updater);
  const setValueText = (value: string): void => {
    change((current) => ({ ...current, state: value === '' ? 'unset' : 'assessed', valueText: value }));
  };
  const setMultiValues = (values: string[]): void => {
    change((current) => ({ ...current, state: values.length > 0 ? 'assessed' : 'unset', multiValues: values }));
  };
  const setMarker = (state: 'absent' | 'na' | 'unset'): void => {
    if (state === 'unset') {
      change(() => emptyItem(dimension.id));
      return;
    }
    change((current) => ({ ...clearPositions(current), state, valueText: '', multiValues: [], evidences: [] }));
  };

  const isMarked = item.state === 'absent' || item.state === 'na';
  const notes = noteText(dimension);
  const enumOptions = (dimension.options ?? []).map((option) => ({ value: option, label: optionLabel(dimension, option) }));
  const refOptions = refOptionsFor(dimension);
  const positionItems: Array<{ key: string; label: string; children: string }> = [];
  if (item.fromChapter !== null) {
    positionItems.push({
      key: 'from',
      label: '起点',
      children: `第 ${item.fromChapter} 章${item.fromCumulativeChar !== null ? ` · 累计第 ${item.fromCumulativeChar} 字` : ''}`,
    });
  }
  if (item.toChapter !== null) {
    positionItems.push({
      key: 'to',
      label: '终点',
      children: `第 ${item.toChapter} 章${item.toCumulativeChar !== null ? ` · 累计第 ${item.toCumulativeChar} 字` : ''}`,
    });
  }

  return (
    <div className="dimension-card">
      <div className="row-between">
        <Typography.Text strong>{dimension.label}</Typography.Text>
        <Space size={8} wrap>
          {isMarked ? (
            <>
              <Tag color="warning">{item.state === 'absent' ? '无结果：未出现或未闭合' : '无结果：不适用'}</Tag>
              <Button size="small" onClick={() => setMarker('unset')} disabled={disabled}>
                清除标记
              </Button>
            </>
          ) : (
            <>
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    { key: 'absent', label: '未出现或未闭合' },
                    { key: 'na', label: '不适用' },
                  ],
                  onClick: ({ key }) => setMarker(key as 'absent' | 'na'),
                }}
              >
                <Button size="small" icon={<DownOutlined />} disabled={disabled}>
                  无结果
                </Button>
              </Dropdown>
              {item.state !== 'unset' ? (
                <Button size="small" type="text" onClick={() => setMarker('unset')} disabled={disabled}>
                  清除
                </Button>
              ) : null}
            </>
          )}
        </Space>
      </div>

      {notes ? <Typography.Paragraph type="secondary" className="small">{notes}</Typography.Paragraph> : null}

      {isMarked ? null : (
        <>
          {dimension.valueType === 'position' ? (
            <div className="stack">
              <Space size={8} wrap>
                <Button size="small" disabled={disabled || !selection} onClick={() => onLocate(dimension.id, 'point')}>
                  取选区起点
                </Button>
                <Button size="small" disabled={disabled || !selection} onClick={() => onLocate(dimension.id, 'range')}>
                  取选区区间
                </Button>
                <Button
                  size="small"
                  disabled={disabled}
                  onClick={() => change((current) => ({ ...clearPositions(current), state: 'unset' }))}
                >
                  清除位置
                </Button>
              </Space>
              {!selection ? (
                <Typography.Text type="secondary">先在左侧正文中选中文本，再点击定位按钮。</Typography.Text>
              ) : null}
              {positionItems.length > 0 ? (
                <Descriptions size="small" column={1} items={positionItems} />
              ) : item.state === 'assessed' ? (
                <Typography.Text type="secondary">尚未定位：请在左侧选中文本，再点击「取选区起点」或「取选区区间」。</Typography.Text>
              ) : null}
            </div>
          ) : null}

          {dimension.valueType === 'enum' ? (
            dimension.cardinality === 'multi' ? (
              <div className="stack">
                <Typography.Text type="secondary">取值（可多选）</Typography.Text>
                <Checkbox.Group
                  disabled={disabled}
                  value={item.multiValues}
                  options={enumOptions}
                  onChange={(values) => setMultiValues(values.map(String))}
                />
              </div>
            ) : (
              <div className="stack">
                <Typography.Text type="secondary">取值</Typography.Text>
                <Radio.Group
                  disabled={disabled}
                  value={item.valueText || undefined}
                  optionType="button"
                  buttonStyle="outline"
                  options={enumOptions}
                  onChange={(event) => setValueText(String(event.target.value))}
                />
              </div>
            )
          ) : null}

          {dimension.valueType === 'boolean' ? (
            <div className="stack">
              <Typography.Text type="secondary">取值</Typography.Text>
              <Radio.Group
                disabled={disabled}
                value={item.valueText || undefined}
                optionType="button"
                buttonStyle="outline"
                options={[
                  { value: 'true', label: '是' },
                  { value: 'false', label: '否' },
                ]}
                onChange={(event) => setValueText(String(event.target.value))}
              />
            </div>
          ) : null}

          {dimension.valueType === 'ref' ? (
            <div className="stack">
              <Typography.Text type="secondary">取值</Typography.Text>
              {dimension.cardinality === 'multi' ? (
                <Select
                  mode="multiple"
                  showSearch
                  optionFilterProp="label"
                  allowClear
                  disabled={disabled}
                  value={item.multiValues}
                  options={refOptions}
                  placeholder="请选择"
                  onChange={(values) => setMultiValues(values.map(String))}
                />
              ) : (
                <Select
                  showSearch
                  optionFilterProp="label"
                  allowClear
                  disabled={disabled}
                  value={item.valueText || undefined}
                  options={refOptions}
                  placeholder="请选择"
                  onChange={(value) => setValueText(value === undefined || value === null ? '' : String(value))}
                />
              )}
            </div>
          ) : null}

          {dimension.valueType === 'number' || dimension.valueType === 'ratio' || dimension.valueType === 'scale' ? (
            <div className="stack">
              <Typography.Text type="secondary">
                数值
                {dimension.valueType === 'ratio'
                  ? '（0–1）'
                  : dimension.range
                    ? `（${dimension.range.min}–${dimension.range.max}）`
                    : ''}
              </Typography.Text>
              <InputNumber
                disabled={disabled}
                value={item.valueText === '' ? null : Number(item.valueText)}
                min={dimension.valueType === 'ratio' ? 0 : (dimension.range?.min ?? undefined)}
                max={dimension.valueType === 'ratio' ? 1 : (dimension.range?.max ?? undefined)}
                step={dimension.valueType === 'ratio' ? 0.01 : 1}
                precision={dimension.valueType === 'number' ? 0 : undefined}
                onChange={(value) => {
                  if (value === null || value === undefined) {
                    setValueText('');
                    return;
                  }
                  change((current) => ({ ...current, state: 'assessed', valueText: String(value) }));
                }}
              />
            </div>
          ) : null}

          <Space size={8} wrap>
            <Button size="small" disabled={disabled || !selection} onClick={() => onAddEvidence(dimension.id)}>
              引用当前选区
            </Button>
          </Space>

          {!selection ? (
            <Typography.Text type="secondary">先在左侧正文中选中文本，再点击上方按钮引用。</Typography.Text>
          ) : null}

          {item.evidences.length > 0 ? (
            <div className="stack">
              <Typography.Text type="secondary">引文</Typography.Text>
              <ul className="list-plain stack">
                {item.evidences.map((evidence, index) => (
                  <li
                    key={`${evidence.locatorChapter}-${evidence.locatorCharStart}-${evidence.locatorCharEnd}-${index}`}
                    className="evidence-item"
                  >
                    <div className="row-between">
                      <Typography.Text className="small">第 {evidence.locatorChapter} 章 · 引文</Typography.Text>
                      <Button size="small" onClick={() => onRemoveEvidence(dimension.id, index)} disabled={disabled}>
                        删除
                      </Button>
                    </div>
                    <blockquote className="quote-preview">{evidence.quoteText}</blockquote>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {item.state === 'unset' && item.evidences.length > 0 ? (
            <Typography.Text type="secondary">已添加引文；请填写本条取值或位置后再保存。</Typography.Text>
          ) : null}
        </>
      )}

      {item.state !== 'unset' ? (
        <div className="form-grid">
          <div className="stack">
            <Typography.Text type="secondary">置信度</Typography.Text>
            <Segmented
              disabled={disabled}
              value={CONFIDENCE_LABELS[item.confidence]}
              options={['高', '中', '低']}
              onChange={(value) =>
                change((current) => ({
                  ...current,
                  confidence: CONFIDENCE_VALUES[String(value)] ?? 'low',
                }))
              }
            />
          </div>
          <div className="stack field-full">
            <Typography.Text type="secondary">判定备注</Typography.Text>
            <Input
              disabled={disabled}
              maxLength={200}
              value={item.note}
              placeholder="可选，≤200 字"
              onChange={(event) => change((current) => ({ ...current, note: event.target.value }))}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
};

export const DimensionPane = ({
  items,
  selection,
  onItemChange,
  onLocate,
  onAddEvidence,
  onRemoveEvidence,
  disabled,
}: DimensionPaneProps) => {
  const sections = LAYER_ORDER.map((layer) => {
    const dimensions = DIMENSIONS.filter((dimension) => dimension.layer === layer);
    const completed = dimensions.filter((dimension) => (items[dimension.id]?.state ?? 'unset') !== 'unset').length;
    return { layer, dimensions, completed };
  }).filter((section) => section.dimensions.length > 0);

  return (
    <div className="annotate-right">
      <div className="annotate-anchor">
        <Anchor
          direction="horizontal"
          affix={false}
          offsetTop={16}
          items={sections.map((section) => ({
            key: section.layer,
            href: `#annotate-layer-${section.layer}`,
            title: `${LAYER_LABELS[section.layer] ?? section.layer} ${section.completed}/${section.dimensions.length}`,
          }))}
        />
      </div>
      <div className="stack">
        {sections.map((section) => (
          <section key={section.layer} id={`annotate-layer-${section.layer}`} className="annotate-layer-section">
            <Card size="small" title={`${LAYER_LABELS[section.layer] ?? section.layer}层（${section.dimensions.length}）`}>
              <div className="stack">
                {section.dimensions.map((dimension) => (
                  <DimensionCard
                    key={dimension.id}
                    dimension={dimension}
                    item={items[dimension.id] ?? emptyItem(dimension.id)}
                    selection={selection}
                    onItemChange={onItemChange}
                    onLocate={onLocate}
                    onAddEvidence={onAddEvidence}
                    onRemoveEvidence={onRemoveEvidence}
                    disabled={disabled}
                  />
                ))}
              </div>
            </Card>
          </section>
        ))}
      </div>
    </div>
  );
};
