import { nhf2tjAdapter } from './nhf2tj.ts';
import { qishuxiaAdapter } from './qishuxia.ts';
import type { DownloadNetwork, DownloadSearchCandidate, DownloadSourceAdapter } from './types.ts';

export const DOWNLOAD_SOURCE_ADAPTERS: DownloadSourceAdapter[] = [qishuxiaAdapter, nhf2tjAdapter];

export type DownloadSourceInfo = { id: string; label: string; searchable: boolean };

export const assertDownloadAdapters = (adapters: DownloadSourceAdapter[]): void => {
  for (const adapter of adapters) {
    if (adapter.search !== undefined) {
      if (typeof adapter.searchCooldownMs !== 'number' || !Number.isFinite(adapter.searchCooldownMs) || adapter.searchCooldownMs < 0) {
        throw new Error(`来源适配器 ${adapter.id} 实现 search 时必须声明 searchCooldownMs`);
      }
    }
  }
};

assertDownloadAdapters(DOWNLOAD_SOURCE_ADAPTERS);

export const listDownloadSources = (adapters: DownloadSourceAdapter[] = DOWNLOAD_SOURCE_ADAPTERS): DownloadSourceInfo[] =>
  adapters.map((adapter) => ({
    id: adapter.id,
    label: adapter.label,
    searchable: adapter.search !== undefined,
  }));

export const hasSearchableDownloadSource = (adapters: DownloadSourceAdapter[] = DOWNLOAD_SOURCE_ADAPTERS): boolean =>
  adapters.some((adapter) => adapter.search !== undefined);

export type SearchableDownloadSourceAdapter = DownloadSourceAdapter & {
  search: (input: { query: string; network: DownloadNetwork }) => Promise<DownloadSearchCandidate[]>;
  searchCooldownMs: number;
};

export const listSearchableDownloadSources = (
  adapters: DownloadSourceAdapter[] = DOWNLOAD_SOURCE_ADAPTERS,
): SearchableDownloadSourceAdapter[] => {
  assertDownloadAdapters(adapters);
  return adapters.filter((adapter): adapter is SearchableDownloadSourceAdapter => adapter.search !== undefined).map((adapter) => ({
    ...adapter,
    searchCooldownMs: adapter.searchCooldownMs as number,
  }));
};

export const resolveDownloadSource = (id: string, adapters: DownloadSourceAdapter[] = DOWNLOAD_SOURCE_ADAPTERS): DownloadSourceAdapter => {
  const adapter = adapters.find((item) => item.id === id);
  if (!adapter) throw new Error(`未知下载来源：${id}`);
  return adapter;
};

export const resolveDownloadSourceByUrl = (url: string, adapters: DownloadSourceAdapter[] = DOWNLOAD_SOURCE_ADAPTERS): DownloadSourceAdapter | null => {
  const trimmed = url.trim();
  if (!/^https?:\/\//u.test(trimmed)) return null;
  for (const adapter of adapters) {
    try {
      if (adapter.matchUrl(trimmed)) return adapter;
    } catch {
      continue;
    }
  }
  return null;
};
