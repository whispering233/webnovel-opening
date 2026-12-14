import { mapDaoSearchStatus, type BookStatus } from './daosearch.ts';

export type OfficialBookMeta = {
  title: string | null;
  authorName: string | null;
  authorPlatformId: string | null;
  status: BookStatus | null;
  category: string[];
  wordCount: number | null;
  publishStartYear: number | null;
  synopsis: string | null;
  sourceUrl: string | null;
};

const EMPTY_META: OfficialBookMeta = {
  title: null,
  authorName: null,
  authorPlatformId: null,
  status: null,
  category: [],
  wordCount: null,
  publishStartYear: null,
  synopsis: null,
  sourceUrl: null,
};

const decodeEntities = (value: string): string =>
  value
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/&nbsp;/gu, ' ');

const stripTags = (value: string): string => decodeEntities(value.replace(/<[^>]*>/gu, '')).replace(/\s+/gu, ' ').trim();

const metaContent = (html: string, key: string): string | null => {
  for (const tag of html.match(/<meta\b[^>]*>/giu) ?? []) {
    const attrs = new Map<string, string>();
    for (const match of tag.matchAll(/([A-Za-z0-9:_-]+)\s*=\s*("([^"]*)"|'([^']*)')/gu)) {
      attrs.set(match[1]?.toLowerCase() ?? '', decodeEntities(match[3] ?? match[4] ?? ''));
    }
    if (attrs.get('property') === key || attrs.get('name') === key) {
      const content = attrs.get('content')?.trim();
      if (content) return content;
    }
  }
  return null;
};

const firstMatch = (html: string, patterns: RegExp[]): string | null => {
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    const value = match?.[1] ? stripTags(match[1]) : '';
    if (value !== '') return value;
  }
  return null;
};

const parseCount = (value: string | null): number | null => {
  if (!value) return null;
  const match = /(\d+(?:\.\d+)?)\s*(万)?/u.exec(value);
  if (!match) return null;
  const number = Number(match[1]);
  if (!Number.isFinite(number)) return null;
  return Math.round(number * (match[2] === '万' ? 10000 : 1));
};

const parseYear = (value: string | null): number | null => {
  if (!value) return null;
  const match = /\b(19\d{2}|20\d{2}|2100)\b/u.exec(value);
  return match ? Number(match[1]) : null;
};

const parseAuthorId = (value: string | null): string | null => {
  if (!value) return null;
  const match = /author\/(\d+)/u.exec(value);
  return match ? (match[1] ?? null) : null;
};

const parseQidianMeta = (html: string): OfficialBookMeta => {
  const title =
    metaContent(html, 'og:novel:book_name') ??
    firstMatch(html, [/<h1[^>]*id=["']bookName["'][^>]*>([\s\S]*?)<\/h1>/iu, /<title[^>]*>([\s\S]*?)<\/title>/iu]);
  const authorName =
    metaContent(html, 'og:novel:author') ??
    firstMatch(html, [/<span[^>]*class=["'][^"']*author[^"']*["'][^>]*>([\s\S]*?)<\/span>/iu])?.replace(/^作者[:：]\s*/u, '') ??
    null;
  const authorLink = metaContent(html, 'og:novel:author_link') ?? firstMatch(html, [/href=["']([^"']*author\/\d+\/?[^"']*)["']/iu]);
  const authorPlatformId = parseAuthorId(authorLink);
  const statusText = metaContent(html, 'og:novel:status');
  const status = statusText === null ? null : mapDaoSearchStatus(statusText === '连载' ? 'ongoing' : statusText === '完本' ? 'completed' : statusText);
  const categoryText = metaContent(html, 'og:novel:category');
  const wordCount = parseCount(firstMatch(html, [/<p[^>]*class=["'][^"']*count[^"']*["'][^>]*>[\s\S]*?<em[^>]*>([\s\S]*?)<\/em>/iu]));
  const datePublished = firstMatch(html, [/"datePublished"\s*:\s*"([^"]+)"/u]);
  const synopsis = metaContent(html, 'og:description') ?? metaContent(html, 'description');
  const sourceUrl = metaContent(html, 'og:url') ?? metaContent(html, 'og:novel:read_url');
  return {
    ...EMPTY_META,
    title,
    authorName,
    authorPlatformId,
    status,
    category: categoryText ? [categoryText] : [],
    wordCount,
    publishStartYear: parseYear(datePublished),
    synopsis,
    sourceUrl,
  };
};

const extractBalancedObject = (html: string, marker: string): unknown | null => {
  const start = html.indexOf(marker);
  if (start < 0) return null;
  const braceStart = html.indexOf('{', start + marker.length);
  if (braceStart < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = braceStart; i < html.length; i += 1) {
    const char = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(braceStart, i + 1)) as unknown;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
};

const parseFanqieMeta = (html: string): OfficialBookMeta => {
  const state = extractBalancedObject(html, 'window.__INITIAL_STATE__');
  const page = state !== null && typeof state === 'object' && 'page' in state ? (state as { page?: unknown }).page : null;
  if (page !== null && typeof page === 'object') {
    const record = page as Record<string, unknown>;
    const authorId = typeof record.authorId === 'string' ? record.authorId : null;
    const author = typeof record.author === 'string' ? record.author : null;
    const bookName = typeof record.bookName === 'string' ? record.bookName : null;
    return { ...EMPTY_META, title: bookName, authorName: author, authorPlatformId: authorId };
  }
  const authorId = firstMatch(html, [/"page"\s*:\s*\{[^}]*"authorId"\s*:\s*"(\d+)"/u]);
  const authorName = firstMatch(html, [/"page"\s*:\s*\{[^}]*"author"\s*:\s*"([^"]+)"/u]);
  const title = firstMatch(html, [/"page"\s*:\s*\{[^}]*"bookName"\s*:\s*"([^"]+)"/u]);
  return { ...EMPTY_META, title, authorName, authorPlatformId: authorId };
};

export const officialBookUrl = (platformId: string, platformBookId: string): string | null => {
  if (platformBookId === '') return null;
  if (platformId === 'qidian') return `https://www.qidian.com/book/${platformBookId}/`;
  if (platformId === 'fanqie') return `https://fanqienovel.com/page/${platformBookId}`;
  return null;
};

export const parseOfficialBookMeta = (platformId: string, html: string): OfficialBookMeta => {
  if (platformId === 'qidian') return parseQidianMeta(html);
  if (platformId === 'fanqie') return parseFanqieMeta(html);
  return EMPTY_META;
};
