import { join } from 'node:path';
import {
  isValidDayKey,
  isValidPeriodKeyForType,
  platformsFileSchema,
  rankFileSchema,
  shanghaiToday,
  type PlatformBoard,
  type RankRecord,
} from '../../packages/schema/src/index.ts';
import { COLLECT } from './config.ts';
import { mergeRankSource, pagesNeeded, validateTop } from './merge.ts';
import { buildRankUrl, expandPeriods, parseRankPage } from './qidian-rank.ts';
import { bindRankFile, buildOwnerIndex, loadBookBindings } from './rank-binding.ts';
import { collectFanqieRankRecords, isFanqieRankBoardId } from './fanqie-rank.ts';
import type { DaoSearchRankingResponse } from './daosearch.ts';

export type CollectDeps = {
  fetchPage?: (url: string) => Promise<string>;
  fetchFanqieRankingPage?: (input: {
    apiBoard: string;
    channel: string;
    nextUrl?: string;
    ifNoneMatch?: string;
  }) => Promise<DaoSearchRankingResponse>;
  cacheDir?: string;
  sleep: (ms: number) => Promise<void>;
  readFile: (path: string) => string | null;
  writeFile: (path: string, content: string) => void;
  listBookFiles: () => string[];
  now: () => string;
  log: (message: string) => void;
};

export type CollectOptions = {
  boardId: string;
  periodSpec: string;
  top: number;
  dryRun: boolean;
  forceShrink: boolean;
  libraryRoot: string;
};

export type CollectPeriodOutcome =
  | { periodKey: string; status: 'written'; recordCount: number }
  | { periodKey: string; status: 'unchanged'; recordCount: number }
  | { periodKey: string; status: 'refused'; recordCount: number; kind: 'shrink-refusal' | 'empty'; reasons: string[] };

export type CollectResult = {
  written: string[];
  unchanged: string[];
  refused: string[];
  periods: CollectPeriodOutcome[];
};

type CollectContext = {
  board: PlatformBoard;
  recordPeriodType: RankRecord['periodType'];
  periodKey: string | null;
  snapshotDate: string | null;
  capturedAt: string;
  top: number;
  today: string;
};

type RankSourceAdapter = {
  platformId: string;
  sourceKind: RankRecord['sourceKind'];
  supportsBoard: (board: PlatformBoard) => boolean;
  collect: (context: CollectContext, deps: CollectDeps) => Promise<RankRecord[]>;
};

const collectQidianRecords = async (context: CollectContext, deps: CollectDeps): Promise<RankRecord[]> => {
  if (deps.fetchPage === undefined) throw new Error('起点榜单采集缺少浏览器页面获取能力');
  const board = context.board;
  const pageCount = pagesNeeded(context.top, COLLECT.pageSize);
  const interval = Math.ceil(60_000 / COLLECT.rateLimitPerMinute);
  deps.log(`[${board.id} ${context.snapshotDate ?? context.periodKey ?? ''}] 抓取 ${pageCount} 页，每页间隔 ${interval} ms`);
  const incoming: RankRecord[] = [];
  let stopped = false;
  for (let page = 1; page <= pageCount && !stopped; page += 1) {
    if (page > 1) await deps.sleep(interval);
    const url = buildRankUrl(board.sourceUrlTemplate ?? '', context.periodKey, page);
    const html = await deps.fetchPage(url);
    const parsed = parseRankPage(html, {
      periodKey: context.periodKey,
      page,
      pageSize: COLLECT.pageSize,
      verifyPeriodTitle: board.periodType === 'month',
    });
    if (parsed.records.length === 0) {
      deps.log(`  [WARN] 第 ${page} 页没有条目，视为榜单结束`);
      break;
    }
    const expected = Math.min(COLLECT.pageSize, context.top - incoming.length);
    if (parsed.records.length < expected) {
      deps.log(`  [WARN] 第 ${page} 页只有 ${parsed.records.length}/${expected} 条，视为榜单提前结束`);
      stopped = true;
    }
    for (const record of parsed.records) {
      incoming.push({
        boardId: board.id,
        platformBookId: record.platformBookId,
        bookId: null,
        platformTitle: record.title,
        platformAuthorId: record.authorPlatformId,
        platformAuthorName: record.authorName,
        platformCategory: record.categories,
        platformStatus: record.status,
        periodType: context.recordPeriodType,
        periodKey: context.periodKey,
        rank: record.rank,
        rankBucket: null,
        metricKey: null,
        metricValue: null,
        capturedAt: context.capturedAt,
        sourceKind: 'crawl',
        sourceUrl: url,
      });
    }
  }
  return incoming;
};

