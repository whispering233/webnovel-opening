import { DOWNLOAD } from './config.ts';
import {
  DownloadAdapterError,
  type DownloadNetwork,
  type DownloadSourceAdapter,
} from './types.ts';

const SITE_HOST = /^(?:www\.)?nhf2tj\.com$/iu;
const FIRST_CHAPTER_TITLE = /^第\s*0*(?:1|一)\s*章/u;
const CHAPTER_TITLE_SUFFIX = /\s*[（(]\s*1\s*\/\s*1\s*[）)]\s*$/u;
const NETWORK_RATE_LIMIT = /429|too many|rate limit|限流|速率|额度|quota/iu;
const TIMEOUT_PATTERN = /超时|timeout/iu;
const CHAPTER_LIMIT = 30;

export type Nhf2tjBookUrl = { bookId: string; bookUrl: string };

export type Nhf2tjCatalogChapter = {
  title: string;
  chapterUrl: string;
};

export type Nhf2tjChapterContent = {
  title: string;
  body: string;
};

type Sleep = (ms: number) => Promise<void>;

const defaultSleep: Sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const safeCodePoint = (value: number): string => (Number.isInteger(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '');

const decodeHtml = (text: string): string =>
  text
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, "'")
    .replace(/&nbsp;/giu, ' ')
    .replace(/&#x([0-9a-f]+);/giu, (_, hex: string) => safeCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec: string) => safeCodePoint(Number.parseInt(dec, 10)))
    .replace(/&amp;/giu, '&');

const stripComments = (html: string): string => html.replace(/<!--[\s\S]*?-->/gu, '');

const removeNonContent = (html: string): string =>
  stripComments(html).replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/giu, ' ');

const collapseText = (html: string): string =>
  decodeHtml(html.replace(/<[^>]*>/gu, ' '))
    .replace(/\s+/gu, ' ')
    .trim();

const normalizeLines = (text: string): string =>
  text
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v\u00a0]+/gu, ' ').trim())
    .filter((line) => line !== '')
    .join('\n');

const htmlToParagraphText = (html: string): string => {
  const withoutBlocks = removeNonContent(html)
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(?:p|div|section|article|li)\s*>/giu, '\n')
    .replace(/<[^>]*>/gu, '');
  return normalizeLines(decodeHtml(withoutBlocks));
};

const findElementInnerHtml = (html: string, id: string): string | null => {
  const opening = new RegExp(`<([a-zA-Z][a-zA-Z0-9]*)\\b[^>]*\\bid\\s*=\\s*(?:"${id}"|'${id}'|${id}(?=[\\s>]))[^>]*>`, 'iu');
  const match = opening.exec(html);
  if (!match) return null;
  const tagName = match[1]?.toLowerCase() ?? '';
  if (tagName === '') return null;
  const start = match.index + match[0].length;
  const tagPattern = new RegExp(`<(/?)${tagName}\\b[^>]*>`, 'giu');
  tagPattern.lastIndex = start;
  let depth = 1;
  for (let current = tagPattern.exec(html); current !== null; current = tagPattern.exec(html)) {
    const closing = current[1] === '/';
    if (closing) {
      depth -= 1;
      if (depth === 0) return html.slice(start, current.index);
    } else if (!/\/\s*>$/u.test(current[0] ?? '')) {
      depth += 1;
    }
  }
  return null;
};

export const normalizeNhf2tjBookUrl = (input: string): Nhf2tjBookUrl => {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('书籍页地址不合法');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('书籍页地址协议不受支持');
  if (!SITE_HOST.test(url.hostname)) throw new Error('书籍页地址域名不受支持');
  if (url.port !== '') throw new Error('书籍页地址端口不受支持');
  const match = /^\/(\d+)\/?$/u.exec(url.pathname);
  if (!match?.[1]) throw new Error('书籍页地址路径不匹配');
  const bookId = match[1];
  return { bookId, bookUrl: `https://www.nhf2tj.com/${bookId}/` };
};

