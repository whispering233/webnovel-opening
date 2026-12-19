import { DOWNLOAD_SOURCE_ADAPTERS } from '../../../../scripts/download/sources.ts';
import type { DownloadSourceAdapter } from '../../../../scripts/download/types.ts';

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

const tokensFor = (input?: { source?: string | null; sourceUrl?: string | null; adapters?: DownloadSourceAdapter[] }): string[] => {
  const tokens = new Set<string>();
  const adapters = input?.adapters ?? DOWNLOAD_SOURCE_ADAPTERS;
  for (const adapter of adapters) {
    if (adapter.id.trim() !== '') tokens.add(adapter.id.trim());
    if (adapter.label.trim() !== '') tokens.add(adapter.label.trim());
  }
  if (input?.source && input.source.trim() !== '') tokens.add(input.source.trim());
  if (input?.sourceUrl) {
    try {
      const url = new URL(input.sourceUrl);
      tokens.add(url.toString());
      tokens.add(url.hostname);
      tokens.add(url.hostname.replace(/^www\./iu, ''));
    } catch {
      // ignore invalid legacy URL
    }
  }
  return [...tokens].sort((left, right) => right.length - left.length);
};

export const sanitizeUserFacingReason = (
  reason: string,
  input?: { source?: string | null; sourceUrl?: string | null; adapters?: DownloadSourceAdapter[] },
): string => {
  let cleaned = reason;
  for (const token of tokensFor(input)) {
    cleaned = cleaned.replace(new RegExp(escapeRegExp(token), 'giu'), '');
  }
  cleaned = cleaned
    .replace(/\s+/gu, ' ')
    .replace(/\s+([，。；：、])/gu, '$1')
    .replace(/([：:])\s+/gu, '$1')
    .trim();
  return cleaned === '' ? '获取失败' : cleaned;
};
