import { qishuxiaAdapter } from './qishuxia.ts';
import type { DownloadSourceAdapter } from './types.ts';

export const DOWNLOAD_SOURCE_ADAPTERS: DownloadSourceAdapter[] = [qishuxiaAdapter];

export const listDownloadSources = (): Array<{ id: string; label: string }> =>
  DOWNLOAD_SOURCE_ADAPTERS.map((adapter) => ({ id: adapter.id, label: adapter.label }));

export const resolveDownloadSource = (id: string): DownloadSourceAdapter => {
  const adapter = DOWNLOAD_SOURCE_ADAPTERS.find((item) => item.id === id);
  if (!adapter) {
    const supported = DOWNLOAD_SOURCE_ADAPTERS.map((item) => item.id).join(' / ') || '无';
    throw new Error(`未知下载来源：${id}（支持：${supported}）`);
  }
  return adapter;
};
