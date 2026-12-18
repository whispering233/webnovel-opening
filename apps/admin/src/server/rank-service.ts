import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bookFileSchema, platformsFileSchema, rankFileSchema, snapshotKeyOf, type RankRecord } from '@webnovel/schema';
import { BookDraftError, createBookFromRank, type BookDraftDeps } from '../../../../scripts/collect/book-draft.ts';
import { fetchDomWithRetry, resolveBrowser } from '../../../../scripts/collect/browser.ts';
import { collectBoard, isCollectibleBoard, type CollectDeps } from '../../../../scripts/collect/collect.ts';
import { COLLECT } from '../../../../scripts/collect/config.ts';
import { ApiError } from './api-error.ts';
import { readTextIfExists, writeFileAtomic } from './io.ts';

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/u;
const FILE_ID_RE = /^[a-z0-9-]{1,40}$/u;

const libraryRootOf = (root: string): string => join(root, 'data', 'library');

const listJsonFiles = (dir: string): string[] => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(dir, name));
};

const listRankFiles = (root: string): string[] => listJsonFiles(join(libraryRootOf(root), 'ranks'));
const listBookFiles = (root: string): string[] => listJsonFiles(join(libraryRootOf(root), 'books'));

const loadPlatforms = (root: string): ReturnType<typeof platformsFileSchema.parse> => {
  const path = join(libraryRootOf(root), 'platforms.json');
  if (!existsSync(path)) throw new ApiError('1002', '榜单配置不存在', { path });
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (error) {
    throw new ApiError('1004', 'platforms.json 解析失败', { path, message: (error as Error).message });
  }
  const parsed = platformsFileSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError('1004', 'platforms.json 不符合 schema', { path });
  return parsed.data;
};

const readRankFiles = (root: string): Array<{ path: string; boardId: string; periodKey: string | null; snapshotDate: string | null; records: RankRecord[] }> => {
  const docs: Array<{ path: string; boardId: string; periodKey: string | null; snapshotDate: string | null; records: RankRecord[] }> = [];
  for (const path of listRankFiles(root)) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch {
      continue;
    }
    const parsed = rankFileSchema.safeParse(raw);
    if (!parsed.success) continue;
    docs.push({
      path,
      boardId: parsed.data.boardId,
      periodKey: parsed.data.periodKey,
      snapshotDate: parsed.data.snapshotDate,
      records: parsed.data.records,
    });
  }
  return docs;
};

const loadBookMap = (root: string): Map<string, { id: string; title: string; platformId: string; platformBookId: string; sourceUrl: string | null }> => {
  const books = new Map<string, { id: string; title: string; platformId: string; platformBookId: string; sourceUrl: string | null }>();
  for (const path of listBookFiles(root)) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch {
      continue;
    }
    const parsed = bookFileSchema.safeParse(raw);
    if (!parsed.success) continue;
    const { book } = parsed.data;
    books.set(book.id, { id: book.id, title: book.title, platformId: book.platformId, platformBookId: book.platformBookId, sourceUrl: book.sourceUrl });
  }
  return books;
};

const rankOrder = (record: RankRecord): number => record.rank ?? Number.MAX_SAFE_INTEGER;

const compareRankRecord = (left: RankRecord, right: RankRecord): number =>
  rankOrder(left) - rankOrder(right) ||
  left.platformBookId.localeCompare(right.platformBookId) ||
  left.sourceKind.localeCompare(right.sourceKind);

const matchesKeyword = (record: RankRecord, needle: string): boolean =>
  (record.platformTitle ?? '').toLowerCase().includes(needle) ||
  (record.platformAuthorName ?? '').toLowerCase().includes(needle) ||
  record.platformBookId.toLowerCase().includes(needle);

export type RankBoardSummary = {
  id: string;
  platformId: string;
  name: string;
  periodType: string;
  notes: string | null;
  collectible: boolean;
};

export type PlatformStatusSummary = { id: string; name: string; syncedAt: string | null };

export type RankBookSummary = { id: string; title: string; sourceUrl: string | null };

export type RanksView = {
  boards: RankBoardSummary[];
  platforms: PlatformStatusSummary[];
  boardId: string;
  periodKey: string | null;
  periods: string[];
  records: RankRecord[];
  books: RankBookSummary[];
};

