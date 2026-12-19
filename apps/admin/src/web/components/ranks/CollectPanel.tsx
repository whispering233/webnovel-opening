import { Alert, Button, Card, DatePicker, Input, Select, Space } from 'antd';
import dayjs from 'dayjs';
import { isoWeekKeyOf, periodLimitFor } from '@webnovel/schema';
import type { PlatformStatus, RankBoard } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { boardOptionLabel, isoWeekToDateKey, periodTypeLabel } from './rank-display.ts';
import { isCollectibleRankBoard, periodicTypeOfBoard } from './rank-selection.ts';

type CollectPanelProps = {
  boards: RankBoard[];
  platforms: PlatformStatus[];
  boardId: string;
  singleBoardLabel: string | null;
  nowIso: string;
  onBoardChange: (value: string) => void;
  period: string;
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
  onManualEntry: () => void;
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
  nowIso,
  onBoardChange,
  period,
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
  onManualEntry,
  batchNote,
  batchDisabledReason,
  batchGenerating,
  onBatchGenerate,
}: CollectPanelProps) => {
  const controlsDisabled = loading || collecting;
  const activeBoard = boards.find((board) => board.id === boardId);
  const periodicType = periodicTypeOfBoard(activeBoard);
  const canCollect = isCollectibleRankBoard(activeBoard);
  const boardGroups = buildBoardGroups(boards, platforms);
  const firstPeriod = existingPeriods[0] ?? '';
  const latestPeriod = existingPeriods.at(-1) ?? '';
  const showSingleBoard = boards.length === 1 && singleBoardLabel !== null;
  const batchDisabled = loading || collecting || batchGenerating || batchDisabledReason !== null;
  const collectLabel =
    periodicType === null
      ? hasSnapshot
        ? '重新采集当前榜单'
        : '采集当前榜单'
      : hasSnapshot
        ? '重新采集该期榜单'
        : '采集该期榜单';
  const periodMax = periodicType === null ? null : periodLimitFor(periodicType, nowIso);
  const periodLabel =
    periodicType === 'month'
      ? '期号（已结束月份）'
      : periodicType === 'day'
        ? '期号（已结束日期）'
        : periodicType === 'week'
          ? '期号（ISO 周）'
          : null;

  return (
    <Card title="榜单快照">
      <div className="stack">
        <p className="page-lede">切换榜单或期号即读取该期；所有已登记榜均可手动录入，可采集榜显示采集入口。</p>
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
        {periodicType !== null && periodLabel !== null ? (
          <>
            <div className="filter-field">
              <span className="label-text">{periodLabel}</span>
              {periodicType === 'month' ? (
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
              ) : periodicType === 'day' ? (
                <DatePicker
                  format="YYYY-MM-DD"
                  value={period ? dayjs(period, 'YYYY-MM-DD') : null}
                  maxDate={periodMax ? dayjs(periodMax, 'YYYY-MM-DD') : undefined}
                  onChange={(date) => onPeriodChange(date ? date.format('YYYY-MM-DD') : '')}
                  allowClear={false}
                  placeholder="选择日期"
                  disabled={controlsDisabled}
                />
              ) : (
                <DatePicker
                  picker="week"
                  value={period ? dayjs(isoWeekToDateKey(period)) : null}
                  maxDate={periodMax ? dayjs(isoWeekToDateKey(periodMax)) : undefined}
                  onChange={(date) => onPeriodChange(date ? isoWeekKeyOf(date.format('YYYY-MM-DD')) : '')}
                  allowClear={false}
                  placeholder="选择周"
                  disabled={controlsDisabled}
                />
              )}
            </div>
            <p className="page-lede">
              {existingPeriods.length > 0
                ? `已有快照 ${existingPeriods.length} 期（${firstPeriod} 至 ${latestPeriod}）`
                : '尚无快照；选择期号后可手动录入或采集。'}
            </p>
          </>
        ) : activeBoard !== undefined ? (
          <p className="board-static">
            当前快照：{period || '—'}（{periodTypeLabel(activeBoard.periodType)}，无固定周期）
          </p>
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
            <p className="small muted">最多 top100（榜单不足 100 条时取全部）。</p>
            <Button
              type="primary"
              className="collect-button"
              onClick={onCollect}
              loading={collecting}
              disabled={loading || boardId === '' || period === ''}
            >
              {collecting ? '采集中…' : collectLabel}
            </Button>
          </>
        ) : null}
        <Button
          className="collect-button"
          onClick={onManualEntry}
          disabled={controlsDisabled || boardId === '' || period === ''}
        >
          手动录入榜单
        </Button>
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
                <p>确认后将重新采集当前快照并写入本次结果。</p>
                <Space wrap>
                  <Button onClick={onConfirmShrink} disabled={collecting} loading={collecting}>
                    {collecting ? '采集中…' : '确认差异并重新采集'}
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
