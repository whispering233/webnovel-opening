import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Input, Modal, Select, Space, Table, type TableProps } from 'antd';
import type { RankBoard, RankManualResult, RankRecordView } from '../../api.ts';
import { saveManualRank } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { boardOptionLabel } from './rank-display.ts';
import {
  buildManualRecordInputs,
  createEmptyManualRow,
  manualRecordsToRows,
  type ManualRow,
} from './manual-form.ts';

type ManualRankModalProps = {
  open: boolean;
  board: RankBoard | undefined;
  platformName: string;
  periodKey: string | null;
  snapshotDate: string | null;
  periodic: boolean;
  initialRecords: RankRecordView[];
  loading: boolean;
  onCancel: () => void;
  onSaved: (result: RankManualResult) => void;
};

const STATUS_OPTIONS = [
  { value: 'serializing', label: '连载中' },
  { value: 'completed', label: '已完结' },
  { value: 'unknown', label: '未知' },
];

const BUCKET_OPTIONS = [
  { value: '', label: '—' },
  { value: 'top10', label: 'Top10' },
  { value: 'top100', label: 'Top100' },
];

const updateRow = (rows: ManualRow[], key: string, patch: Partial<ManualRow>): ManualRow[] =>
  rows.map((row) => (row.key === key ? { ...row, ...patch } : row));

export const ManualRankModal = ({
  open,
  board,
  platformName,
  periodKey,
  snapshotDate,
  periodic,
  initialRecords,
  loading,
  onCancel,
  onSaved,
}: ManualRankModalProps) => {
  const [rows, setRows] = useState<ManualRow[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [localError, setLocalError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const initialManual = useMemo(() => manualRecordsToRows(initialRecords), [initialRecords]);

  useEffect(() => {
    if (!open) return;
    setRows(initialManual.length > 0 ? initialManual : [createEmptyManualRow('row-1')]);
    setNextKey(initialManual.length + 1);
    setLocalError(null);
    setSaveError(null);
    setSaving(false);
  }, [open, initialManual]);

  const addRow = (): void => {
    setRows((previous) => [...previous, createEmptyManualRow(`row-${nextKey}`)]);
    setNextKey((value) => value + 1);
  };
  const removeRow = (key: string): void => {
    setRows((previous) => previous.filter((row) => row.key !== key));
  };

  const handleSave = async (): Promise<void> => {
    if (!board) return;
    const validated = buildManualRecordInputs(rows);
    if (!validated.ok) {
      setLocalError(validated.message);
      setSaveError(null);
      return;
    }
    setLocalError(null);
    setSaveError(null);
    setSaving(true);
    try {
      const result = await saveManualRank({
        boardId: board.id,
        ...(periodic && periodKey !== null ? { period: periodKey } : {}),
        records: validated.records,
      });
      onSaved(result);
    } catch (error) {
      setSaveError(error);
    } finally {
      setSaving(false);
    }
  };

  const columns: TableProps<ManualRow>['columns'] = [
    {
      title: '名次',
      key: 'rank',
      width: 74,
      render: (_, row) => (
        <Input
          size="small"
          className="manual-row-input"
          value={row.rank}
          onChange={(event) => setRows((previous) => updateRow(previous, row.key, { rank: event.target.value }))}
          placeholder="留空"
        />
      ),
    },
    {
      title: '仅上榜',
      key: 'rankBucket',
      width: 96,
      render: (_, row) => (
        <Select
          size="small"
          className="manual-row-input"
          value={row.rankBucket}
          onChange={(value) => setRows((previous) => updateRow(previous, row.key, { rankBucket: value }))}
          options={BUCKET_OPTIONS}
        />
      ),
    },
    {
      title: '平台书号',
      key: 'platformBookId',
      width: 150,
      render: (_, row) => (
        <Input
          size="small"
          value={row.platformBookId}
          onChange={(event) => setRows((previous) => updateRow(previous, row.key, { platformBookId: event.target.value }))}
        />
      ),
    },
    {
      title: '书名',
      key: 'platformTitle',
      width: 180,
      render: (_, row) => (
        <Input
          size="small"
          value={row.platformTitle}
          onChange={(event) => setRows((previous) => updateRow(previous, row.key, { platformTitle: event.target.value }))}
        />
      ),
    },
    {
      title: '作者名',
      key: 'platformAuthorName',
      width: 130,
      render: (_, row) => (
        <Input
          size="small"
          value={row.platformAuthorName}
          onChange={(event) => setRows((previous) => updateRow(previous, row.key, { platformAuthorName: event.target.value }))}
        />
      ),
    },
    {
      title: '平台作者 ID',
      key: 'platformAuthorId',
      width: 140,
      render: (_, row) => (
        <Input
          size="small"
          value={row.platformAuthorId}
          onChange={(event) => setRows((previous) => updateRow(previous, row.key, { platformAuthorId: event.target.value }))}
        />
      ),
    },
    {
      title: '分类（用 / 分隔）',
      key: 'platformCategory',
      width: 160,
      render: (_, row) => (
        <Input
          size="small"
          value={row.platformCategory}
          onChange={(event) => setRows((previous) => updateRow(previous, row.key, { platformCategory: event.target.value }))}
        />
      ),
    },
    {
      title: '连载状态',
      key: 'platformStatus',
      width: 112,
      render: (_, row) => (
        <Select
          size="small"
          className="manual-row-input"
          value={row.platformStatus}
          onChange={(value) => setRows((previous) => updateRow(previous, row.key, { platformStatus: value }))}
          options={STATUS_OPTIONS}
        />
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 70,
      render: (_, row) => (
        <Button size="small" danger onClick={() => removeRow(row.key)} disabled={saving}>
          删除
        </Button>
      ),
    },
  ];

  const periodLabel = periodic
    ? `期号 ${periodKey ?? '—'}`
    : `当前快照 ${snapshotDate ?? periodKey ?? '—'}（无固定周期）`;

  return (
    <Modal
      open={open}
      title={board ? `手动录入榜单 · ${boardOptionLabel(platformName, board.name)}` : '手动录入榜单'}
      width={1120}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      onOk={() => {
        void handleSave();
      }}
      onCancel={onCancel}
      destroyOnHidden
    >
      <div className="stack">
        <p className="page-lede">
          {periodLabel}；对照平台榜单页逐行录入或补全。保存后以手动录入来源整组替换该快照的手动记录，已采集记录保留不动，并自动绑定已有书目。
        </p>
        {localError ? <Alert type="error" showIcon title="输入有误" description={localError} /> : null}
        {saveError ? <ErrorNotice title="保存手动录入失败" error={saveError} /> : null}
        <Table<ManualRow>
          rowKey="key"
          columns={columns}
          dataSource={rows}
          pagination={false}
          size="small"
          tableLayout="fixed"
          scroll={{ x: 1080, y: 420 }}
          locale={{ emptyText: '尚未添加记录' }}
        />
        <Space>
          <Button onClick={addRow} disabled={saving || loading}>
            添加一行
          </Button>
          <span className="small muted">名次留空时须选择仅上榜；同一批平台书号与非空名次不得重复。</span>
        </Space>
      </div>
    </Modal>
  );
};
