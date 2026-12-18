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
import { mergeCrawl, pagesNeeded, validateTop } from './merge.ts';
import { buildRankUrl, expandPeriods, parseRankPage, type ParsedPage } from './qidian-rank.ts';
import { bindRankFile, buildOwnerIndex, loadBookBindings } from './rank-binding.ts';

export type CollectDeps = {
  fetchPage: (url: string) => Promise<string>;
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

type RankSourceAdapter = {
  platformId: string;
  supportsBoard: (board: PlatformBoard) => boolean;
  buildUrl: (board: PlatformBoard, periodKey: string | null, page: number) => string;
  parsePage: (
    html: string,
    options: { periodKey: string | null; page: number; pageSize: number; verifyPeriodTitle: boolean },
  ) => ParsedPage;
  verifyPeriodTitle: (board: PlatformBoard) => boolean;
};

const QIDIAN_ADAPTER: RankSourceAdapter = {
  platformId: 'qidian',
  supportsBoard: (board) =>
    board.sourceUrlTemplate !== null &&
    board.sourceUrlTemplate.trim() !== '' &&
    ['month', 'day', 'week', 'rolling', 'unknown'].includes(board.periodType),
  buildUrl: (board, periodKey, page) => buildRankUrl(board.sourceUrlTemplate ?? '', periodKey, page),
  parsePage: (html, options) => parseRankPage(html, options),
  verifyPeriodTitle: (board) => board.periodType === 'month',
};

const SOURCE_ADAPTERS: RankSourceAdapter[] = [QIDIAN_ADAPTER];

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
  const { periods, snapshotDate } = resolvePeriods({ board, periodSpec: options.periodSpec, nowIso: deps.now() });
  if (periods.length > COLLECT.maxPeriodsPerRun) {
    throw new Error(`一次最多 ${COLLECT.maxPeriodsPerRun} 期，这次是 ${periods.length} 期`);
  }

  const interval = Math.ceil(60_000 / COLLECT.rateLimitPerMinute);
  const pageCount = pagesNeeded(options.top, COLLECT.pageSize);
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
    deps.log(`[${board.id} ${fileKey}] 抓取 ${pageCount} 页，每页间隔 ${interval} ms`);

    const incoming: RankRecord[] = [];
    const capturedAt = deps.now();
    let stopped = false;
    for (let page = 1; page <= pageCount && !stopped; page += 1) {
      if (page > 1) await deps.sleep(interval);
      const url = adapter.buildUrl(board, recordPeriodKey, page);
      const html = await deps.fetchPage(url);
      const parsed = adapter.parsePage(html, {
        periodKey: recordPeriodKey,
        page,
        pageSize: COLLECT.pageSize,
        verifyPeriodTitle: adapter.verifyPeriodTitle(board),
      });

      if (parsed.records.length === 0) {
        deps.log(`  [WARN] 第 ${page} 页没有条目，视为榜单结束`);
        break;
      }

      const expected = Math.min(COLLECT.pageSize, options.top - incoming.length);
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
          periodType: recordPeriodType,
          periodKey: recordPeriodKey,
          rank: record.rank,
          rankBucket: null,
          metricKey: null,
          metricValue: null,
          capturedAt,
          sourceKind: 'crawl',
          sourceUrl: url,
        });
      }
    }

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

    const outcome = mergeCrawl({ existing, incoming, forceShrink: options.forceShrink, bookIdResolver: resolveBookId });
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
