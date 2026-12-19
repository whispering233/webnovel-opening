import { existsSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import {
  bookFileSchema,
  isValidPeriodKeyForType,
  periodLimitFor,
  platformsFileSchema,
  rankFileSchema,
  shanghaiToday,
  snapshotKeyOf,
  type PeriodType,
  type PlatformBoard,
  type RankFile,
  type RankRecord,
  type RecordPeriodType,
} from '@webnovel/schema';
import { BookDraftError, createBookFromRank, type BookDraftDeps } from '../../../../scripts/collect/book-draft.ts';
import { fetchDomWithRetry, resolveBrowser } from '../../../../scripts/collect/browser.ts';
import { collectBoard, isCollectibleBoard, type CollectDeps } from '../../../../scripts/collect/collect.ts';
import { COLLECT } from '../../../../scripts/collect/config.ts';
import {
  createDaoSearchClient,
  loadDotEnv,
  resolveDaoSearchConfig,
  type DaoSearchClient,
  type HttpGet,
} from '../../../../scripts/collect/daosearch.ts';
import { bindRankFile, buildOwnerIndex, loadBookBindings } from '../../../../scripts/collect/rank-binding.ts';
import { ApiError } from './api-error.ts';
import { readTextIfExists, writeFileAtomic } from './io.ts';
import { mapExternalError } from './source-service.ts';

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

const readRankFiles = (
  root: string,
): Array<{ path: string; boardId: string; periodKey: string | null; snapshotDate: string | null; records: RankRecord[] }> => {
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

const loadBookMap = (
  root: string,
): Map<string, { id: string; title: string; platformId: string; platformBookId: string; sourceUrl: string | null }> => {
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
    books.set(book.id, {
      id: book.id,
      title: book.title,
      platformId: book.platformId,
      platformBookId: book.platformBookId,
      sourceUrl: book.sourceUrl,
    });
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

const recordPeriodTypeOf = (periodType: PeriodType): RecordPeriodType =>
  periodType === 'rolling' || periodType === 'unknown' ? 'unknown' : periodType;

type PeriodTarget =
  | { ok: true; periodKey: string | null; snapshotDate: string | null }
  | { ok: false; message: string };

const resolvePeriodTarget = (input: {
  board: PlatformBoard;
  period: string | undefined;
  nowIso: string;
  required: boolean;
}): PeriodTarget => {
  const boardPeriodType = input.board.periodType;
  if (boardPeriodType === 'rolling' || boardPeriodType === 'unknown') {
    if (input.period !== undefined) return { ok: false, message: '滚动/无周期榜不传期号' };
    return { ok: true, periodKey: null, snapshotDate: shanghaiToday(input.nowIso) };
  }
  if (input.period === undefined) {
    if (input.required) return { ok: false, message: '缺少期号' };
    return { ok: true, periodKey: null, snapshotDate: null };
  }
  if (!isValidPeriodKeyForType(boardPeriodType, input.period)) {
    return { ok: false, message: '期号格式或日历不合法' };
  }
  const limit = periodLimitFor(boardPeriodType, input.nowIso);
  if (limit !== null && input.period > limit) {
    return { ok: false, message: `期号超过上限，最晚 ${limit}` };
  }
  return { ok: true, periodKey: input.period, snapshotDate: null };
};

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

export type RankRecordView = RankRecord & { snapshotDate: string | null };

export type RanksView = {
  boards: RankBoardSummary[];
  platforms: PlatformStatusSummary[];
  boardId: string;
  periodKey: string | null;
  snapshotDate: string | null;
  periods: string[];
  records: RankRecordView[];
  books: RankBookSummary[];
};

export const getRanksView = (input: { root: string; board?: string; period?: string; q?: string; now?: string }): RanksView => {
  const nowIso = input.now ?? new Date().toISOString();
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
  const boardSummary = input.board === undefined ? boards[0] : boards.find((candidate) => candidate.id === input.board);
  if (!boardSummary) throw new ApiError('1001', '未知榜单', { path: 'board' });
  const board = platforms.boards.find((candidate) => candidate.id === boardSummary.id);
  if (!board) throw new ApiError('1001', '未知榜单', { path: 'board' });
  const target = resolvePeriodTarget({
    board,
    period: input.period,
    nowIso,
    required: false,
  });
  if (!target.ok) throw new ApiError('1001', target.message, { path: 'period' });

  const docs = readRankFiles(input.root).filter((doc) => doc.boardId === board.id);
  const periods = [...new Set(docs.map((doc) => snapshotKeyOf(doc)).filter((key) => key !== ''))].sort();
  const rolling = board.periodType === 'rolling' || board.periodType === 'unknown';
  const periodKey = rolling ? null : (target.periodKey ?? periods.at(-1) ?? null);
  const snapshotDate = rolling ? target.snapshotDate : null;
  const selectedKey = rolling ? snapshotDate : periodKey;
  const selectedDocs = selectedKey === null ? [] : docs.filter((doc) => snapshotKeyOf(doc) === selectedKey);
  const needle = (input.q ?? '').trim().toLowerCase();
  const records = selectedDocs
    .flatMap((doc) => doc.records.map((record) => ({ ...record, snapshotDate: doc.snapshotDate })))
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
    platforms: platforms.platforms.map((platform) => ({
      id: platform.id,
      name: platform.name,
      syncedAt: platform.syncedAt,
    })),
    boardId: board.id,
    periodKey,
    snapshotDate,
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
  records: RankRecordView[];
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
  const groups = new Map<string, { platformId: string; platformBookId: string; records: RankRecordView[] }>();
  for (const doc of rankDocs) {
    const platformId = boardPlatform.get(doc.boardId);
    if (platformId === undefined) continue;
    if (selectedBoardId !== null && doc.boardId !== selectedBoardId) continue;
    for (const record of doc.records) {
      if (!matchesKeyword(record, needle)) continue;
      const key = `${platformId}|${record.platformBookId}`;
      const group = groups.get(key);
      const view: RankRecordView = { ...record, snapshotDate: doc.snapshotDate };
      if (group) group.records.push(view);
      else groups.set(key, { platformId, platformBookId: record.platformBookId, records: [view] });
    }
  }

  const historyKey = (record: RankRecordView): string => record.snapshotDate ?? record.periodKey ?? '';
  const sortHistory = (left: RankRecordView, right: RankRecordView): number =>
    historyKey(right).localeCompare(historyKey(left)) ||
    rankOrder(left) - rankOrder(right) ||
    left.sourceKind.localeCompare(right.sourceKind);

  const bookMap = loadBookMap(input.root);
  const sortedGroups = [...groups.values()]
    .map((group) => ({ ...group, records: group.records.slice().sort(sortHistory) }))
    .sort((left, right) => {
      const leftLatest = left.records[0] ? historyKey(left.records[0]) : '';
      const rightLatest = right.records[0] ? historyKey(right.records[0]) : '';
      return (
        rightLatest.localeCompare(leftLatest) ||
        (left.records[0]?.platformTitle ?? '').localeCompare(right.records[0]?.platformTitle ?? '')
      );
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
  periodKey: string | null;
  snapshotDate: string | null;
  status: 'written' | 'unchanged';
  recordCount: number;
};

export const collectRankPeriod = async (input: {
  root: string;
  now: () => string;
  fetchPage?: (url: string) => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
  browserPath?: string | null;
  env?: Record<string, string | undefined>;
  httpGet?: HttpGet;
  boardId: string;
  period?: string;
  confirmShrink: boolean;
}): Promise<CollectRankResult> => {
  const platforms = loadPlatforms(input.root);
  const board = platforms.boards.find((candidate) => candidate.id === input.boardId);
  if (!board) throw new ApiError('1001', '未知榜单', { path: 'boardId' });
  if (!isCollectibleBoard(board)) throw new ApiError('1001', '该榜单不支持后台采集', { path: 'boardId' });
  const nowIso = input.now();
  const target = resolvePeriodTarget({ board, period: input.period, nowIso, required: true });
  if (!target.ok) throw new ApiError('1001', target.message, { path: 'period' });
  const targetKey = target.periodKey ?? target.snapshotDate ?? '';

  const libraryRoot = libraryRootOf(input.root);
  let daoSearchClient: DaoSearchClient | null = null;
  const getDaoSearchClient = (): DaoSearchClient => {
    if (daoSearchClient !== null) return daoSearchClient;
    const config = resolveDaoSearchConfig({
      fileEnv: loadDotEnv(input.root),
      env: (input.env ?? process.env) as NodeJS.ProcessEnv,
    });
    daoSearchClient = createDaoSearchClient(
      config,
      input.httpGet === undefined ? {} : { httpGet: input.httpGet },
    );
    return daoSearchClient;
  };
  const deps: CollectDeps = {
    fetchPage:
      input.fetchPage ??
      ((url: string) => fetchDomWithRetry(url, { browserPath: input.browserPath ?? resolveBrowser() })),
    fetchFanqieRankingPage: (request) =>
      getDaoSearchClient().getRankingPage('fanqie', {
        board: request.apiBoard,
        channel: request.channel,
        ...(request.nextUrl === undefined ? {} : { nextUrl: request.nextUrl }),
        ...(request.ifNoneMatch === undefined ? {} : { ifNoneMatch: request.ifNoneMatch }),
      }),
    cacheDir: join(input.root, '.data', 'daosearch'),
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
        periodSpec: targetKey,
        top: COLLECT.topN,
        dryRun: false,
        forceShrink: input.confirmShrink,
        libraryRoot,
      },
      deps,
    );
  } catch (error) {
    throw mapExternalError(error);
  }

  const outcome = result.periods.find((period) => period.periodKey === targetKey);
  if (!outcome) throw new ApiError('1007', '外部数据源不可用', { reason: '采集结果缺少该期' });
  if (outcome.status === 'written' || outcome.status === 'unchanged') {
    return {
      boardId: input.boardId,
      periodKey: target.periodKey,
      snapshotDate: target.snapshotDate,
      status: outcome.status,
      recordCount: outcome.recordCount,
    };
  }
  if (outcome.kind === 'shrink-refusal') {
    throw new ApiError('1006', '写入冲突', {
      boardId: input.boardId,
      periodKey: target.periodKey,
      snapshotDate: target.snapshotDate,
      kind: 'shrink-refusal',
      reasons: outcome.reasons,
    });
  }
  throw new ApiError('1007', '外部数据源不可用', {
    boardId: input.boardId,
    periodKey: target.periodKey,
    snapshotDate: target.snapshotDate,
    kind: 'source-anomaly',
    reasons: outcome.reasons,
  });
};

const isRecordValue = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalidManualRecord = (index: number, field: string, message: string): ApiError =>
  new ApiError('1004', message, { path: `records[${index}].${field}` });

const parseManualRecord = (input: {
  raw: unknown;
  index: number;
  board: PlatformBoard;
  periodKey: string | null;
  capturedAt: string;
}): RankRecord => {
  const { raw, index } = input;
  if (!isRecordValue(raw)) throw new ApiError('1004', 'manual 记录必须是对象', { path: `records[${index}]` });
  const allowed = new Set([
    'rank',
    'rankBucket',
    'platformBookId',
    'platformTitle',
    'platformAuthorId',
    'platformAuthorName',
    'platformCategory',
    'platformStatus',
  ]);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) throw invalidManualRecord(index, key, `未知字段：${key}`);
  }
  const rank = raw.rank === undefined ? null : raw.rank;
  if (rank !== null && (typeof rank !== 'number' || !Number.isInteger(rank) || rank <= 0)) {
    throw invalidManualRecord(index, 'rank', 'rank 必须为正整数或 null');
  }
  const rankBucket = raw.rankBucket === undefined ? null : raw.rankBucket;
  if (rankBucket !== null && rankBucket !== 'top10' && rankBucket !== 'top100') {
    throw invalidManualRecord(index, 'rankBucket', 'rankBucket 只能为 top10、top100 或 null');
  }
  if (rank === null && rankBucket === null) {
    throw invalidManualRecord(index, 'rank', 'rank 与 rankBucket 必须恰好一个非空');
  }
  if (rank !== null && rankBucket !== null) {
    throw invalidManualRecord(index, 'rankBucket', 'rank 非空时 rankBucket 必须为 null');
  }
  const bookIdRaw = raw.platformBookId;
  if (typeof bookIdRaw !== 'string' || bookIdRaw.trim() === '' || bookIdRaw.trim().length > 40) {
    throw invalidManualRecord(index, 'platformBookId', 'platformBookId 必填且不超过 40 字符');
  }
  const platformBookId = bookIdRaw.trim();
  const statusRaw = raw.platformStatus;
  if (statusRaw !== 'serializing' && statusRaw !== 'completed' && statusRaw !== 'unknown') {
    throw invalidManualRecord(index, 'platformStatus', 'platformStatus 必须为 serializing、completed 或 unknown');
  }
  const optionalText = (field: string, max: number): string | null => {
    const value = raw[field];
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') throw invalidManualRecord(index, field, `${field} 必须为字符串或 null`);
    const trimmed = value.trim();
    if (trimmed === '') return null;
    if (trimmed.length > max) throw invalidManualRecord(index, field, `${field} 不得超过 ${max} 字符`);
    return trimmed;
  };
  const platformTitle = optionalText('platformTitle', 120);
  const platformAuthorId = optionalText('platformAuthorId', 40);
  const platformAuthorName = optionalText('platformAuthorName', 60);
  const categoryRaw = raw.platformCategory;
  let platformCategory: string[] = [];
  if (categoryRaw !== undefined && categoryRaw !== null) {
    if (!Array.isArray(categoryRaw)) throw invalidManualRecord(index, 'platformCategory', 'platformCategory 必须为字符串数组');
    platformCategory = categoryRaw.map((item) => {
      if (typeof item !== 'string' || item.trim() === '' || item.trim().length > 40) {
        throw invalidManualRecord(index, 'platformCategory', 'platformCategory 每项须为非空字符串且不超过 40 字符');
      }
      return item.trim();
    });
  }
  return {
    boardId: input.board.id,
    platformBookId,
    bookId: null,
    platformTitle,
    platformAuthorId,
    platformAuthorName,
    platformCategory,
    platformStatus: statusRaw,
    periodType: recordPeriodTypeOf(input.board.periodType),
    periodKey: input.periodKey,
    rank: rank as number | null,
    rankBucket: rankBucket as 'top10' | 'top100' | null,
    metricKey: null,
    metricValue: null,
    capturedAt: input.capturedAt,
    sourceKind: 'manual',
    sourceUrl: null,
  };
};

const canonicalManual = (records: RankRecord[]): string =>
  JSON.stringify(
    records
      .map((record) => ({ ...record, bookId: null, capturedAt: '' }))
      .sort(
        (left, right) =>
          left.platformBookId.localeCompare(right.platformBookId) || left.sourceKind.localeCompare(right.sourceKind),
      ),
  );

export type ManualRankResult = {
  boardId: string;
  periodKey: string | null;
  snapshotDate: string | null;
  manualRecordCount: number;
  boundCount: number;
};

export const saveManualRankPeriod = (input: { root: string; now: () => string; body: unknown }): ManualRankResult => {
  if (!isRecordValue(input.body)) throw new ApiError('1001', '请求体必须是对象');
  const body = input.body;
  if (typeof body.boardId !== 'string' || body.boardId === '') {
    throw new ApiError('1001', '缺少 boardId', { path: 'boardId' });
  }
  const platforms = loadPlatforms(input.root);
  const board = platforms.boards.find((candidate) => candidate.id === body.boardId);
  if (!board) throw new ApiError('1001', '未知榜单', { path: 'boardId' });
  if (body.period !== undefined && typeof body.period !== 'string') {
    throw new ApiError('1001', '期号格式不合法', { path: 'period' });
  }
  const nowIso = input.now();
  const target = resolvePeriodTarget({
    board,
    period: body.period as string | undefined,
    nowIso,
    required: true,
  });
  if (!target.ok) throw new ApiError('1001', target.message, { path: 'period' });
  if (!Array.isArray(body.records)) {
    throw new ApiError('1004', 'records 必须是数组', { path: 'records' });
  }
  if (body.records.length > 500) {
    throw new ApiError('1004', 'records 最多 500 条', { path: 'records' });
  }
  const manualRecords: RankRecord[] = [];
  const seenBooks = new Set<string>();
  const seenRanks = new Set<number>();
  for (const [index, rawRecord] of body.records.entries()) {
    const record = parseManualRecord({
      raw: rawRecord,
      index,
      board,
      periodKey: target.periodKey,
      capturedAt: nowIso,
    });
    if (seenBooks.has(record.platformBookId)) {
      throw invalidManualRecord(index, 'platformBookId', `同一保存批内平台书号重复：${record.platformBookId}`);
    }
    seenBooks.add(record.platformBookId);
    if (record.rank !== null) {
      if (seenRanks.has(record.rank)) {
        throw invalidManualRecord(index, 'rank', `同一保存批内名次重复：${record.rank}`);
      }
      seenRanks.add(record.rank);
    }
    manualRecords.push(record);
  }

  const key = target.periodKey ?? target.snapshotDate ?? '';
  const path = join(libraryRootOf(input.root), 'ranks', `${board.id}-${key}.json`);
  let existing: RankFile | null = null;
  if (existsSync(path)) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch (error) {
      throw new ApiError('1004', '榜单快照文件解析失败', { path, message: (error as Error).message });
    }
    const parsed = rankFileSchema.safeParse(raw);
    if (!parsed.success) throw new ApiError('1004', '榜单快照文件不符合 schema', { path });
    if (parsed.data.boardId !== board.id || snapshotKeyOf(parsed.data) !== key) {
      throw new ApiError('1004', '榜单快照文件与目标榜单/快照键不一致', { path });
    }
    existing = parsed.data;
  }
  const others = existing === null ? [] : existing.records.filter((record) => record.sourceKind !== 'manual');
  const oldManual = existing === null ? [] : existing.records.filter((record) => record.sourceKind === 'manual');
  const sameManual = canonicalManual(oldManual) === canonicalManual(manualRecords);
  const finalManual =
    sameManual && oldManual.length > 0
      ? manualRecords.map((record) => {
          const old = oldManual.find((candidate) => candidate.platformBookId === record.platformBookId);
          return old ? { ...record, capturedAt: old.capturedAt } : record;
        })
      : manualRecords;
  const candidateRecords = [...others, ...finalManual];
  const resultBase = {
    boardId: board.id,
    periodKey: target.periodKey,
    snapshotDate: target.snapshotDate,
  };
  if (candidateRecords.length === 0) {
    if (existing !== null) {
      try {
        unlinkSync(path);
      } catch (error) {
        throw new ApiError('1006', '移除空快照文件失败', { path, message: (error as Error).message });
      }
    }
    return { ...resultBase, manualRecordCount: 0, boundCount: 0 };
  }

  const candidate = {
    boardId: board.id,
    periodKey: target.periodKey,
    snapshotDate: target.snapshotDate,
    records: candidateRecords,
  };
  const verified = rankFileSchema.safeParse(candidate);
  if (!verified.success) {
    const issue = verified.error.issues[0];
    throw new ApiError('1004', `手动录入记录不符合 schema：${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim());
  }
  const books = loadBookBindings({ listBookFiles: () => listBookFiles(input.root), readFile: readTextIfExists });
  const bound = bindRankFile({
    file: { path, data: verified.data },
    ownerIndex: buildOwnerIndex(books),
    boardPlatformById: new Map(platforms.boards.map((candidateBoard) => [candidateBoard.id, candidateBoard.platformId])),
  });
  if (!bound.ok) throw new ApiError('1004', bound.error, { path: bound.path });
  const finalData = bound.file.data;
  const unchanged = existing !== null && JSON.stringify(finalData) === JSON.stringify(existing);
  if (!unchanged) {
    try {
      writeFileAtomic(path, `${JSON.stringify(finalData, null, 2)}\n`);
    } catch (error) {
      throw new ApiError('1006', '写入榜单文件失败', { path, message: (error as Error).message });
    }
  }
  return {
    ...resultBase,
    manualRecordCount: finalData.records.filter((record) => record.sourceKind === 'manual').length,
    boundCount: unchanged ? 0 : bound.boundCount,
  };
};

export type GenerateBookResult = {
  platformBookId: string;
  platformId: string;
  slug: string;
  status: 'created' | 'linked' | 'skipped' | 'failed';
  code?: string;
  reason?: string;
  periodKey?: string | null;
  snapshotDate?: string | null;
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
    today: () => shanghaiToday(input.now()),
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
        snapshotDate: created.snapshotDate,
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
