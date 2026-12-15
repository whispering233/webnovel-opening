import { ErrorNotice } from '../ErrorNotice.tsx';
import { previousMonthValue } from './rank-display.ts';

type CollectPanelProps = {
  boardName: string;
  activeBoardId: string;
  period: string;
  onPeriodChange: (value: string) => void;
  collecting: boolean;
  message: string | null;
  error: unknown;
  shrinkReasons: string[] | null;
  onCollect: () => void;
  onConfirmShrink: () => void;
  onCancelShrink: () => void;
};

export const CollectPanel = ({
  boardName,
  activeBoardId,
  period,
  onPeriodChange,
  collecting,
  message,
  error,
  shrinkReasons,
  onCollect,
  onConfirmShrink,
  onCancelShrink,
}: CollectPanelProps) => (
  <div className="card">
    <h2 className="card-title">采集榜单快照</h2>
    <div className="form-grid">
      <label className="field">
        <span className="label-text">榜单</span>
        <input value={boardName} readOnly />
      </label>
      <label className="field">
        <span className="label-text">期号（已结束月份）</span>
        <input
          type="month"
          value={period}
          max={previousMonthValue()}
          onChange={(event) => onPeriodChange(event.target.value)}
          disabled={collecting}
        />
      </label>
    </div>
    <p className="page-lede">仅支持已结束月份，固定 top100，同步采集约 40–55 秒；当前月与未来月不可采集。</p>
    <div className="row">
      <button
        type="button"
        className="button button-primary"
        onClick={onCollect}
        disabled={collecting || activeBoardId === '' || period === ''}
      >
        {collecting ? '采集中，约 40–55 秒…' : '采集该期 top100'}
      </button>
    </div>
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
            {collecting ? '采集中…' : '我已核对差异，接受本次变化并重新采集'}
          </button>
          <button type="button" className="button" onClick={onCancelShrink} disabled={collecting}>
            取消
          </button>
        </div>
      </div>
    ) : null}
  </div>
);
