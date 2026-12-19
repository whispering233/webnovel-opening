import { DownloadAdapterError, type DownloadSearchCandidate, type DownloadSourceAdapter } from './types.ts';

const QISHUXIA_HOME_URL = 'https://www.qishuxia.com/';
const QISHUXIA_SEARCH_FIELD = 'searchkey';
const QISHUXIA_SEARCH_COOLDOWN_MS = 30_000;
const QISHUXIA_RATE_LIMIT = /两次搜索的间隔时间不得少于\s*30\s*秒|间隔时间不得少于\s*30\s*秒/u;
const NETWORK_RATE_LIMIT = /429|too many|rate limit|限流|速率|额度|quota/iu;
const TIMEOUT_PATTERN = /超时|timeout/iu;

const decodeHtml = (text: string): string =>
  text
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, "'")
    .replace(/&nbsp;/giu, ' ')
    .replace(/&#x([0-9a-f]+);/giu, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&amp;/giu, '&');

const plainText = (html: string): string =>
  decodeHtml(html.replace(/<[^>]*>/gu, ' '))
    .replace(/\s+/gu, ' ')
    .trim();

const extractSpan = (rowHtml: string, className: string): string => {
  const pattern = new RegExp(`<span\\b[^>]*class=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>([\\s\\S]*?)<\\/span>`, 'iu');
  return pattern.exec(rowHtml)?.[1] ?? '';
};

const extractHref = (html: string): { href: string; text: string } | null => {
  const anchor = /<a\b([^>]*)>([\s\S]*?)<\/a>/iu.exec(html);
  if (!anchor) return null;
  const href = /href\s*=\s*(["'])(.*?)\1/iu.exec(anchor[1] ?? '')?.[2];
  if (!href) return null;
  return { href, text: plainText(anchor[2] ?? '') };
};

const resultListHtml = (html: string): string | null => {
  for (const match of html.matchAll(/<ul\b([^>]*)>([\s\S]*?)<\/ul>/giu)) {
    const classMatch = /\bclass\s*=\s*(["'])(.*?)\1/iu.exec(match[1] ?? '');
    const classes = (classMatch?.[2] ?? '').split(/\s+/u).filter((value) => value !== '');
    if (classes.includes('txt-list') && classes.includes('txt-list-row5')) return match[2] ?? '';
  }
  return null;
};

const normalizeCategory = (value: string): string => value.replace(/^[\[【]\s*/u, '').replace(/\s*[\]】]$/u, '');

export const parseQishuxiaSearchHtml = (html: string): DownloadSearchCandidate[] => {
  const listHtml = resultListHtml(html);
  if (listHtml === null) throw new Error('搜索结果页缺少结果列表');
  const candidates: DownloadSearchCandidate[] = [];
  const seen = new Set<string>();
  for (const row of listHtml.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/giu)) {
    const rowHtml = row[1] ?? '';
    const titleLink = extractHref(extractSpan(rowHtml, 's2'));
    if (!titleLink) continue;
    let normalized: { bookId: string; bookUrl: string };
    try {
      normalized = normalizeQishuxiaBookUrl(new URL(titleLink.href, QISHUXIA_HOME_URL).toString());
    } catch {
      throw new Error('搜索结果书页地址不合法');
    }
    if (seen.has(normalized.bookId)) continue;
    seen.add(normalized.bookId);
    candidates.push({
      bookId: normalized.bookId,
      bookUrl: normalized.bookUrl,
      title: titleLink.text,
      author: plainText(extractSpan(rowHtml, 's4')),
      category: normalizeCategory(plainText(extractSpan(rowHtml, 's1'))),
      latestChapter: plainText(extractSpan(rowHtml, 's3')),
      updatedAt: plainText(extractSpan(rowHtml, 's5')),
    });
  }
  return candidates;
};

export const normalizeQishuxiaBookUrl = (input: string): { bookId: string; bookUrl: string } => {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('书籍页地址不合法');
  }
  if (!/(^|\.)qishuxia\.com$/iu.test(url.hostname)) {
    throw new Error('书籍页地址域名不受支持');
  }
  const match = /^\/book\/(\d+)\/?$/u.exec(url.pathname);
  if (!match?.[1]) throw new Error('书籍页地址路径不匹配');
  const bookId = match[1];
  return { bookId, bookUrl: `https://www.qishuxia.com/book/${bookId}/` };
};

export const extractQishuxiaTxtUrl = (html: string, baseUrl: string): string => {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new Error('书籍页地址不合法');
  }
  for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/giu)) {
    const attrs = anchor[1] ?? '';
    const href = /href=["']([^"']+)["']/iu.exec(attrs)?.[1];
    if (!href || !/txtarticle\.php/iu.test(href)) continue;
    let resolved: URL;
    try {
      resolved = new URL(href, base);
    } catch {
      continue;
    }
    if (!/(^|\.)qishuxia\.com$/iu.test(resolved.hostname)) continue;
    return resolved.toString();
  }
  throw new Error('书籍页没有找到 TXT 下载链接');
};