const extractHref = (attrs: string): string | null => {
  const match = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/iu.exec(attrs);
  const value = match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
  return value === null ? null : decodeHtml(value);
};

const parseAnchors = (html: string): Array<{ href: string; title: string }> => {
  const anchors: Array<{ href: string; title: string }> = [];
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/giu)) {
    const href = extractHref(match[1] ?? '');
    if (href === null) continue;
    anchors.push({ href, title: collapseText(match[2] ?? '') });
  }
  return anchors;
};

const chapterUrlFor = (href: string, book: Nhf2tjBookUrl): string | null => {
  let resolved: URL;
  try {
    resolved = new URL(href, book.bookUrl);
  } catch {
    return null;
  }
  if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
  if (!SITE_HOST.test(resolved.hostname)) return null;
  if (resolved.port !== '') return null;
  const match = new RegExp(`^/${book.bookId}/(\\d+)\\.html$`, 'u').exec(resolved.pathname);
  if (!match?.[1]) return null;
  return `https://www.nhf2tj.com/${book.bookId}/${match[1]}.html`;
};

export const parseNhf2tjCatalogHtml = (html: string, book: Nhf2tjBookUrl): Nhf2tjCatalogChapter[] => {
  const listHtml = findElementInnerHtml(stripComments(html), 'list');
  if (listHtml === null) throw new Error('书籍页缺少目录');
  const anchors = parseAnchors(listHtml);
  const startIndex = anchors.findIndex(
    (anchor) => FIRST_CHAPTER_TITLE.test(anchor.title) && chapterUrlFor(anchor.href, book) !== null,
  );
  if (startIndex < 0) throw new Error('目录中没有找到第 1 章');
  const chapters: Nhf2tjCatalogChapter[] = [];
  const seen = new Set<string>();
  for (let index = startIndex; index < anchors.length && chapters.length < CHAPTER_LIMIT; index += 1) {
    const anchor = anchors[index];
    if (!anchor || anchor.title === '') continue;
    const chapterUrl = chapterUrlFor(anchor.href, book);
    if (chapterUrl === null || seen.has(chapterUrl)) continue;
    seen.add(chapterUrl);
    chapters.push({ title: anchor.title, chapterUrl });
  }
  if (chapters.length === 0) throw new Error('目录中没有可读取的章节');
  return chapters;
};

export const parseNhf2tjChapterHtml = (html: string): Nhf2tjChapterContent => {
  const cleaned = removeNonContent(html);
  const titleMatch =
    /<h1\b[^>]*class\s*=\s*(?:"[^"]*\bbookname\b[^"]*"|'[^']*\bbookname\b[^']*')[^>]*>([\s\S]*?)<\/h1>/iu.exec(cleaned);
  if (!titleMatch) throw new Error('章节页缺少标题');
  const title = collapseText(titleMatch[1] ?? '').replace(CHAPTER_TITLE_SUFFIX, '').trim();
  if (title === '') throw new Error('章节页标题为空');
  const contentInner = findElementInnerHtml(cleaned, 'content') ?? findElementInnerHtml(cleaned, 'booktxt');
  if (contentInner === null) throw new Error('章节页缺少正文');
  const body = htmlToParagraphText(contentInner);
  if (body === '') throw new Error('章节页正文为空');
  return { title, body };
};

const isRateLimitError = (error: unknown): boolean =>
  NETWORK_RATE_LIMIT.test(error instanceof Error ? error.message : String(error));

const rateLimitError = (): DownloadAdapterError =>
  new DownloadAdapterError('rate-limit', '请求触发限流，请稍后重试', { retryAfterSeconds: 60 });

const bookPageError = (error: unknown): DownloadAdapterError => {
  if (error instanceof DownloadAdapterError) return error;
  if (isRateLimitError(error)) return rateLimitError();
  const message = error instanceof Error ? error.message : String(error);
  if (TIMEOUT_PATTERN.test(message)) return new DownloadAdapterError('unavailable', '打开书籍页超时，请稍后重试');
  return new DownloadAdapterError('unavailable', '打开书籍页失败');
};

