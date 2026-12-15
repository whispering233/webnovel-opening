import { countNonWhitespace } from '../split/text.ts';
import { emptyRange, type AcquisitionRange } from '../acquisition-meta.ts';
import {
  createPacedFetch,
  htmlToText,
  isNoticeTitle,
  parseChapterNumber,
  renderRawText,
  stripTags,
  type DownloadedChapter,
  type PageFetcher,
} from './common.ts';
import { DOWNLOAD } from './config.ts';

export type QidianCatalogChapter = {
  rid: number;
  title: string;
  url: string;
  locked: boolean;
};

export type QidianVolume = {
  title: string;
  free: boolean;
  chapters: QidianCatalogChapter[];
};

export type QidianDownloadResult = {
  chapters: DownloadedChapter[];
  range: AcquisitionRange;
  rawText: string;
};

export type QidianDownloadProgress = {
  phase: 'catalog' | 'downloading';
  message: string;
  current: number;
  total: number;
};

export const normalizeQidianBookUrl = (input: string): { bookId: string; bookUrl: string; catalogUrl: string } => {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error(`起点书目地址不合法：${input}`);
  }
  if (!/(^|\.)qidian\.com$/iu.test(url.hostname)) throw new Error(`只接受 qidian.com 的书籍地址：${input}`);
  const match = /^\/book\/(\d+)(?:\/catalog)?\/?$/u.exec(url.pathname);
  if (!match?.[1]) throw new Error(`起点书籍地址路径不匹配：${input}`);
  const bookId = match[1];
  return {
    bookId,
    bookUrl: `https://www.qidian.com/book/${bookId}/`,
    catalogUrl: `https://www.qidian.com/book/${bookId}/catalog/`,
  };
};

const volumeStarts = (html: string): number[] => {
  const starts: number[] = [];
  for (const match of html.matchAll(/<div\b[^>]*>/giu)) {
    const tag = match[0];
    const classMatch = /class=["']([^"']*)["']/iu.exec(tag);
    if (!classMatch?.[1]) continue;
    if (classMatch[1].split(/\s+/u).includes('volume')) {
      starts.push(match.index ?? 0);
    }
  }
  return starts;
};

const normalizeChapterHref = (href: string): string => {
  if (href.startsWith('//')) return `https:${href}`;
  if (href.startsWith('/')) return `https://www.qidian.com${href}`;
  return new URL(href, 'https://www.qidian.com/').toString();
};