const unavailableError = (error: unknown, fallback: string): DownloadAdapterError => {
  if (error instanceof DownloadAdapterError) return error;
  const message = error instanceof Error && error.message.trim() !== '' ? error.message : fallback;
  return new DownloadAdapterError('unavailable', message);
};

const networkError = (error: unknown, fallback: string): DownloadAdapterError => {
  const message = error instanceof Error ? error.message : String(error);
  if (NETWORK_RATE_LIMIT.test(message)) {
    return new DownloadAdapterError('rate-limit', '请求触发限流，请稍后重试', { retryAfterSeconds: 60 });
  }
  return new DownloadAdapterError('unavailable', fallback);
};

const pageOpenError = (error: unknown): DownloadAdapterError => {
  const message = error instanceof Error ? error.message : String(error);
  if (NETWORK_RATE_LIMIT.test(message)) {
    return new DownloadAdapterError('rate-limit', '请求触发限流，请稍后重试', { retryAfterSeconds: 60 });
  }
  if (TIMEOUT_PATTERN.test(message)) {
    return new DownloadAdapterError('unavailable', '打开书籍页超时，请稍后重试');
  }
  return new DownloadAdapterError('unavailable', '打开书籍页失败');
};

export const qishuxiaAdapter: DownloadSourceAdapter = {
  id: 'qishuxia',
  label: '奇书网',
  cleanProfileId: 'qishuxia',
  searchCooldownMs: QISHUXIA_SEARCH_COOLDOWN_MS,
  matchUrl: (input) => {
    try {
      normalizeQishuxiaBookUrl(input);
      return true;
    } catch {
      return false;
    }
  },
  search: async ({ query, network }) => {
    const trimmed = query.trim();
    if (trimmed === '') throw new DownloadAdapterError('unavailable', '搜索词不能为空');
    if (network.searchForm === undefined) throw new DownloadAdapterError('unavailable', '搜索需要浏览器表单搜索能力');
    let html: string;
    try {
      html = await network.searchForm({ pageUrl: QISHUXIA_HOME_URL, fieldName: QISHUXIA_SEARCH_FIELD, query: trimmed });
    } catch (error) {
      throw networkError(error, '搜索页加载失败');
    }
    if (QISHUXIA_RATE_LIMIT.test(html)) {
      throw new DownloadAdapterError('rate-limit', '搜索触发限流，请稍后重试', { retryAfterSeconds: 30 });
    }
    try {
      return parseQishuxiaSearchHtml(html);
    } catch (error) {
      throw unavailableError(error, '搜索结果解析失败');
    }
  },
  fetchDocument: async ({ sourceUrl, network, onProgress }) => {
    let bookUrl: string;
    try {
      bookUrl = normalizeQishuxiaBookUrl(sourceUrl).bookUrl;
    } catch (error) {
      throw unavailableError(error, '书籍页地址不合法');
    }
    onProgress?.({ phase: 'book-page', message: '正在打开书籍页…' });
    let html: string;
    try {
      html = await network.fetchPage(bookUrl);
    } catch (firstError) {
      const firstMessage = firstError instanceof Error ? firstError.message : String(firstError);
      if (NETWORK_RATE_LIMIT.test(firstMessage)) throw pageOpenError(firstError);
      try {
        html = await network.fetchPage(bookUrl);
      } catch (secondError) {
        throw pageOpenError(secondError);
      }
    }
    let txtUrl: string;
    try {
      txtUrl = extractQishuxiaTxtUrl(html, bookUrl);
    } catch (error) {
      throw unavailableError(error, '书籍页解析失败');
    }
    onProgress?.({ phase: 'downloading', message: '正在下载整本 TXT…' });
    let downloaded: { bytes: Uint8Array; fileName: string | null };
    try {
      downloaded = await network.fetchBytes({ url: txtUrl, pageUrl: bookUrl });
    } catch (error) {
      throw networkError(error, '下载整本 TXT 失败');
    }
    if (downloaded.bytes.length === 0) throw new DownloadAdapterError('unavailable', '整本 TXT 下载结果为空');
    return { bytes: downloaded.bytes, fileName: downloaded.fileName, sourceUrl: bookUrl };
  },
};
