import { useState } from 'react';
import type { PlatformStatus } from '../../api.ts';
import { syncDaoSources } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';

type SourceStatusCardProps = {
  platforms: PlatformStatus[];
  onSynced: () => void;
};

export const SourceStatusCard = ({ platforms, onSynced }: SourceStatusCardProps) => {
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const latestSyncedAt = platforms
    .map((platform) => platform.syncedAt)
    .filter((value): value is string => value !== null)
    .sort((left, right) => left.localeCompare(right))
    .at(-1);

  const handleSync = async (): Promise<void> => {
    setSyncing(true);
    setMessage(null);
    setError(null);
    try {
      const result = await syncDaoSources();
      setMessage(
        result.fromCache
          ? `已使用本地缓存同步 ${result.platformCount} 个平台${result.written ? '（已更新 platforms.json）' : '（无变化）'}。`
          : `已从 DaoSearch 同步 ${result.platformCount} 个平台${result.written ? '（已更新 platforms.json）' : '（无变化）'}。`,
      );
      onSynced();
    } catch (requestError) {
      setError(requestError);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <details className="card source-details">
      <summary className="source-summary">
        <strong>平台来源（{platforms.length} 个）</strong>
        <span className="table-sub">
          {latestSyncedAt ? `最近同步 ${latestSyncedAt.slice(0, 10)}` : '尚未同步'}
        </span>
      </summary>
      <div className="stack source-details-body">
        <p className="page-lede">从 DaoSearch 同步平台名称与指标定义（24 小时缓存），不修改榜单快照。</p>
        <ul className="list-plain small">
          {platforms.map((platform) => (
            <li key={platform.id}>
              {platform.name}（{platform.id}）：<span className="mono">{platform.syncedAt ?? '未同步'}</span>
            </li>
          ))}
        </ul>
        <div className="row">
          <button
            type="button"
            className="button"
            onClick={() => {
              void handleSync();
            }}
            disabled={syncing}
          >
            {syncing ? '同步中…' : '同步来源'}
          </button>
        </div>
        {message ? (
          <div className="notice notice-success" role="status">
            <p>{message}</p>
          </div>
        ) : null}
        {error ? <ErrorNotice title="同步来源失败" error={error} /> : null}
      </div>
    </details>
  );
};
