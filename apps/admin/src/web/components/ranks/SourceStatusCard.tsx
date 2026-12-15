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
    <div className="card">
      <div className="row-between">
        <h2 className="card-title">来源状态</h2>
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
      <p className="page-lede">平台名称与 syncedAt 来自 platforms.json；同步走 DaoSearch /sources（本地缓存 24 小时）。</p>
      <ul className="list-plain small">
        {platforms.map((platform) => (
          <li key={platform.id}>
            {platform.name}（{platform.id}）：<span className="mono">{platform.syncedAt ?? '未同步'}</span>
          </li>
        ))}
      </ul>
      {message ? (
        <div className="notice notice-success" role="status">
          <p>{message}</p>
        </div>
      ) : null}
      {error ? <ErrorNotice title="同步来源失败" error={error} /> : null}
    </div>
  );
};
