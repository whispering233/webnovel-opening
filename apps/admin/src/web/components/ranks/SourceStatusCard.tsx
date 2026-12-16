import { useState } from 'react';
import { Alert, Button, Card, Collapse } from 'antd';
import type { PlatformStatus } from '../../api.ts';
import { syncDaoSources } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { formatBusinessTime } from '../StatusBadge.tsx';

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
          ? `已使用本地缓存同步 ${result.platformCount} 个平台${result.written ? '（平台来源已更新）' : '（无变化）'}。`
          : `已从 DaoSearch 同步 ${result.platformCount} 个平台${result.written ? '（平台来源已更新）' : '（无变化）'}。`,
      );
      onSynced();
    } catch (requestError) {
      setError(requestError);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Card size="small" className="source-card">
      <Collapse
        ghost
        items={[
          {
            key: 'sources',
            label: (
              <div className="source-summary">
                <strong>平台来源（{platforms.length} 个）</strong>
                <span className="table-sub">
                  {latestSyncedAt ? `最近同步 ${formatBusinessTime(latestSyncedAt)}` : '尚未同步'}
                </span>
              </div>
            ),
            children: (
              <div className="stack">
                <p className="page-lede">从 DaoSearch 同步平台名称与指标定义（24 小时缓存），不修改榜单快照。</p>
                <ul className="list-plain small">
                  {platforms.map((platform) => (
                    <li key={platform.id}>
                      {platform.name}：{platform.syncedAt ? formatBusinessTime(platform.syncedAt) : '未同步'}
                    </li>
                  ))}
                </ul>
                <div className="row">
                  <Button
                    onClick={() => {
                      void handleSync();
                    }}
                    loading={syncing}
                  >
                    同步来源
                  </Button>
                </div>
                {message ? <Alert type="success" showIcon title={message} /> : null}
                {error ? <ErrorNotice title="同步来源失败" error={error} /> : null}
              </div>
            ),
          },
        ]}
      />
    </Card>
  );
};