const parseVolume = (segment: string): QidianVolume => {
  const headerMatch = /<h3[^>]*>([\s\S]*?)<\/h3>/iu.exec(segment);
  const headerHtml = headerMatch?.[1] ?? '';
  const headerText = stripTags(headerHtml);
  const title = headerText
    .replace(/\s*·?\s*共\s*\d+\s*章.*$/u, '')
    .replace(/\s*(免费|VIP)\s*$/u, '')
    .trim() || '未命名卷';
  const hasFree = /<span\b[^>]*class=["'][^"']*\bfree\b[^"']*["'][^>]*>/iu.test(headerHtml);
  const hasVip = /<span\b[^>]*class=["'][^"']*\bvip\b[^"']*["'][^>]*>/iu.test(headerHtml);
  const chapters: QidianCatalogChapter[] = [];
  for (const liMatch of segment.matchAll(/<li\b[^>]*data-rid=["']?(\d+)["']?[^>]*>([\s\S]*?)<\/li>/giu)) {
    const rid = Number(liMatch[1]);
    const li = liMatch[2] ?? '';
    let href: string | null = null;
    let titleText = '';
    for (const anchor of li.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/giu)) {
      const attrs = anchor[1] ?? '';
      const hrefMatch = /href=["']([^"']+)["']/iu.exec(attrs);
      if (!hrefMatch?.[1] || !hrefMatch[1].includes('/chapter/')) continue;
      href = hrefMatch[1];
      titleText = stripTags(anchor[2] ?? '');
      break;
    }
    if (href === null || titleText === '') throw new Error(`起点目录条目缺少章节链接或标题（data-rid=${rid}）`);
    const locked = /<em\b[^>]*class=["'][^"']*\biconfont\b[^"']*["']/iu.test(li);
    chapters.push({ rid, title: titleText, url: normalizeChapterHref(href), locked });
  }
  return { title, free: hasFree && !hasVip, chapters };
};

export const parseQidianCatalog = (html: string): QidianVolume[] => {
  const starts = volumeStarts(html);
  if (starts.length === 0) throw new Error('起点目录页没有找到卷容器');
  return starts.map((start, index) => {
    const end = starts[index + 1] ?? html.length;
    return parseVolume(html.slice(start, end));
  });
};

const findChapterInfo = (value: unknown, depth = 0): Record<string, unknown> | null => {
  if (depth > 10 || typeof value !== 'object' || value === null) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findChapterInfo(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const record = value as Record<string, unknown>;
  const info = record.chapterInfo;
  if (typeof info === 'object' && info !== null && !Array.isArray(info)) {
    return info as Record<string, unknown>;
  }
  for (const child of Object.values(record)) {
    const found = findChapterInfo(child, depth + 1);
    if (found) return found;
  }
  return null;
};

export type QidianChapterPage = {
  title: string;
  content: string;
  locked: boolean;
};

export const parseQidianChapterHtml = (html: string): QidianChapterPage => {
  const script = /<script\b[^>]*id=["']vite-plugin-ssr_pageContext["'][^>]*>([\s\S]*?)<\/script>/iu.exec(html);
  if (!script?.[1]) throw new Error('起点章节页缺少页面状态 JSON');
  let parsed: unknown;
  try {
    parsed = JSON.parse(script[1]);
  } catch (error) {
    throw new Error(`起点章节页状态 JSON 解析失败：${(error as Error).message}`);
  }
  const info = findChapterInfo(parsed);
  if (!info) throw new Error('起点章节页没有 chapterInfo');
  if (typeof info.isBuy !== 'number') throw new Error('起点章节页 chapterInfo 缺少 isBuy');
  const title = typeof info.chapterName === 'string' ? info.chapterName.trim() : '';
  const vipStatus = typeof info.vipStatus === 'number' ? info.vipStatus : 0;
  const locked = info.isBuy !== 0 || vipStatus !== 0;
  if (locked) return { title, content: '', locked: true };
  if (typeof info.content !== 'string') throw new Error('起点章节页缺少正文 content');
  const content = htmlToText(info.content);
  return { title, content, locked: false };
};

export const downloadQidian = async (input: {
  sourceUrl: string;
  fetcher: PageFetcher;
  onProgress?: (event: QidianDownloadProgress) => void;
}): Promise<QidianDownloadResult> => {
  const { catalogUrl } = normalizeQidianBookUrl(input.sourceUrl);
  const fetchPaced = createPacedFetch({
    fetcher: input.fetcher,
    rateLimitPerMinute: DOWNLOAD.rateLimitPerMinute,
    retry: DOWNLOAD.retry,
  });
  input.onProgress?.({ phase: 'catalog', message: '正在读取起点目录…', current: 0, total: 0 });
  const catalogHtml = await fetchPaced(catalogUrl);
  const volumes = parseQidianCatalog(catalogHtml);
  const first = volumes[0];
  if (!first) throw new Error('起点目录页没有卷');
  const range = emptyRange();
  range.freeVolume = first.title;

  if (!first.free) {
    range.stoppedAt = '首卷不是免费卷';
    return { chapters: [], range, rawText: '' };
  }

  const planned: QidianCatalogChapter[] = [];
  let expected = 1;
  let stopped = false;
  for (const chapter of first.chapters) {
    if (chapter.locked) {
      range.stoppedAt = `付费/锁定章节：${chapter.title}`;
      range.skippedChapters.push(chapter.title);
      stopped = true;
      break;
    }
    if (isNoticeTitle(chapter.title)) {
      range.excludedNotices.push(chapter.title);
      continue;
    }
    const number = parseChapterNumber(chapter.title);
    if (number === null) {
      range.stoppedAt = `无法识别章号：${chapter.title}`;
      stopped = true;
      break;
    }
    if (number !== expected) {
      range.stoppedAt = `章号断档：期望第 ${expected} 章，实际「${chapter.title}」`;
      range.skippedChapters.push(chapter.title);
      stopped = true;
      break;
    }
    planned.push(chapter);
    expected += 1;
  }
  if (!stopped) {
    const next = volumes[1];
    range.stoppedAt = next && !next.free ? '免费卷结束（下一卷为付费/订阅卷）' : '免费卷结束';
  }

  const downloaded: DownloadedChapter[] = [];
  for (const chapter of planned) {
    input.onProgress?.({
      phase: 'downloading',
      message: `正在抓取：${chapter.title}`,
      current: downloaded.length,
      total: planned.length,
    });
    const chapterHtml = await fetchPaced(chapter.url);
    const parsed = parseQidianChapterHtml(chapterHtml);
    if (parsed.locked) {
      range.stoppedAt = `章节页标记为付费/锁定：${chapter.title}`;
      range.skippedChapters.push(chapter.title);
      break;
    }
    if (parsed.content.trim() === '') throw new Error(`章节正文为空：${chapter.title}`);
    downloaded.push({ title: chapter.title, content: parsed.content, url: chapter.url });
    input.onProgress?.({
      phase: 'downloading',
      message: `已抓取 ${downloaded.length}/${planned.length} 章：${chapter.title}`,
      current: downloaded.length,
      total: planned.length,
    });
    if (range.startedAt === null) range.startedAt = chapter.title;
  }

  range.downloadedChapters = downloaded.length;
  const rawText = renderRawText(downloaded);
  range.downloadedCharCount = countNonWhitespace(rawText);
  return { chapters: downloaded, range, rawText };
};
