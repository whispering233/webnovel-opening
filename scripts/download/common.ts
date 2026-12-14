import { createHash } from 'node:crypto';
import { parseChineseNumber } from '../split/titles.ts';

export const NUMERAL = '[0-9０-９零〇一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟廿卅干]+';
const CHAPTER_PATTERN = new RegExp(`^\\s*第\\s*(${NUMERAL})\\s*[章节回话]`, 'u');
const NOTICE_PATTERN = /(欢迎收藏|上架感言|完本感言|请假|公告|求票|总结|通知|感言)/u;
const NOTICE_START_PATTERN = /^(欢迎收藏|上架感言|完本感言|请假|公告|求票|总结|通知|感言)/u;

export const parseChapterNumber = (title: string): number | null => {
  const match = CHAPTER_PATTERN.exec(title.trim());
  if (!match?.[1]) return null;
  return parseChineseNumber(match[1]);
};

export const isNoticeTitle = (title: string): boolean => {
  const trimmed = title.trim();
  if (!NOTICE_PATTERN.test(trimmed)) return false;
  return NOTICE_START_PATTERN.test(trimmed) || parseChapterNumber(trimmed) === null;
};

export const decodeEntities = (value: string): string =>
  value
    .replace(/&nbsp;/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/&#x([0-9a-f]+);/giu, (_match, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_match, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)));

export const stripTags = (value: string): string => decodeEntities(value.replace(/<[^>]*>/gu, '')).replace(/\s+/gu, ' ').trim();

export const htmlToText = (html: string): string => {
  const withBreaks = html
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(?:p|div|section|article|li|h[1-6]|blockquote)>/giu, '\n')
    .replace(/<(?:p|div|section|article|li|h[1-6]|blockquote)\b[^>]*>/giu, '\n');
  return decodeEntities(withBreaks.replace(/<[^>]*>/gu, ''))
    .split(/\r?\n/u)
    .map((line) => line.replace(/[\t \u00a0\u3000]+/gu, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
};

export type DownloadedChapter = {
  title: string;
  content: string;
  url: string;
};

export const renderRawText = (chapters: DownloadedChapter[]): string =>
  chapters
    .map((chapter) => `${chapter.title.trim()}\n${chapter.content.trim()}\n`)
    .join('\n');

export const sha256Text = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

export const sha256Bytes = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

export type PageFetcher = {
  fetchPage: (url: string) => Promise<string>;
  sleep: (ms: number) => Promise<void>;
};

export const createPacedFetch = (input: {
  fetcher: PageFetcher;
  rateLimitPerMinute: number;
  retry: number;
}): ((url: string) => Promise<string>) => {
  const interval = Math.ceil(60_000 / input.rateLimitPerMinute);
  let requests = 0;
  return async (url: string): Promise<string> => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= input.retry; attempt += 1) {
      if (requests > 0) await input.fetcher.sleep(interval);
      requests += 1;
      try {
        return await input.fetcher.fetchPage(url);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  };
};