const QIDIAN_ADAPTER: RankSourceAdapter = {
  platformId: 'qidian',
  sourceKind: 'crawl',
  supportsBoard: (board) =>
    board.sourceUrlTemplate !== null &&
    board.sourceUrlTemplate.trim() !== '' &&
    ['month', 'day', 'week', 'rolling', 'unknown'].includes(board.periodType),
  collect: collectQidianRecords,
};

const collectFanqieRecords = async (context: CollectContext, deps: CollectDeps): Promise<RankRecord[]> => {
  const board = context.board;
  if (!isFanqieRankBoardId(board.id)) throw new Error(`番茄榜单 ${board.id} 不在接入范围内`);
  if (deps.fetchFanqieRankingPage === undefined) throw new Error('番茄榜单采集缺少 DaoSearch 客户端');
  if (deps.cacheDir === undefined || deps.cacheDir.trim() === '') throw new Error('番茄榜单采集缺少缓存目录');
  if (context.snapshotDate === null) throw new Error('番茄总榜只支持当前快照');
  if (context.snapshotDate !== context.today) {
    throw new Error(`番茄总榜只支持当前快照（${context.today}）`);
  }
  deps.log(`[${board.id} ${context.snapshotDate}] 采集 DaoSearch 番茄总榜`);
  const collected = await collectFanqieRankRecords({
    boardId: board.id,
    top: context.top,
    capturedAt: context.capturedAt,
    nowIso: context.capturedAt,
    cacheDir: deps.cacheDir,
    fetchPage: deps.fetchFanqieRankingPage,
    readFile: deps.readFile,
    writeFile: deps.writeFile,
  });
  return collected.records;
};

const FANQIE_ADAPTER: RankSourceAdapter = {
  platformId: 'fanqie',
  sourceKind: 'api',
  supportsBoard: (board) => board.platformId === 'fanqie' && isFanqieRankBoardId(board.id),
  collect: collectFanqieRecords,
};

const SOURCE_ADAPTERS: RankSourceAdapter[] = [QIDIAN_ADAPTER, FANQIE_ADAPTER];

const adapterFor = (board: PlatformBoard): RankSourceAdapter | null =>
  SOURCE_ADAPTERS.find((adapter) => adapter.platformId === board.platformId && adapter.supportsBoard(board)) ?? null;

export const isCollectibleBoard = (board: PlatformBoard): boolean => adapterFor(board) !== null;

const parseJson = <T>(raw: string, label: string, decode: (value: unknown) => T): T => {
  try {
    return decode(JSON.parse(raw));
  } catch (error) {
    throw new Error(`${label} 解析失败：${(error as Error).message}`);
  }
};

const loadBoard = (libraryRoot: string, boardId: string, readFile: CollectDeps['readFile']) => {
  const raw = readFile(join(libraryRoot, 'platforms.json'));
  if (raw === null) throw new Error('缺少 platforms.json');
  const platforms = parseJson(raw, 'platforms.json', (value) => platformsFileSchema.parse(value));
  const board = platforms.boards.find((candidate) => candidate.id === boardId);
  if (!board) throw new Error(`未知榜单：${boardId}`);
  return {
    board,
    boardPlatformById: new Map(platforms.boards.map((candidate) => [candidate.id, candidate.platformId])),
  };
};

const resolvePeriods = (input: {
  board: PlatformBoard;
  periodSpec: string;
  nowIso: string;
}): { periods: string[]; snapshotDate: string | null } => {
  const periodSpec = input.periodSpec.trim();
  if (input.board.periodType === 'rolling' || input.board.periodType === 'unknown') {
    const today = shanghaiToday(input.nowIso);
    const targetDate = periodSpec === '' ? today : periodSpec;
    if (!isValidDayKey(targetDate)) throw new Error(`期号不合法：${targetDate}（期望 YYYY-MM-DD）`);
    if (targetDate > today) throw new Error(`快照日期不能晚于当前日期：${targetDate}`);
    return { periods: [targetDate], snapshotDate: targetDate };
  }
  if (input.board.periodType === 'month') {
    if (periodSpec === '') throw new Error('缺少 --period <YYYY-MM 或 YYYY-MM..YYYY-MM>');
    return { periods: expandPeriods(periodSpec), snapshotDate: null };
  }
  if (periodSpec === '') throw new Error(`缺少 --period <期号>（${input.board.periodType}）`);
  if (!isValidPeriodKeyForType(input.board.periodType, periodSpec)) {
    throw new Error(`期号不合法：${periodSpec}`);
  }
  return { periods: [periodSpec], snapshotDate: null };
};