export const getRanksView = (input: { root: string; board?: string; period?: string; q?: string }): RanksView => {
  const platforms = loadPlatforms(input.root);
  const boards = platforms.boards.map((board) => ({
    id: board.id,
    platformId: board.platformId,
    name: board.name,
    periodType: board.periodType,
    notes: board.notes,
    collectible: isCollectibleBoard(board),
  }));
  if (boards.length === 0) throw new ApiError('1002', '没有可用榜单');
  const board = input.board === undefined ? boards[0] : boards.find((candidate) => candidate.id === input.board);
  if (!board) throw new ApiError('1001', '未知榜单', { path: 'board' });
  if (input.period !== undefined && !PERIOD_RE.test(input.period)) {
    throw new ApiError('1001', '期号格式不合法', { path: 'period' });
  }

  const docs = readRankFiles(input.root).filter((doc) => doc.boardId === board.id);
  const periodRecords = new Map<string, RankRecord[]>();
  for (const doc of docs) periodRecords.set(snapshotKeyOf(doc), doc.records);
  const periods = [...periodRecords.keys()].sort();
  const periodKey = input.period ?? periods.at(-1) ?? null;
  const needle = (input.q ?? '').trim().toLowerCase();
  const records = (periodKey === null ? [] : (periodRecords.get(periodKey) ?? []))
    .filter((record) => needle === '' || matchesKeyword(record, needle))
    .slice()
    .sort(compareRankRecord);
  const bookMap = loadBookMap(input.root);
  const bookIds = [...new Set(records.map((record) => record.bookId).filter((id): id is string => id !== null))];
  const books: RankBookSummary[] = [];
  for (const id of bookIds) {
    const book = bookMap.get(id);
    if (book) books.push({ id: book.id, title: book.title, sourceUrl: book.sourceUrl });
  }

  return {
    boards,
    platforms: platforms.platforms.map((platform) => ({ id: platform.id, name: platform.name, syncedAt: platform.syncedAt })),
    boardId: board.id,
    periodKey,
    periods,
    records,
    books,
  };
};

export type RankHistoryBook = {
  platformId: string;
  platformBookId: string;
  bookId: string | null;
  platformTitle: string | null;
  platformAuthorName: string | null;
  sourceUrl: string | null;
  records: RankRecord[];
};

export type RankHistoryBoard = {
  id: string;
  platformId: string;
  platformName: string;
  name: string;
  periodType: string;
  periods: string[];
};

export type RankHistoryView = {
  matchedBooks: number;
  truncated: boolean;
  boards: RankHistoryBoard[];
  books: RankHistoryBook[];
};

export const getRankHistoryView = (input: { root: string; q: string; board?: string }): RankHistoryView => {
  const needle = input.q.trim().toLowerCase();
  if (needle === '') throw new ApiError('1001', '缺少查询关键词 q', { path: 'q' });
  const platforms = loadPlatforms(input.root);
  const boardById = new Map(platforms.boards.map((board) => [board.id, board]));
  let selectedBoardId: string | null = null;
  if (input.board !== undefined) {
    if (!boardById.has(input.board)) throw new ApiError('1001', '未知榜单', { path: 'board' });
    selectedBoardId = input.board;
  }
  const boardPlatform = new Map(platforms.boards.map((board) => [board.id, board.platformId]));
  const rankDocs = readRankFiles(input.root);
  const periodSets = new Map<string, Set<string>>();
  for (const doc of rankDocs) {
    if (!boardById.has(doc.boardId)) continue;
    const set = periodSets.get(doc.boardId) ?? new Set<string>();
    set.add(snapshotKeyOf(doc));
    periodSets.set(doc.boardId, set);
  }
  const platformNames = new Map(platforms.platforms.map((platform) => [platform.id, platform.name]));
  const boards: RankHistoryBoard[] = platforms.boards.map((board) => ({
    id: board.id,
    platformId: board.platformId,
    platformName: platformNames.get(board.platformId) ?? board.platformId,
    name: board.name,
    periodType: board.periodType,
    periods: [...(periodSets.get(board.id) ?? new Set<string>())].sort(),
  }));
  const groups = new Map<string, { platformId: string; platformBookId: string; records: RankRecord[] }>();
  for (const doc of rankDocs) {
    const platformId = boardPlatform.get(doc.boardId);
    if (platformId === undefined) continue;
    if (selectedBoardId !== null && doc.boardId !== selectedBoardId) continue;
    for (const record of doc.records) {
      if (!matchesKeyword(record, needle)) continue;
      const key = `${platformId}|${record.platformBookId}`;
      const group = groups.get(key);
      if (group) group.records.push(record);
      else groups.set(key, { platformId, platformBookId: record.platformBookId, records: [record] });
    }
  }

  const sortHistory = (left: RankRecord, right: RankRecord): number =>
    (right.periodKey ?? '').localeCompare(left.periodKey ?? '') ||
    rankOrder(left) - rankOrder(right) ||
    left.sourceKind.localeCompare(right.sourceKind);

  const bookMap = loadBookMap(input.root);
  const sortedGroups = [...groups.values()]
    .map((group) => ({ ...group, records: group.records.slice().sort(sortHistory) }))
    .sort((left, right) => {
      const leftLatest = left.records[0]?.periodKey ?? '';
      const rightLatest = right.records[0]?.periodKey ?? '';
      return rightLatest.localeCompare(leftLatest) || (left.records[0]?.platformTitle ?? '').localeCompare(right.records[0]?.platformTitle ?? '');
    });
  const matchedBooks = sortedGroups.length;
  const books = sortedGroups.slice(0, 50).map((group) => {
    const latest = group.records[0];
    const bookId = group.records.find((record) => record.bookId !== null)?.bookId ?? null;
    const book = bookId === null ? null : bookMap.get(bookId);
    return {
      platformId: group.platformId,
      platformBookId: group.platformBookId,
      bookId,
      platformTitle: latest?.platformTitle ?? null,
      platformAuthorName: latest?.platformAuthorName ?? null,
      sourceUrl: book?.sourceUrl ?? null,
      records: group.records,
    };
  });
  return { matchedBooks, truncated: matchedBooks > 50, boards, books };
};

