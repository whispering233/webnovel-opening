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

export const QISHUXIA_SEARCH_INTERVAL_MS = DOWNLOAD.qishuxiaSearchIntervalSeconds * 1000;

export type QishuxiaChapterLink = { title: string; url: string };
export type QishuxiaBookMeta = { title: string; chapters: QishuxiaChapterLink[] };
export type QishuxiaDownloadResult = {
  chapters: DownloadedChapter[];
  range: AcquisitionRange;
  rawText: string;
};

export type QishuxiaDownloadProgress = {
  phase: 'catalog' | 'downloading';
  message: string;
  current: number;
  total: number;
};

export const normalizeQishuxiaBookUrl = (input: string): { bookId: string; bookUrl: string } => {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error(`qishuxia 书目地址不合法：${input}`);
  }
  if (!/(^|\.)qishuxia\.com$/iu.test(url.hostname)) throw new Error(`只接受 qishuxia.com 的书籍地址：${input}`);
  const match = /^\/book\/(\d+)\/?$/u.exec(url.pathname);
  if (!match?.[1]) throw new Error(`qishuxia 书籍地址路径不匹配：${input}`);
  const bookId = match[1];
  return { bookId, bookUrl: `https://www.qishuxia.com/book/${bookId}/` };
};

export const decodeQishuxiaBuffer = (buffer: Uint8Array): string =>
  new TextDecoder('gb18030').decode(buffer).replace(/^\uFEFF/u, '');

export const qishuxiaSearchDelay = (lastSearchAtMs: number | null, nowMs: number): number => {
  if (lastSearchAtMs === null) return 0;
  const elapsed = nowMs - lastSearchAtMs;
  return Math.max(0, QISHUXIA_SEARCH_INTERVAL_MS - elapsed);
};

const chapterListSegment = (html: string): string => {
  const sectionList = /<ul\b[^>]*id=["']section-list["'][^>]*>([\s\S]*?)<\/ul>/iu.exec(html);
  if (sectionList?.[1]) return sectionList[1];
  const marker = html.search(/>\s*正文\s*</u);
  return marker >= 0 ? html.slice(marker) : html;
};

export const parseQishuxiaBookPage = (html: string, baseUrl: string): QishuxiaBookMeta => {
  const title =
    stripTags(/<h1\b[^>]*>([\s\S]*?)<\/h1>/iu.exec(html)?.[1] ?? '') ||
    stripTags(/<title\b[^>]*>([\s\S]*?)<\/title>/iu.exec(html)?.[1] ?? '');
  const segment = chapterListSegment(html);
  const seen = new Set<string>();
  const chapters: QishuxiaChapterLink[] = [];
  for (const anchor of segment.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/giu)) {
    const href = /href=["']([^"']+)["']/iu.exec(anchor[1] ?? '')?.[1];
    if (!href) continue;
    let resolved: URL;
    try {
      resolved = new URL(href, baseUrl);
    } catch {
      continue;
    }
    const pathMatch = /^\/book\/(\d+)\/(\d+)\.html$/u.exec(resolved.pathname);
    if (!pathMatch) continue;
    resolved.hash = '';
    resolved.search = '';
    const url = resolved.toString();
    if (seen.has(url)) continue;
    const chapterTitle = stripTags(anchor[2] ?? '');
    if (chapterTitle === '') continue;
    seen.add(url);
    chapters.push({ title: chapterTitle, url });
  }
  if (chapters.length === 0) throw new Error('qishuxia 书籍页没有解析到章节链接');
  return { title, chapters };
};

const QISHUXIA_AD_PATTERN = /(qishuxia|奇书网|一秒记住|请记住本站|手机阅读|无弹窗|笔趣阁|免费阅读|txt下载|全本下载|最新网址)/iu;

export const cleanQishuxiaText = (text: string): string =>
  text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !QISHUXIA_AD_PATTERN.test(line))
    .join('\n');

export const parseQishuxiaChapterPage = (html: string): string => {
  const match = /<div\b[^>]*id=["']content["'][^>]*>([\s\S]*?)<\/div>/iu.exec(html);
  if (!match?.[1]) throw new Error('qishuxia 章节页没有 #content');
  return cleanQishuxiaText(htmlToText(match[1]));
};

export const downloadQishuxia = async (input: {
  sourceUrl: string;
  fetcher: PageFetcher;
  onProgress?: (event: QishuxiaDownloadProgress) => void;
}): Promise<QishuxiaDownloadResult> => {
  const { bookUrl } = normalizeQishuxiaBookUrl(input.sourceUrl);
  const fetchPaced = createPacedFetch({
    fetcher: input.fetcher,
    rateLimitPerMinute: DOWNLOAD.qishuxiaRateLimitPerMinute,
    retry: DOWNLOAD.retry,
  });
  input.onProgress?.({ phase: 'catalog', message: '正在读取奇书网书籍页与目录…', current: 0, total: 0 });
  const bookHtml = await fetchPaced(bookUrl);
  const book = parseQishuxiaBookPage(bookHtml, bookUrl);
  const plannedTotal = Math.min(
    book.chapters.filter((link) => parseChapterNumber(link.title) !== null).length,
    DOWNLOAD.targetChapters,
  );
  const range = emptyRange();
  const chapters: DownloadedChapter[] = [];
  let expected = 1;
  let downloadedChars = 0;
  let stopped = false;

  for (const link of book.chapters) {
    if (isNoticeTitle(link.title)) {
      range.excludedNotices.push(link.title);
      continue;
    }
    const number = parseChapterNumber(link.title);
    if (number === null) {
      range.stoppedAt = `无法识别章号：${link.title}`;
      stopped = true;
      break;
    }
    if (number !== expected) {
      range.stoppedAt = `章号断档：期望第 ${expected} 章，实际「${link.title}」`;
      range.skippedChapters.push(link.title);
      stopped = true;
      break;
    }
    input.onProgress?.({
      phase: 'downloading',
      message: `正在抓取：${link.title}`,
      current: chapters.length,
      total: plannedTotal,
    });
    const chapterHtml = await fetchPaced(link.url);
    const content = parseQishuxiaChapterPage(chapterHtml);
    if (content.trim() === '') throw new Error(`章节正文为空：${link.title}`);
    chapters.push({ title: link.title, content, url: link.url });
    input.onProgress?.({
      phase: 'downloading',
      message: `已抓取 ${chapters.length}/${plannedTotal} 章：${link.title}`,
      current: chapters.length,
      total: plannedTotal,
    });
    if (range.startedAt === null) range.startedAt = link.title;
    downloadedChars += countNonWhitespace(content);
    expected += 1;
    if (chapters.length >= DOWNLOAD.targetChapters) {
      range.stoppedAt = `达到样本章数（${DOWNLOAD.targetChapters} 章）`;
      stopped = true;
      break;
    }
    if (downloadedChars >= DOWNLOAD.targetChars) {
      range.stoppedAt = `达到样本字数（≥${DOWNLOAD.targetChars}）`;
      stopped = true;
      break;
    }
  }
  if (!stopped) range.stoppedAt = '章节列表结束';
  range.downloadedChapters = chapters.length;
  const rawText = renderRawText(chapters);
  range.downloadedCharCount = countNonWhitespace(rawText);
  return { chapters, range, rawText };
};