export const collectBoard = async (options: CollectOptions, deps: CollectDeps): Promise<CollectResult> => {
  const { board, boardPlatformById } = loadBoard(options.libraryRoot, options.boardId, deps.readFile);
  const adapter = adapterFor(board);
  if (adapter === null) throw new Error(`榜单 ${board.id} 不支持采集`);

  validateTop(options.top, COLLECT.pageSize, COLLECT.maxPages);
  const runNowIso = deps.now();
  const { periods, snapshotDate } = resolvePeriods({ board, periodSpec: options.periodSpec, nowIso: runNowIso });
  if (periods.length > COLLECT.maxPeriodsPerRun) {
    throw new Error(`一次最多 ${COLLECT.maxPeriodsPerRun} 期，这次是 ${periods.length} 期`);
  }

  const result: CollectResult = { written: [], unchanged: [], refused: [], periods: [] };
  const ownerIndex = buildOwnerIndex(
    loadBookBindings({ listBookFiles: deps.listBookFiles, readFile: deps.readFile }),
  );
  const resolveBookId = (platformBookId: string): string | null =>
    ownerIndex.owners.get(`${board.platformId}:${platformBookId}`) ?? null;
  const recordPeriodType = board.periodType === 'rolling' || board.periodType === 'unknown' ? 'unknown' : board.periodType;

  for (const period of periods) {
    const recordPeriodKey = snapshotDate === null ? period : null;
    const fileKey = snapshotDate ?? period;
    const capturedAt = deps.now();
    const incoming = await adapter.collect(
      { board, recordPeriodType, periodKey: recordPeriodKey, snapshotDate, capturedAt, top: options.top, today: shanghaiToday(runNowIso) },
      deps,
    );

    if (incoming.length === 0) {
      deps.log(`  [WARN] ${fileKey} 没有采到任何记录，跳过`);
      result.refused.push(fileKey);
      result.periods.push({ periodKey: fileKey, status: 'refused', recordCount: 0, kind: 'empty', reasons: ['该期没有采到任何记录'] });
      continue;
    }
    if (incoming.length > options.top) incoming.splice(options.top);

    const file = join(options.libraryRoot, 'ranks', `${board.id}-${fileKey}.json`);
    const existingRaw = deps.readFile(file);
    const existing = existingRaw === null ? [] : parseJson(existingRaw, file, (value) => rankFileSchema.parse(value).records);

    const outcome = mergeRankSource({
      existing,
      incoming,
      sourceKind: adapter.sourceKind,
      forceShrink: options.forceShrink,
      bookIdResolver: resolveBookId,
    });
    if (outcome.kind === 'refused') {
      deps.log(`  [REFUSED] ${fileKey}：${outcome.details.join('；')}`);
      deps.log('            确认要接受这次收缩，请加 --force-shrink 重跑');
      result.refused.push(fileKey);
      result.periods.push({ periodKey: fileKey, status: 'refused', recordCount: incoming.length, kind: 'shrink-refusal', reasons: outcome.details });
      continue;
    }
    const bindResult = bindRankFile({
      file: {
        path: file,
        data: {
          boardId: board.id,
          periodKey: snapshotDate === null ? period : null,
          snapshotDate,
          records: outcome.records,
        },
      },
      ownerIndex,
      boardPlatformById,
    });
    if (!bindResult.ok) throw new Error(`${fileKey} 榜单绑定失败：${bindResult.error}`);
    if (outcome.kind === 'unchanged' && !bindResult.changed) {
      deps.log(`  [SKIP] ${fileKey} 与既有快照一致（${incoming.length} 条）`);
      result.unchanged.push(fileKey);
      result.periods.push({ periodKey: fileKey, status: 'unchanged', recordCount: outcome.records.length });
      continue;
    }

    const verified = rankFileSchema.safeParse(bindResult.file.data);
    if (!verified.success) {
      throw new Error(`${fileKey} 生成的数据不符合 schema：${verified.error.issues[0]?.path.join('.') ?? ''} ${verified.error.issues[0]?.message ?? ''}`);
    }
    const stats = outcome.kind === 'write' ? outcome : { added: 0, removed: 0, rewritten: 0 };
    const recordCount = verified.data.records.length;

    if (options.dryRun) {
      deps.log(`  [DRY] ${fileKey} 将写入 ${recordCount} 条（新增 ${stats.added}，删除 ${stats.removed}，换人 ${stats.rewritten}）→ ${file}`);
      result.written.push(fileKey);
      result.periods.push({ periodKey: fileKey, status: 'written', recordCount });
      continue;
    }

    deps.writeFile(file, `${JSON.stringify(verified.data, null, 2)}\n`);
    deps.log(`  [WRITE] ${fileKey} ${recordCount} 条（新增 ${stats.added}，删除 ${stats.removed}，换人 ${stats.rewritten}）→ ${file}`);
    result.written.push(fileKey);
    result.periods.push({ periodKey: fileKey, status: 'written', recordCount });
  }

  return result;
};
