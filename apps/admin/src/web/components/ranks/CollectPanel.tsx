import { Alert, Button, Card, DatePicker, Input, Select, Space } from 'antd';
import dayjs from 'dayjs';
import type { PlatformStatus, RankBoard } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { boardOptionLabel } from './rank-display.ts';

type CollectPanelProps = {
  boards: RankBoard[];
  platforms: PlatformStatus[];
  boardId: string;
  singleBoardLabel: string | null;
  onBoardChange: (value: string) => void;
  period: string;
  periodMax: string;
  existingPeriods: string[];
  onPeriodChange: (value: string) => void;
  q: string;
  onQChange: (value: string) => void;
  hasSnapshot: boolean;
  loading: boolean;
  collecting: boolean;
  message: string | null;
  error: unknown;
  shrinkReasons: string[] | null;
  onCollect: () => void;
  onConfirmShrink: () => void;
  onCancelShrink: () => void;
  batchNote: string;
  batchDisabledReason: string | null;
  batchGenerating: boolean;
  onBatchGenerate: () => void;
};

const buildBoardGroups = (boards: RankBoard[], platforms: PlatformStatus[]) => {
  const platformNames = new Map(platforms.map((platform) => [platform.id, platform.name]));
  const groups = new Map<string, { label: string; options: Array<{ value: string; label: string }> }>();
  for (const board of boards) {
    const platformName = platformNames.get(board.platformId) ?? board.platformId;
    const group = groups.get(board.platformId) ?? { label: platformName, options: [] };
    group.options.push({ value: board.id, label: boardOptionLabel(platformName, board.name) });
    groups.set(board.platformId, group);
  }
  return [...groups.values()];
};

export const CollectPanel = ({
  boards,
  platforms,
  boardId,
  singleBoardLabel,
  onBoardChange,
  period,
  periodMax,
  existingPeriods,
  onPeriodChange,
  q,
  onQChange,
  hasSnapshot,
  loading,
  collecting,
  message,
  error,
  shrinkReasons,
  onCollect,
  onConfirmShrink,
  onCancelShrink,
  batchNote,
  batchDisabledReason,
  batchGenerating,
  onBatchGenerate,
}: CollectPanelProps) => {
  const controlsDisabled = loading || collecting;
  const activeBoard = boards.find((board) => board.id === boardId);
  const canCollect = activeBoard?.collectible === true && activeBoard.periodType === 'month';
  const boardGroups = buildBoardGroups(boards, platforms);
  const firstPeriod = existingPeriods[0] ?? '';
  const latestPeriod = existingPeriods.at(-1) ?? '';
  const showSingleBoard = boards.length === 1 && singleBoardLabel !== null;
  const batchDisabled = loading || collecting || batchGenerating || batchDisabledReason !== null;
  return (
    <Card title="榜单快照">
      <div className="stack">
        <p className="page-lede">切换榜单或期号即读取该期；仅可采集榜单显示期号与采集入口。</p>
        {showSingleBoard ? (
          <p className="board-static">{singleBoardLabel}</p>
        ) : (
          <div className="filter-field">
            <span className="label-text">榜单</span>
            <Select
              value={boardId === '' ? undefined : boardId}
              onChange={onBoardChange}
              options={boardGroups}
              placeholder="尚无榜单"
              disabled={controlsDisabled || boards.length === 0}
            />
          </div>
        )}
        {canCollect ? (
          <>
            <div className="filter-field">
              <span className="label-text">期号（已结束月份）</span>
              <DatePicker
                picker="month"
                format="YYYY-MM"
                value={period ? dayjs(period, 'YYYY-MM') : null}
                maxDate={periodMax ? dayjs(periodMax, 'YYYY-MM') : undefined}
                onChange={(date) => onPeriodChange(date ? date.format('YYYY-MM') : '')}
                allowClear={false}
                placeholder="选择月份"
                disabled={controlsDisabled}
              />
            </div>
            <p className="page-lede">
              {existingPeriods.length > 0
                ? `已有快照 ${existingPeriods.length} 期（${firstPeriod} 至 ${latestPeriod}）`
                : '尚无快照；选择已结束月份后可采集。'}
            </p>
          </>
        ) : null}
        <div className="filter-field">
          <span className="label-text">筛选当前期（书名 / 作者 / 平台书号）</span>
          <Input
            type="search"
            value={q}
            onChange={(event) => onQChange(event.target.value)}
            placeholder="输入关键词"
            disabled={loading || !hasSnapshot}
            allowClear
          />
        </div>
        {canCollect ? (
          <>
            <p className="small muted">固定采集 top100；采集约 40–55 秒。</p>
            <Button
              type="primary"
              className="collect-button"
              onClick={onCollect}
              loading={collecting}
              disabled={loading || boardId === '' || period === ''}
            >
              {collecting ? '采集中，约 40–55 秒…' : hasSnapshot ? '重新采集该期榜单' : '采集该期榜单'}
            </Button>
          </>
        ) : null}
        <Button
          className="collect-button"
          onClick={onBatchGenerate}
          loading={batchGenerating}
          disabled={batchDisabled}
        >
          {batchGenerating ? '抓取中…' : '抓取本期书目数据'}
        </Button>
        <p className="small muted">{batchDisabledReason ?? batchNote}</p>
        {message ? <Alert type="success" showIcon title={message} /> : null}
        {error ? <ErrorNotice title="采集失败" error={error} /> : null}
        {shrinkReasons ? (
          <Alert
            type="warning"
            showIcon
            title="检测到榜单变化，已拒绝写入"
            description={
              <div className="stack">
                <ul className="list-clean">
                  {shrinkReasons.map((reason, index) => (
                    <li key={`${index}-${reason}`}>{reason}</li>
                  ))}
                </ul>
                <p>确认后将重新采集该期并写入本次结果（约 40–55 秒）。</p>
                <Space wrap>
                  <Button onClick={onConfirmShrink} disabled={collecting} loading={collecting}>
                    {collecting ? '采集中…' : '确认差异并重新采集（约 40–55 秒）'}
                  </Button>
                  <Button onClick={onCancelShrink} disabled={collecting}>
                    取消
                  </Button>
                </Space>
              </div>
            }
          />
        ) : null}
      </div>
    </Card>
  );
};