export type CollectRankResult = {
  boardId: string;
  periodKey: string;
  status: 'written' | 'unchanged';
  recordCount: number;
};

export const collectRankPeriod = async (input: {
  root: string;
  now: () => string;
  fetchPage?: (url: string) => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
  browserPath?: string | null;
  boardId: string;
  period: string;
  confirmShrink: boolean;
}): Promise<CollectRankResult> => {
  const platforms = loadPlatforms(input.root);
  const board = platforms.boards.find((candidate) => candidate.id === input.boardId);
  if (!board) throw new ApiError('1001', '未知榜单', { path: 'boardId' });
  if (!isCollectibleBoard(board)) throw new ApiError('1001', '该榜单不支持后台采集', { path: 'boardId' });
  if (board.periodType !== 'month') throw new ApiError('1001', '只支持月度榜', { path: 'boardId' });
  if (board.sourceUrlTemplate === null || board.sourceUrlTemplate === '') {
    throw new ApiError('1001', '榜单缺少来源模板', { path: 'boardId' });
  }
  if (!PERIOD_RE.test(input.period)) throw new ApiError('1001', '期号格式不合法', { path: 'period' });
  const currentMonth = input.now().slice(0, 7);
  if (input.period >= currentMonth) {
    throw new ApiError('1001', '只能采集已结束月份', { path: 'period', currentMonth });
  }

  const libraryRoot = libraryRootOf(input.root);
  const deps: CollectDeps = {
    fetchPage:
      input.fetchPage ??
      ((url: string) => fetchDomWithRetry(url, { browserPath: input.browserPath ?? resolveBrowser() })),
    sleep: input.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms))),
    readFile: readTextIfExists,
    writeFile: writeFileAtomic,
    listBookFiles: () => listBookFiles(input.root),
    now: input.now,
    log: () => {},
  };

  let result: Awaited<ReturnType<typeof collectBoard>>;
  try {
    result = await collectBoard(
      {
        boardId: input.boardId,
        periodSpec: input.period,
        top: COLLECT.topN,
        dryRun: false,
        forceShrink: input.confirmShrink,
        libraryRoot,
      },
      deps,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/429|too many|rate limit|限流|速率|额度|quota/i.test(message)) {
      throw new ApiError('1008', '额度或速率受限', { retryAfterSeconds: 60, reason: message });
    }
    throw new ApiError('1007', '外部数据源不可用', { reason: message });
  }

  const outcome = result.periods.find((period) => period.periodKey === input.period);
  if (!outcome) throw new ApiError('1007', '外部数据源不可用', { reason: '采集结果缺少该期' });
  if (outcome.status === 'written' || outcome.status === 'unchanged') {
    return { boardId: input.boardId, periodKey: input.period, status: outcome.status, recordCount: outcome.recordCount };
  }
  if (outcome.kind === 'shrink-refusal') {
    throw new ApiError('1006', '写入冲突', {
      boardId: input.boardId,
      periodKey: input.period,
      kind: 'shrink-refusal',
      reasons: outcome.reasons,
    });
  }
  throw new ApiError('1007', '外部数据源不可用', {
    boardId: input.boardId,
    periodKey: input.period,
    kind: 'source-anomaly',
    reasons: outcome.reasons,
  });
};

