import { join } from 'node:path';
import type { RankRecord } from '../../packages/schema/src/index.ts';
import {
  DaoSearchError,
  mapDaoSearchStatus,
  textZh,
  type DaoSearchRankingResponse,
  type DaoSearchText,
} from './daosearch.ts';

export const FANQIE_RANK_BOARDS = {
  'fanqie-reading': { apiBoard: 'reading', name: '阅读榜' },
  'fanqie-new-book': { apiBoard: 'newbook', name: '新书榜' },
  'fanqie-following': { apiBoard: 'following', name: '追更榜' },
  'fanqie-completed': { apiBoard: 'completed', name: '完本榜' },
} as const;

export type FanqieRankBoardId = keyof typeof FANQIE_RANK_BOARDS;

export const isFanqieRankBoardId = (id: string): id is FanqieRankBoardId => id in FANQIE_RANK_BOARDS;

const FANQIE_CHANNEL = '0';
const FANQIE_CACHE_TTL_MS = 30 * 60 * 1000;
const FANQIE_MAX_PAGES = 10;

export type FanqieRankingPageFetcher = (input: {
  apiBoard: string;
  channel: string;
  nextUrl?: string;
  ifNoneMatch?: string;
}) => Promise<DaoSearchRankingResponse>;

export type FanqieRankCollectInput = {
  boardId: FanqieRankBoardId;
  top: number;
  capturedAt: string;
  nowIso: string;
  cacheDir: string;
  fetchPage: FanqieRankingPageFetcher;
  readFile: (path: string) => string | null;
  writeFile: (path: string, content: string) => void;
};

export type FanqieRankCollectResult = {
  records: RankRecord[];
  fromCache: boolean;
  refreshedAt: string | null;
};

type FanqieRankingCache = {
  version: 1;
  apiBoard: string;
  channel: string;
  fetchedAt: string;
  refreshedAt: string | null;
  etag: string | null;
  entries: unknown[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const cachePathFor = (input: { cacheDir: string; apiBoard: string; channel: string }): string =>
  join(input.cacheDir, `fanqie-rankings-${input.apiBoard}-${input.channel}.json`);

const readCache = (path: string, readFile: (path: string) => string | null, apiBoard: string, channel: string): FanqieRankingCache | null => {
  const raw = readFile(path);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return null;
    if (parsed.version !== 1 || parsed.apiBoard !== apiBoard || parsed.channel !== channel) return null;
    if (typeof parsed.fetchedAt !== 'string' || !Array.isArray(parsed.entries)) return null;
    return {
      version: 1,
      apiBoard,
      channel,
      fetchedAt: parsed.fetchedAt,
      refreshedAt: typeof parsed.refreshedAt === 'string' ? parsed.refreshedAt : null,
      etag: typeof parsed.etag === 'string' ? parsed.etag : null,
      entries: parsed.entries,
    };
  } catch {
    return null;
  }
};

const isCacheFresh = (cache: FanqieRankingCache, nowIso: string): boolean => {
  const fetchedMs = Date.parse(cache.fetchedAt);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(fetchedMs) || !Number.isFinite(nowMs)) return false;
  if (nowMs < fetchedMs) return false;
  return nowMs - fetchedMs < FANQIE_CACHE_TTL_MS;
};

const withRetry = async (
  fetchPage: FanqieRankingPageFetcher,
  input: { apiBoard: string; channel: string; nextUrl?: string; ifNoneMatch?: string },
): Promise<DaoSearchRankingResponse> => {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetchPage(input);
    } catch (error) {
      lastError = error;
      const retryable = error instanceof DaoSearchError && (error.status === 0 || error.status >= 500);
      if (!retryable || attempt === 1) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
};

const requiredTitle = (value: DaoSearchText | null | undefined, index: number): string => {
  const text = textZh(value);
  if (text === null) throw new DaoSearchError(`番茄榜单第 ${index + 1} 条缺少书名`, 0);
  if (text.length > 120) throw new DaoSearchError(`番茄榜单第 ${index + 1} 条书名超过 120 字`, 0);
  return text;
};

const buildRecords = (entries: unknown[], input: FanqieRankCollectInput): RankRecord[] => {
  const seenPositions = new Set<number>();
  const seenBookIds = new Set<string>();
  const records: RankRecord[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!isRecord(entry)) throw new DaoSearchError(`番茄榜单第 ${index + 1} 条不是对象`, 0);
    const position = entry.position;
    if (typeof position !== 'number' || !Number.isInteger(position) || position <= 0) {
      throw new DaoSearchError(`番茄榜单第 ${index + 1} 条名次必须是正整数`, 0);
    }
    if (seenPositions.has(position)) throw new DaoSearchError(`番茄榜单名次重复：${position}`, 0);
    seenPositions.add(position);
    const book = entry.book;
    if (!isRecord(book)) throw new DaoSearchError(`番茄榜单第 ${index + 1} 条缺少书籍信息`, 0);
    const rawBookId = book.source_book_id;
    if (typeof rawBookId !== 'string' || !/^\d{1,40}$/u.test(rawBookId.trim())) {
      throw new DaoSearchError(`番茄榜单第 ${index + 1} 条缺少合法平台书籍 ID`, 0);
    }
    const platformBookId = rawBookId.trim();
    if (seenBookIds.has(platformBookId)) throw new DaoSearchError(`番茄榜单平台书籍 ID 重复：${platformBookId}`, 0);
    seenBookIds.add(platformBookId);
    const title = requiredTitle(book.title as DaoSearchText | null | undefined, index);
    const author = textZh(book.author as DaoSearchText | null | undefined);
    if (author !== null && author.length > 60) throw new DaoSearchError(`番茄榜单第 ${index + 1} 条作者名超过 60 字`, 0);
    const genre = textZh(book.genre as DaoSearchText | null | undefined);
    if (genre !== null && genre.length > 40) throw new DaoSearchError(`番茄榜单第 ${index + 1} 条分类超过 40 字`, 0);
    const rawUrl = typeof book.url === 'string' ? book.url.trim() : '';
    if (rawUrl.length > 300) throw new DaoSearchError(`番茄榜单第 ${index + 1} 条来源链接超过 300 字`, 0);
    const status = mapDaoSearchStatus(typeof book.status === 'string' ? book.status : null) ?? 'unknown';
    records.push({
      boardId: input.boardId,
      platformBookId,
      bookId: null,
      platformTitle: title,
      platformAuthorId: null,
      platformAuthorName: author,
      platformCategory: genre === null ? [] : [genre],
      platformStatus: status,
      periodType: 'unknown',
      periodKey: null,
      rank: position,
      rankBucket: null,
      metricKey: null,
      metricValue: null,
      capturedAt: input.capturedAt,
      sourceKind: 'api',
      sourceUrl: rawUrl === '' ? null : rawUrl,
    });
  }
  return records;
};