const fetchBookPage = async (input: {
  network: DownloadNetwork;
  bookUrl: string;
  sleep: Sleep;
  intervalMs: number;
}): Promise<string> => {
  try {
    return await input.network.fetchPage(input.bookUrl);
  } catch (firstError) {
    if (isRateLimitError(firstError)) throw rateLimitError();
    await input.sleep(input.intervalMs);
    try {
      return await input.network.fetchPage(input.bookUrl);
    } catch (secondError) {
      throw bookPageError(secondError);
    }
  }
};

const fetchChapterWithRetry = async (input: {
  network: DownloadNetwork;
  chapterUrl: string;
  sleep: Sleep;
  intervalMs: number;
  chapterNumber: number;
}): Promise<Nhf2tjChapterContent> => {
  const attempt = async (): Promise<Nhf2tjChapterContent> => {
    await input.sleep(input.intervalMs);
    const html = await input.network.fetchPage(input.chapterUrl);
    return parseNhf2tjChapterHtml(html);
  };
  try {
    return await attempt();
  } catch (firstError) {
    if (firstError instanceof DownloadAdapterError) throw firstError;
    if (isRateLimitError(firstError)) throw rateLimitError();
    try {
      return await attempt();
    } catch (secondError) {
      if (secondError instanceof DownloadAdapterError) throw secondError;
      if (isRateLimitError(secondError)) throw rateLimitError();
      throw new DownloadAdapterError('unavailable', `获取开头第 ${input.chapterNumber} 章失败`);
    }
  }
};

const catalogError = (error: unknown): DownloadAdapterError => {
  const message = error instanceof Error ? error.message : '';
  if (message === '目录中没有找到第 1 章') return new DownloadAdapterError('unavailable', '书籍页没有找到第 1 章');
  return new DownloadAdapterError('unavailable', '书籍页目录解析失败');
};

export const nhf2tjAdapter: DownloadSourceAdapter = {
  id: 'nhf2tj',
  label: '年后小说网',
  cleanProfileId: 'generic',
  matchUrl: (input) => {
    try {
      normalizeNhf2tjBookUrl(input);
      return true;
    } catch {
      return false;
    }
  },
  fetchDocument: async ({ sourceUrl, network, onProgress }) => {
    let book: Nhf2tjBookUrl;
    try {
      book = normalizeNhf2tjBookUrl(sourceUrl);
    } catch (error) {
      throw new DownloadAdapterError('unavailable', error instanceof Error ? error.message : '书籍页地址不合法');
    }
    const sleep = network.sleep ?? defaultSleep;
    const intervalMs = Math.ceil(60_000 / DOWNLOAD.rateLimitPerMinute);
    onProgress?.({ phase: 'book-page', message: '正在打开书籍页…' });
    const bookHtml = await fetchBookPage({ network, bookUrl: book.bookUrl, sleep, intervalMs });
    let chapters: Nhf2tjCatalogChapter[];
    try {
      chapters = parseNhf2tjCatalogHtml(bookHtml, book);
    } catch (error) {
      throw catalogError(error);
    }
    onProgress?.({ phase: 'downloading', message: '正在获取正文…' });
    const contents: Nhf2tjChapterContent[] = [];
    for (const [index, chapter] of chapters.entries()) {
      const content = await fetchChapterWithRetry({
        network,
        chapterUrl: chapter.chapterUrl,
        sleep,
        intervalMs,
        chapterNumber: index + 1,
      });
      contents.push(content);
    }
    const text = `${contents.map((entry) => `${entry.title}\n${entry.body}`).join('\n\n')}\n`;
    return { bytes: new TextEncoder().encode(text), fileName: null, sourceUrl: book.bookUrl };
  },
};