export type GenerateBookResult = {
  platformBookId: string;
  platformId: string;
  slug: string;
  status: 'created' | 'linked' | 'skipped' | 'failed';
  code?: string;
  reason?: string;
  periodKey?: string;
  authorId?: string;
};

const failedResult = (input: {
  platformId: string;
  platformBookId: string;
  slug: string;
  code: string;
  reason: string;
}): GenerateBookResult => ({
  platformBookId: input.platformBookId,
  platformId: input.platformId,
  slug: input.slug,
  status: 'failed',
  code: input.code,
  reason: input.reason,
});

export const generateBooksFromRank = (input: {
  root: string;
  now: () => string;
  items: unknown;
}): { results: GenerateBookResult[] } => {
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 100) {
    throw new ApiError('1001', 'items 须为 1–100 项数组', { path: 'items' });
  }
  const platforms = loadPlatforms(input.root);
  const platformIds = new Set(platforms.platforms.map((platform) => platform.id));
  const libraryRoot = libraryRootOf(input.root);
  const deps: BookDraftDeps = {
    listRankFiles: () => listRankFiles(input.root),
    listBookFiles: () => listBookFiles(input.root),
    readFile: readTextIfExists,
    writeFile: writeFileAtomic,
    today: () => input.now().slice(0, 10),
    log: () => {},
  };
  const seenSlugs = new Set<string>();
  const results: GenerateBookResult[] = [];

  for (const raw of input.items) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      results.push(failedResult({ platformId: '', platformBookId: '', slug: '', code: '1001', reason: 'item 必须是对象' }));
      continue;
    }
    const record = raw as Record<string, unknown>;
    const platformId = typeof record.platformId === 'string' ? record.platformId : '';
    const platformBookId = typeof record.platformBookId === 'string' ? record.platformBookId : '';
    const rawSlug = record.slug;
    if (platformId === '' || platformBookId === '') {
      results.push(
        failedResult({
          platformId,
          platformBookId,
          slug: typeof rawSlug === 'string' ? rawSlug : '',
          code: '1001',
          reason: 'platformId 与 platformBookId 必须为非空字符串',
        }),
      );
      continue;
    }
    if (rawSlug !== undefined && typeof rawSlug !== 'string') {
      results.push(failedResult({ platformId, platformBookId, slug: '', code: '1001', reason: 'slug 必须是字符串' }));
      continue;
    }
    const slug = rawSlug === undefined ? `${platformId}-${platformBookId}` : rawSlug;
    if (!FILE_ID_RE.test(slug)) {
      results.push(failedResult({ platformId, platformBookId, slug, code: '1001', reason: 'slug 只能用小写字母、数字与连字符（1–40）' }));
      continue;
    }
    if (seenSlugs.has(slug)) {
      results.push(failedResult({ platformId, platformBookId, slug, code: '1001', reason: '批内 slug 重复' }));
      continue;
    }
    seenSlugs.add(slug);
    if (!platformIds.has(platformId)) {
      results.push(failedResult({ platformId, platformBookId, slug, code: '1001', reason: `未知平台：${platformId}` }));
      continue;
    }
    try {
      const created = createBookFromRank({ platformId, platformBookId, slug, libraryRoot }, deps);
      results.push({
        platformBookId: created.platformBookId,
        platformId,
        slug: created.bookId,
        status: created.status,
        periodKey: created.periodKey,
        ...(created.authorId === null ? {} : { authorId: created.authorId }),
      });
    } catch (error) {
      if (error instanceof BookDraftError && error.code === 'exists') {
        results.push({
          platformBookId,
          platformId,
          slug,
          status: 'skipped',
          reason: error.message,
        });
        continue;
      }
      const code = error instanceof BookDraftError && error.code === 'not-found' ? '1002' : '1004';
      results.push(
        failedResult({
          platformId,
          platformBookId,
          slug,
          code,
          reason: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }
  return { results };
};
