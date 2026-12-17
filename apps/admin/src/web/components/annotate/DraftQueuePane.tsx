import { useState } from 'react';
import { Alert, Button, Card, Space, Table, Tag, Typography, Upload, type TableProps, type UploadFile } from 'antd';
import type { DraftObservationItem, DraftSummary } from '../../api.ts';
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

const dimensionLabel = (id: string): string => DIMENSIONS.find((dimension) => dimension.id === id)?.label ?? '未知维度';

const draftValueText = (value: unknown): string => {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
};

const DRAFT_STATE_LABELS: Record<string, string> = {
  assessed: '已填写',
  absent: '无结果：未出现或未闭合',
  na: '无结果：不适用',
};

const formatTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', { hour12: false });
};

const observationValue = (observation: DraftObservationItem): string => {
  if (observation.state !== 'assessed') return DRAFT_STATE_LABELS[observation.state] ?? observation.state;
  const text = draftValueText(observation.value);
  return text === '—' ? '已填写' : text;
};

const observationPosition = (observation: DraftObservationItem): string => {
  if (observation.fromChapter === null) return '—';
  const start = `第 ${observation.fromChapter} 章${observation.fromCumulativeChar !== null ? ` · 累计第 ${observation.fromCumulativeChar} 字` : ''}`;
  if (observation.toChapter === null) return start;
  const end = `第 ${observation.toChapter} 章${observation.toCumulativeChar !== null ? ` · 累计第 ${observation.toCumulativeChar} 字` : ''}`;
  return `${start} → ${end}`;
};

const draftColumns: TableProps<DraftObservationItem>['columns'] = [
  { title: '维度', dataIndex: 'dimensionId', key: 'dimensionId', render: (id: string) => dimensionLabel(id) },
  { title: '建议', key: 'value', render: (_, observation) => observationValue(observation) },
  { title: '位置', key: 'position', render: (_, observation) => observationPosition(observation) },
  {
    title: '引文',
    key: 'evidences',
    render: (_, observation) =>
      observation.evidences.length === 0 ? (
        '—'
      ) : (
        <div className="stack">
          {observation.evidences.map((evidence, index) => (
            <Typography.Text key={`${observation.dimensionId}-${index}`} className="small">
              第 {evidence.locatorChapter} 章：{evidence.quoteText}
            </Typography.Text>
          ))}
        </div>
      ),
  },
];

export const DraftQueuePane = ({ bookId, drafts, error, onAccept, onReject, onRefresh, disabled }: DraftQueuePaneProps) => {
  const [draftFile, setDraftFile] = useState<File | null>(null);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<unknown>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);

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
        `已导入草稿：${result.itemCount} 条建议${result.warnings.length > 0 ? `，警告 ${result.warnings.length} 条` : ''}；需人工接受并保存后才会写入事实源。`,
      );
      setDraftFile(null);
      setFileList([]);
      onRefresh();
    } catch (requestError: unknown) {
      setImportError(requestError);
    } finally {
      setImporting(false);
    }
  };

  return (
    <Card
      title="外部草稿审核队列"
      extra={
        <Button size="small" onClick={onRefresh}>
          刷新队列
        </Button>
      }
    >
      <div className="stack">
        <div className="stack">
          <Typography.Text type="secondary">导入外部工具生成的草稿 JSON（校验后仍需人工审核，不自动写入事实源）</Typography.Text>
          <Upload
            accept=".json,application/json"
            maxCount={1}
            fileList={fileList}
            beforeUpload={(file) => {
              setDraftFile(file as File);
              setFileList([{ uid: file.uid, name: file.name }]);
              setImportError(null);
              setImportMessage(null);
              return false;
            }}
            onChange={({ fileList: nextList }) => {
              if (nextList.length > 0) setFileList(nextList);
            }}
            onRemove={() => {
              setDraftFile(null);
              setFileList([]);
              return true;
            }}
          >
            <Button>选择 JSON 文件</Button>
          </Upload>
          <div>
            <Button onClick={() => void handleImport()} loading={importing} disabled={importing}>
              导入草稿
            </Button>
          </div>
        </div>
        {importError ? <ErrorNotice title="导入草稿失败" error={importError} /> : null}
        {importMessage ? <Alert type="success" showIcon title={importMessage} /> : null}
        <Typography.Text type="secondary">
          草稿来自外部生成工具，不是事实源；只有人工接受并保存后才会写入事实源，拒绝草稿不会产生事实源变更。
        </Typography.Text>
        {error ? <ErrorNotice title="读取草稿队列失败" error={error} /> : null}
        {!error && drafts.length === 0 ? (
          <Alert type="info" showIcon title="暂无待审草稿" description="外部工具生成的草稿经导入校验后会显示在这里。" />
        ) : null}
        <div className="stack">
          {drafts.map((draft) => (
            <div key={draft.draftId} className="draft-card">
              <div className="row-between">
                <Space orientation="vertical" size={0}>
                  <Typography.Text strong>外部草稿 · {draft.itemCount} 条建议</Typography.Text>
                  <Typography.Text type="secondary" className="small">
                    {formatTime(draft.createdAt)}
                  </Typography.Text>
                </Space>
                <Space size={8} wrap>
                  <Button
                    type="primary"
                    size="small"
                    onClick={() => onAccept(draft)}
                    disabled={disabled || !draft.observations || draft.observations.length === 0}
                  >
                    接受并填入表单
                  </Button>
                  <Button size="small" onClick={() => onReject(draft.draftId)}>
                    拒绝
                  </Button>
                </Space>
              </div>
              {draft.warnings.length > 0 ? (
                <Alert
                  type="warning"
                  showIcon
                  title="警告"
                  description={
                    <ul className="list-clean">
                      {draft.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  }
                />
              ) : null}
              {draft.observations && draft.observations.length > 0 ? (
                <Table<DraftObservationItem>
                  columns={draftColumns}
                  dataSource={draft.observations}
                  rowKey={(observation) =>
                    `${observation.dimensionId}-${observation.state}-${String(observation.value)}-${observation.fromChapter ?? ''}-${observation.fromChar ?? ''}-${observation.evidences.length}`
                  }
                  pagination={false}
                  size="small"
                  scroll={{ x: 640 }}
                />
              ) : (
                <Tag>无可填入的建议</Tag>
              )}
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
};
