import type { RankBoard } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';

type CollectPanelProps = {
  boards: RankBoard[];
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

export const CollectPanel = ({
  boards,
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
  const firstPeriod = existingPeriods[0] ?? '';
  const latestPeriod = existingPeriods.at(-1) ?? '';
  const showSingleBoard = boards.length === 1 && singleBoardLabel !== null;
  const batchDisabled = loading || collecting || batchGenerating || batchDisabledReason !== null;
  return (
    <div className="card">
      <h2 className="card-title">榜单快照</h2>
      <p className="page-lede">切换榜单或期号即读取该期；采集按钮只针对当前所选期号，约 40–55 秒。</p>
      <div className="stack">
        {showSingleBoard ? (
          <p className="board-static">{singleBoardLabel}</p>
        ) : (
          <label className="field">
            <span className="label-text">榜单</span>
            <select value={boardId} onChange={(event) => onBoardChange(event.target.value)} disabled={controlsDisabled || boards.length === 0}>
              {boards.length === 0 ? <option value="">尚无榜单</option> : null}
              {boards.map((board) => (
                <option key={board.id} value={board.id}>
                  {board.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span className="label-text">期号（已结束月份）</span>
          <input
            type="month"
            value={period}
            max={periodMax}
            onChange={(event) => onPeriodChange(event.target.value)}
            disabled={controlsDisabled}
          />
        </label>
        <p className="page-lede">
          {existingPeriods.length > 0
            ? `已有快照 ${existingPeriods.length} 期（${firstPeriod} 至 ${latestPeriod}）`
            : '尚无快照；选择已结束月份后可采集。'}
        </p>
        <label className="field">
          <span className="label-text">筛选当前期（书名 / 作者 / 平台书号）</span>
          <input
            type="search"
            value={q}
            onChange={(event) => onQChange(event.target.value)}
            placeholder="输入关键词"
            disabled={loading}
          />
        </label>
        <p className="small muted">固定采集 top100；采集约 40–55 秒。</p>
        <button
          type="button"
          className="button button-primary collect-button"
          onClick={onCollect}
          disabled={collecting || loading || boardId === '' || period === ''}
        >
          {collecting ? '采集中，约 40–55 秒…' : hasSnapshot ? '重新采集该期榜单' : '采集该期榜单'}
        </button>
        <button
          type="button"
          className="button collect-button"
          onClick={onBatchGenerate}
          disabled={batchDisabled}
        >
          {batchGenerating ? '抓取中…' : '抓取本期书目数据'}
        </button>
        <p className="small muted">{batchDisabledReason ?? batchNote}</p>
        {message ? (
          <div className="notice notice-success" role="status">
            <p className="notice-title">{message}</p>
          </div>
        ) : null}
        {error ? <ErrorNotice title="采集失败" error={error} /> : null}
        {shrinkReasons ? (
          <div className="notice notice-warn" role="alert">
            <p className="notice-title">检测到榜单变化，已拒绝写入</p>
            <ul>
              {shrinkReasons.map((reason, index) => (
                <li key={`${index}-${reason}`}>{reason}</li>
              ))}
            </ul>
            <p>确认后将重新采集该期并写入本次结果（约 40–55 秒）。</p>
            <div className="row">
              <button type="button" className="button" onClick={onConfirmShrink} disabled={collecting}>
                {collecting ? '采集中…' : '确认差异并重新采集（约 40–55 秒）'}
              </button>
              <button type="button" className="button" onClick={onCancelShrink} disabled={collecting}>
                取消
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
