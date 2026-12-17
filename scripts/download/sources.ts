import { qishuxiaAdapter } from './qishuxia.ts';
import type { DownloadSourceAdapter } from './types.ts';

export const DOWNLOAD_SOURCE_ADAPTERS: DownloadSourceAdapter[] = [qishuxiaAdapter];

export type DownloadSourceInfo = { id: string; label: string; searchable: boolean };

export const listDownloadSources = (): DownloadSourceInfo[] =>
  DOWNLOAD_SOURCE_ADAPTERS.map((adapter) => ({
    id: adapter.id,
    label: adapter.label,
    searchable: adapter.search !== undefined,
  }));

export const resolveDownloadSource = (id: string): DownloadSourceAdapter => {
  const adapter = DOWNLOAD_SOURCE_ADAPTERS.find((item) => item.id === id);
  if (!adapter) {
    const supported = DOWNLOAD_SOURCE_ADAPTERS.map((item) => item.id).join(' / ') || '无';
    throw new Error(`未知下载来源：${id}（支持：${supported}）`);
  }
  return adapter;
};