export const collectFanqieRankRecords = async (input: FanqieRankCollectInput): Promise<FanqieRankCollectResult> => {
  if (!Number.isInteger(input.top) || input.top <= 0) throw new Error(`番茄榜单 top 必须是正整数：${input.top}`);
  const mapping = FANQIE_RANK_BOARDS[input.boardId];
  const cachePath = cachePathFor({ cacheDir: input.cacheDir, apiBoard: mapping.apiBoard, channel: FANQIE_CHANNEL });
  const cached = readCache(cachePath, input.readFile, mapping.apiBoard, FANQIE_CHANNEL);
  if (cached !== null && isCacheFresh(cached, input.nowIso)) {
    try {
      return {
        records: buildRecords(cached.entries, input).slice(0, input.top),
        fromCache: true,
        refreshedAt: cached.refreshedAt,
      };
    } catch {
      // 缓存内容异常时丢弃缓存，按本地无缓存重新抓取
    }
  }
  const first = await withRetry(input.fetchPage, {
    apiBoard: mapping.apiBoard,
    channel: FANQIE_CHANNEL,
    ...(cached?.etag ? { ifNoneMatch: cached.etag } : {}),
  });
  let entries: unknown[];
  let refreshedAt: string | null;
  let etag: string | null;
  if (first.status === 304) {
    if (cached === null) throw new DaoSearchError('DaoSearch 榜单返回 304 但本机没有可用缓存', 304);
    entries = cached.entries;
    refreshedAt = cached.refreshedAt;
    etag = first.etag ?? cached.etag;
  } else {
    if (first.data === null) throw new DaoSearchError('DaoSearch 榜单响应为空', first.status);
    const firstEntries = first.data.entries;
    if (!Array.isArray(firstEntries)) throw new DaoSearchError('DaoSearch 榜单首页缺少 entries 数组', first.status);
    if (firstEntries.length === 0) throw new DaoSearchError('DaoSearch 榜单首页为空，拒绝写入', first.status);
    entries = [...firstEntries];
    refreshedAt = typeof first.data.refreshed_at === 'string' ? first.data.refreshed_at : null;
    etag = first.etag;
    let nextUrl = typeof first.page?.next_url === 'string' ? first.page.next_url : null;
    const seenNextUrls = new Set<string>();
    let pageCount = 1;
    while (nextUrl !== null && nextUrl.trim() !== '') {
      if (seenNextUrls.has(nextUrl)) throw new DaoSearchError('DaoSearch 榜单翻页地址循环，已拒绝', 0);
      seenNextUrls.add(nextUrl);
      pageCount += 1;
      if (pageCount > FANQIE_MAX_PAGES) throw new DaoSearchError(`DaoSearch 榜单翻页超过 ${FANQIE_MAX_PAGES} 页`, 0);
      const subsequent = await withRetry(input.fetchPage, {
        apiBoard: mapping.apiBoard,
        channel: FANQIE_CHANNEL,
        nextUrl,
      });
      if (subsequent.status === 304 || subsequent.data === null) {
        throw new DaoSearchError('DaoSearch 榜单后续页响应异常', subsequent.status);
      }
      const pageEntries = subsequent.data.entries;
      if (!Array.isArray(pageEntries)) throw new DaoSearchError('DaoSearch 榜单后续页缺少 entries 数组', subsequent.status);
      if (pageEntries.length === 0) throw new DaoSearchError('DaoSearch 榜单后续页为空，拒绝写入', subsequent.status);
      entries.push(...pageEntries);
      nextUrl = typeof subsequent.page?.next_url === 'string' ? subsequent.page.next_url : null;
    }
  }
  const records = buildRecords(entries, input);
  const cache: FanqieRankingCache = {
    version: 1,
    apiBoard: mapping.apiBoard,
    channel: FANQIE_CHANNEL,
    fetchedAt: input.nowIso,
    refreshedAt,
    etag,
    entries,
  };
  input.writeFile(cachePath, `${JSON.stringify(cache)}\n`);
  return { records: records.slice(0, input.top), fromCache: false, refreshedAt };
};
