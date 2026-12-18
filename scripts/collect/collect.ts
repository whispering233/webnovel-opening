import { join } from 'node:path';
import { platformsFileSchema, rankFileSchema, type PlatformBoard, type RankRecord } from '../../packages/schema/src/index.ts';
import { COLLECT } from './config.ts';
import { mergeCrawl, pagesNeeded, validateTop } from './merge.ts';
import { buildRankUrl, expandPeriods, parseRankPage } from './qidian-rank.ts';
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

const COLLECTIBLE_BOARD_IDS = new Set(['qidian-monthly-ticket']);

export const isCollectibleBoard = (board: PlatformBoard): boolean =>
  COLLECTIBLE_BOARD_IDS.has(board.id) && board.periodType === 'month' && board.sourceUrlTemplate !== null && board.sourceUrlTemplate !== '';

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
  if (board.periodType !== 'month') throw new Error(`只支持月度榜，${boardId} 的 periodType 是 ${board.periodType}`);
  if (board.sourceUrlTemplate === null || board.sourceUrlTemplate === '') {
    throw new Error(`榜单 ${boardId} 缺少 sourceUrlTemplate`);
  }
  return {
    board,
    template: board.sourceUrlTemplate,
    boardPlatformById: new Map(platforms.boards.map((candidate) => [candidate.id, candidate.platformId])),
  };
};

export const collectBoard = async (options: CollectOptions, deps: CollectDeps): Promise<CollectResult> => {
  const { board, template, boardPlatformById } = loadBoard(options.libraryRoot, options.boardId, deps.readFile);
  if (!isCollectibleBoard(board)) throw new Error(`榜单 ${board.id} 不支持采集`);

  validateTop(options.top, COLLECT.pageSize, COLLECT.maxPages);
  const periods = expandPeriods(options.periodSpec);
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

  for (const period of periods) {
    deps.log(`[${board.id} ${period}] 抓取 ${pageCount} 页，每页间隔 ${interval} ms`);

    const incoming: RankRecord[] = [];
    const capturedAt = deps.now();
    let stopped = false;
    for (let page = 1; page <= pageCount && !stopped; page += 1) {
      if (page > 1) await deps.sleep(interval);
      const url = buildRankUrl(template, period, page);
      const html = await deps.fetchPage(url);
      const parsed = parseRankPage(html, { periodKey: period, page, pageSize: COLLECT.pageSize });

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
          periodType: 'month',
          periodKey: period,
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
      deps.log(`  [WARN] ${period} 没有采到任何记录，跳过`);
      result.refused.push(period);
      result.periods.push({ periodKey: period, status: 'refused', recordCount: 0, kind: 'empty', reasons: ['该期没有采到任何记录'] });
      continue;
    }
    if (incoming.length > options.top) incoming.splice(options.top);

    const file = join(options.libraryRoot, 'ranks', `${board.id}-${period}.json`);
    const existingRaw = deps.readFile(file);
    const existing = existingRaw === null ? [] : parseJson(existingRaw, file, (value) => rankFileSchema.parse(value).records);

    const outcome = mergeCrawl({ existing, incoming, forceShrink: options.forceShrink, bookIdResolver: resolveBookId });
    if (outcome.kind === 'refused') {
      deps.log(`  [REFUSED] ${period}：${outcome.details.join('；')}`);
      deps.log('            确认要接受这次收缩，请加 --force-shrink 重跑');
      result.refused.push(period);
      result.periods.push({ periodKey: period, status: 'refused', recordCount: incoming.length, kind: 'shrink-refusal', reasons: outcome.details });
      continue;
    }
    const bindResult = bindRankFile({
      file: {
        path: file,
        data: { boardId: board.id, periodKey: period, snapshotDate: null, records: outcome.records },
      },
      ownerIndex,
      boardPlatformById,
    });
    if (!bindResult.ok) throw new Error(`${period} 榜单绑定失败：${bindResult.error}`);
    if (outcome.kind === 'unchanged' && !bindResult.changed) {
      deps.log(`  [SKIP] ${period} 与既有快照一致（${incoming.length} 条）`);
      result.unchanged.push(period);
      result.periods.push({ periodKey: period, status: 'unchanged', recordCount: outcome.records.length });
      continue;
    }

    const verified = rankFileSchema.safeParse(bindResult.file.data);
    if (!verified.success) {
      throw new Error(`${period} 生成的数据不符合 schema：${verified.error.issues[0]?.path.join('.') ?? ''} ${verified.error.issues[0]?.message ?? ''}`);
    }
    const stats = outcome.kind === 'write' ? outcome : { added: 0, removed: 0, rewritten: 0 };
    const recordCount = verified.data.records.length;

    if (options.dryRun) {
      deps.log(`  [DRY] ${period} 将写入 ${recordCount} 条（新增 ${stats.added}，删除 ${stats.removed}，换人 ${stats.rewritten}）→ ${file}`);
      result.written.push(period);
      result.periods.push({ periodKey: period, status: 'written', recordCount });
      continue;
    }

    deps.writeFile(file, `${JSON.stringify(verified.data, null, 2)}\n`);
    deps.log(`  [WRITE] ${period} ${recordCount} 条（新增 ${stats.added}，删除 ${stats.removed}，换人 ${stats.rewritten}）→ ${file}`);
    result.written.push(period);
    result.periods.push({ periodKey: period, status: 'written', recordCount });
  }

  return result;
};
