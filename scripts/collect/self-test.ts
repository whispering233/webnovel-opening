import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { buildSearchFormScript, resolveBrowser, fetchDom, spawnOnce, type SpawnFn } from './browser.ts';
import { buildRankUrl, expandPeriods, PageStructureError, parseRankPage } from './qidian-rank.ts';
import { mergeCrawl, mergeRankSource, pagesNeeded, validateTop } from './merge.ts';
import { collectBoard, isCollectibleBoard, type CollectDeps } from './collect.ts';
import {
  collectFanqieRankRecords,
  isFanqieRankBoardId,
  type FanqieRankingPageFetcher,
} from './fanqie-rank.ts';
import {
  bookFileSchema,
  platformsFileSchema,
  type Author,
  type BookFile,
  type RankRecord,
} from '../../packages/schema/src/index.ts';
import { createBookFromRank, BookDraftError, type BookDraftDeps } from './book-draft.ts';
import { parseBookCliArgs } from './books.ts';
import {
  createDaoSearchClient,
  DaoSearchError,
  mapDaoSearchPeriod,
  mapDaoSearchStatus,
  parseDotEnv,
  resolveDaoSearchConfig,
  type DaoSearchBookData,
  type DaoSearchRankingResponse,
  type DaoSearchSourceData,
  type HttpGet,
} from './daosearch.ts';
import { mergePlatformsFromSources, runSourcesSync, type SourcesSyncDeps } from './sources-sync.ts';
import { parseOfficialBookMeta } from './official-page.ts';
import { enrichBook, runEnrich } from './book-enrich.ts';
import { matchAuthor } from './author-match.ts';
import { bindRankFiles } from './rank-binding.ts';

const here = dirname(new URL(import.meta.url).pathname).replace(/^\/(?:[A-Za-z]:)/, (match) => match.slice(1));
const fixturePath = join(here, 'fixtures', 'qidian-rank-page.html');
const readFixture = (): string => {
  try {
    return readFileSync(fixturePath, 'utf8');
  } catch (error) {
    throw new Error(`缺少测试 fixture：${fixturePath}（${(error as Error).message}）`);
  }
};
const fixture = readFixture();
const template = 'https://www.qidian.com/rank/yuepiao/year{YYYY}-month{MM}-/';

type Result = { name: string; ok: boolean; detail: string };
const results: Result[] = [];

const check = (name: string, condition: boolean, detail = ''): void => {
  results.push({ name, ok: condition, detail });
};

const throwsWith = (fn: () => unknown, pattern: RegExp): string => {
  try {
    fn();
    return '';
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return pattern.test(message) ? 'ok' : `不匹配 ${pattern}：${message}`;
  }
};

// 1) 正常页解析
{
  const parsed = parseRankPage(fixture, { periodKey: '2026-11', page: 1 });
  const first = parsed.records[0];
  check('正常页条目数', parsed.records.length === 2, String(parsed.records.length));
  check('第一名名次', first?.rank === 1, String(first?.rank));
  check('书名', first?.title === '神宠供应商', first?.title ?? '');
  check('平台书籍 id', first?.platformBookId === '1050460263', first?.platformBookId ?? '');
  check('作者名', first?.authorName === '轻泉流响', first?.authorName ?? '');
  check('平台作者 id', first?.authorPlatformId === '400116550', first?.authorPlatformId ?? '');
  check('分类', (first?.categories.length ?? 0) > 0, JSON.stringify(first?.categories ?? []));
  check('状态', first?.status === 'serializing', first?.status ?? '');
  check('第二名名次', parsed.records[1]?.rank === 2, String(parsed.records[1]?.rank));
}

// 2) URL 形态：第 1 页不带后缀，第 2 页起带 -pageN/
{
  check('page1 无后缀', buildRankUrl(template, '2026-11', 1) === 'https://www.qidian.com/rank/yuepiao/year2026-month11-/', buildRankUrl(template, '2026-11', 1));
  check('page2 带后缀', buildRankUrl(template, '2026-11', 2) === 'https://www.qidian.com/rank/yuepiao/year2026-month11-page2/', buildRankUrl(template, '2026-11', 2));
  check('月份补零', buildRankUrl(template, '2026-06', 1).includes('month06'), buildRankUrl(template, '2026-06', 1));
}

// 2.5) 当前榜 URL 与无期号解析
{
  const currentTemplate = 'https://www.qidian.com/rank/hotsales/';
  check('当前榜 page1 无分页后缀', buildRankUrl(currentTemplate, null, 1) === 'https://www.qidian.com/rank/hotsales/', buildRankUrl(currentTemplate, null, 1));
  check('当前榜 page2 带 /page2/', buildRankUrl(currentTemplate, null, 2) === 'https://www.qidian.com/rank/hotsales/page2/', buildRankUrl(currentTemplate, null, 2));
  const parsed = parseRankPage(fixture, { periodKey: null, page: 1, verifyPeriodTitle: false });
  check('当前榜跳过月份标题自证但校验条目结构', parsed.records.length === 2, String(parsed.records.length));
}

// 3) 期号不符
{
  const wrong = fixture.replace('2026年11月', '2026年10月');
  const outcome = throwsWith(() => parseRankPage(wrong, { periodKey: '2026-11', page: 1 }), /期号不符/);
  check('期号不符被拦', outcome === 'ok', outcome);
}

// 4) 页内行号断号
{
  const broken = fixture.replace('data-rid="2"', 'data-rid="5"');
  const outcome = throwsWith(() => parseRankPage(broken, { periodKey: '2026-11', page: 1 }), /行号断号/);
  check('页内行号断号被拦', outcome === 'ok', outcome);
}

// 5) 第 1 页 0 条 / 非首页 0 条
{
  const emptied = fixture.replace(/<li data-rid="[\s\S]*$/u, '');
  const firstPage = throwsWith(() => parseRankPage(emptied, { periodKey: '2026-11', page: 1 }), /没有任何条目/);
  check('首页 0 条报错', firstPage === 'ok', firstPage);
  const secondPage = parseRankPage(emptied, { periodKey: '2026-11', page: 2 });
  check('非首页 0 条视为结束', secondPage.records.length === 0, String(secondPage.records.length));
}

// 6) 第 2 页：名次必须按 21 起推算
{
  const wrong = throwsWith(() => parseRankPage(fixture, { periodKey: '2026-11', page: 2 }), /名次不符/);
  check('第 2 页名次不符被拦', wrong === 'ok', wrong);

  const shifted = fixture.replace(/(class="rank-tag[^"]*">)\s*(\d+)/g, (_match, prefix: string, value: string) => prefix + String(Number(value) + 20));
  const parsed = parseRankPage(shifted, { periodKey: '2026-11', page: 2 });
  check('第 2 页按 rank-tag 得到 21/22', parsed.records[0]?.rank === 21 && parsed.records[1]?.rank === 22, JSON.stringify(parsed.records.map((record) => record.rank)));
}

// 7) 期号区间展开
{
  const crossing = expandPeriods('2026-12..2027-02');
  check('跨年区间', crossing.join(',') === '2026-12,2027-01,2027-02', crossing.join(','));
  const single = expandPeriods('2026-11');
  check('单期', single.length === 1 && single[0] === '2026-11', single.join(','));
  const reversed = throwsWith(() => expandPeriods('2026-11..2026-01'), /颠倒/);
  check('逆序区间被拒', reversed === 'ok', reversed);
  const badMonth = throwsWith(() => expandPeriods('2026-13'), /不合法/);
  check('2026-13 被拒', badMonth === 'ok', badMonth);
  const noPad = throwsWith(() => expandPeriods('2026-6'), /不合法/);
  check('2026-6 被拒', noPad === 'ok', noPad);
}

// 8) 浏览器候选全部不存在时报错并列出候选
{
  const outcome = throwsWith(() => resolveBrowser({}, () => false), /COLLECT_BROWSER_PATH[\s\S]*Chrome|候选路径/);
  check('浏览器缺失时报错', outcome === 'ok', outcome);
  const found = resolveBrowser({ COLLECT_BROWSER_PATH: 'X:/none.exe' }, (path) => path === 'X:/none.exe');
  check('环境变量优先', found === 'X:/none.exe', found);
}

// 9) fetchDom 参数拼装（注入 spawn，不启动真实浏览器）
{
  let seenArgs: string[] = [];
  const fakeSpawn: SpawnFn = async (_command, args) => {
    seenArgs = args;
    return { code: 0, stdout: '<html><title>ok</title></html>', stderr: '' };
  };
  await fetchDom('https://example.test/rank/', { browserPath: 'X:/none.exe', spawnFn: fakeSpawn });
  check('--dump-dom 在参数里', seenArgs.includes('--dump-dom'), seenArgs.join(' '));
  check('URL 在参数里', seenArgs.includes('https://example.test/rank/'), seenArgs.join(' '));
  check('headless 模式', seenArgs.includes('--headless=new'), seenArgs.join(' '));

  const failing: SpawnFn = async () => ({ code: 2, stdout: '', stderr: 'boom' });
  const outcome = await fetchDom('https://example.test/rank/', { browserPath: 'X:/none.exe', spawnFn: failing }).then(
    () => '',
    (error: Error) => (error.message.includes('退出码 2') ? 'ok' : error.message),
  );
  check('非零退出码报错', outcome === 'ok', outcome);

  const splitOutput = await spawnOnce(
    process.execPath,
    ['-e', "const b=Buffer.from('中');process.stdout.write(b.subarray(0,1));setTimeout(()=>process.stdout.write(b.subarray(1)),50);"],
    5000,
  );
  check(
    '跨 chunk 多字节字符完整解码',
    splitOutput.code === 0 && splitOutput.stdout === '中' && !splitOutput.stdout.includes('\uFFFD'),
    JSON.stringify(splitOutput),
  );
}

// 10) 结构错误类型
{
  check('PageStructureError 可识别', new PageStructureError('x').name === 'PageStructureError');
}

// 11) mergeCrawl 单元用例
{
  const rec = (over: Partial<RankRecord>): RankRecord => ({
    boardId: 'qidian-monthly-ticket',
    platformBookId: '1',
    bookId: null,
    platformTitle: '示例',
    platformAuthorId: '10000',
    platformAuthorName: '示例作者',
    platformCategory: [],
    platformStatus: 'serializing',
    periodType: 'month',
    periodKey: '2026-11',
    rank: 1,
    rankBucket: null,
    metricKey: null,
    metricValue: null,
    capturedAt: '2026-12-14T00:00:00Z',
    sourceKind: 'crawl',
    sourceUrl: null,
    ...over,
  });

  const empty = mergeCrawl({ existing: [], incoming: [rec({})], forceShrink: false });
  check('合并：空既有 → 写入', empty.kind === 'write', empty.kind);

  const same = mergeCrawl({
    existing: [rec({ capturedAt: '2026-01-01T00:00:00Z' })],
    incoming: [rec({ capturedAt: '2026-12-14T00:00:00Z' })],
    forceShrink: false,
  });
  check(
    '合并：内容一致 → unchanged 且保留旧时间戳',
    same.kind === 'unchanged' && (same.kind === 'unchanged' ? same.records[0]?.capturedAt : '') === '2026-01-01T00:00:00Z',
    same.kind,
  );

  const preserved = mergeCrawl({
    existing: [rec({ bookId: 'bound-book', capturedAt: '2026-01-01T00:00:00Z' })],
    incoming: [rec({ bookId: null })],
    forceShrink: false,
  });
  check(
    '合并：重抓保留既有 bookId',
    preserved.kind === 'unchanged' &&
      (preserved.kind === 'unchanged' ? preserved.records[0]?.bookId : null) === 'bound-book',
    preserved.kind,
  );

  const resolved = mergeCrawl({
    existing: [],
    incoming: [rec({ bookId: null })],
    forceShrink: false,
    bookIdResolver: () => 'owner-book',
  });
  check(
    '合并：无既有记录时按书目回填 bookId',
    resolved.kind === 'write' && resolved.records[0]?.bookId === 'owner-book',
    resolved.kind,
  );

  const fillBound = mergeCrawl({
    existing: [rec({ capturedAt: '2026-01-01T00:00:00Z' })],
    incoming: [rec({ capturedAt: '2026-12-14T00:00:00Z' })],
    forceShrink: false,
    bookIdResolver: () => 'owner-book',
  });
  check(
    '合并：已有记录回填 bookId 触发写入',
    fillBound.kind === 'write' && fillBound.records[0]?.bookId === 'owner-book',
    fillBound.kind,
  );

  const drifts: Array<{ name: string; patch: Partial<RankRecord> }> = [
    { name: '平台作者 id', patch: { platformAuthorId: '99999' } },
    { name: '平台作者名', patch: { platformAuthorName: '新作者' } },
    { name: '平台分类', patch: { platformCategory: ['轻小说', '都市'] } },
    { name: '连载状态', patch: { platformStatus: 'completed' } },
  ];
  for (const drift of drifts) {
    const outcome = mergeCrawl({
      existing: [rec({ capturedAt: '2026-01-01T00:00:00Z' })],
      incoming: [rec({ capturedAt: '2026-12-14T00:00:00Z', ...drift.patch })],
      forceShrink: false,
    });
    check(`合并：${drift.name}漂移触发写入`, outcome.kind === 'write', outcome.kind);
  }

  const withApi = mergeCrawl({
    existing: [rec({ sourceKind: 'api', platformBookId: '9', rank: 9 })],
    incoming: [rec({})],
    forceShrink: false,
  });
  check(
    '合并：其他来源保留',
    withApi.kind === 'write' && withApi.records.some((item) => item.sourceKind === 'api'),
    withApi.kind,
  );

  const shrink = mergeCrawl({
    existing: [rec({ platformBookId: '1', rank: 1 }), rec({ platformBookId: '2', rank: 2 })],
    incoming: [rec({ platformBookId: '1', rank: 1 })],
    forceShrink: false,
  });
  check('合并：收缩被拒', shrink.kind === 'refused', shrink.kind);

  const forced = mergeCrawl({
    existing: [rec({ platformBookId: '1', rank: 1 }), rec({ platformBookId: '2', rank: 2 })],
    incoming: [rec({ platformBookId: '1', rank: 1 })],
    forceShrink: true,
  });
  check('合并：--force-shrink 放行', forced.kind === 'write', forced.kind);

  const rewritten = mergeCrawl({
    existing: [rec({ platformBookId: '1', rank: 1 })],
    incoming: [rec({ platformBookId: '2', rank: 1 })],
    forceShrink: false,
  });
  check('合并：名次换人被拒', rewritten.kind === 'refused', rewritten.kind);

  check('pagesNeeded(100,20)=5', pagesNeeded(100, 20) === 5, String(pagesNeeded(100, 20)));
  check('pagesNeeded(30,20)=2', pagesNeeded(30, 20) === 2, String(pagesNeeded(30, 20)));
  const tooMany = throwsWith(() => validateTop(501, 20, 25), /上限是 500/);
  check('--top 501 被拒', tooMany === 'ok', tooMany);
  const zero = throwsWith(() => validateTop(0, 20, 25), /正整数/);
  check('--top 0 被拒', zero === 'ok', zero);
}

// 12) collectBoard 全流程（假 fetch + 内存文件系统）
{
  const libRoot = 'C:/mem/library';
  const platformsDoc = JSON.stringify({
    platforms: [{ id: 'qidian', name: '起点中文网', chargeModel: 'paid', metricKeys: [], syncedAt: null, notes: null }],
    boards: [
      {
        id: 'qidian-monthly-ticket',
        platformId: 'qidian',
        name: '月票榜',
        boardKind: 'monthly_ticket',
        genderChannel: 'male',
        periodType: 'month',
        categoryScope: 'all',
        sourceUrlTemplate: 'https://www.qidian.com/rank/yuepiao/year{YYYY}-month{MM}-/',
        notes: null,
      },
      {
        id: 'qidian-sales',
        platformId: 'qidian',
        name: '畅销榜',
        boardKind: 'sales',
        genderChannel: 'male',
        periodType: 'rolling',
        categoryScope: 'all',
        sourceUrlTemplate: 'https://www.qidian.com/rank/hotsales/',
        notes: null,
      },
    ],
  });

  const makeWorld = (pages: string[]) => {
    const files = new Map<string, string>([[join(libRoot, 'platforms.json'), platformsDoc]]);
    const writes: string[] = [];
    let requests = 0;
    const deps: CollectDeps = {
      fetchPage: async () => {
        const html = pages[Math.min(requests, pages.length - 1)] ?? '';
        requests += 1;
        return html;
      },
      sleep: async () => {},
      readFile: (path) => files.get(path) ?? null,
      writeFile: (path, content) => {
        files.set(path, content);
        writes.push(path);
      },
      listBookFiles: () => [...files.keys()].filter((path) => path.startsWith(join(libRoot, 'books'))),
      now: () => '2026-12-14T00:00:00Z',
      log: () => {},
    };
    return { deps, files, writes, requests: () => requests };
  };

  const options = { boardId: 'qidian-monthly-ticket', periodSpec: '2026-11', top: 100, dryRun: false, forceShrink: false, libraryRoot: libRoot };
  const world = makeWorld([fixture]);
  const first = await collectBoard(options, world.deps);
  const target = join(libRoot, 'ranks', 'qidian-monthly-ticket-2026-11.json');
  const writtenRaw = world.files.get(target) ?? '';
  const written = JSON.parse(writtenRaw) as { records: RankRecord[] };

  check('全流程：写入一期', first.written.length === 1, JSON.stringify(first));
  check('全流程：记录数', written.records.length === 2, String(written.records.length));
  check(
    '全流程：逐期结果含状态与记录数',
    first.periods.length === 1 && first.periods[0]?.status === 'written' && first.periods[0]?.recordCount === 2,
    JSON.stringify(first.periods),
  );
  check('全流程：首页不足即停，只请求 1 页', world.requests() === 1, String(world.requests()));
  check(
    '全流程：capturedAt 期级常量',
    new Set(written.records.map((record) => record.capturedAt)).size === 1,
    JSON.stringify([...new Set(written.records.map((record) => record.capturedAt))]),
  );
  check('全流程：bookId 初始为 null', written.records.every((record) => record.bookId === null), '');
  check('全流程：metricValue 恒为 null', written.records.every((record) => record.metricValue === null), '');

  const writesBefore = world.writes.length;
  const second = await collectBoard({ ...options, periodSpec: '2026-11' }, world.deps);
  check('重跑：零写盘', world.writes.length === writesBefore && second.unchanged.length === 1, `${world.writes.length} vs ${writesBefore} / ${second.unchanged.length}`);
  check(
    '重跑：逐期结果为 unchanged',
    second.periods.length === 1 && second.periods[0]?.status === 'unchanged' && second.periods[0]?.recordCount === 2,
    JSON.stringify(second.periods),
  );

  const bookDoc = JSON.stringify(
    bookFileSchema.parse({
      book: {
        id: 'shen-chong',
        title: '神宠供应商',
        altTitles: [],
        platformId: 'qidian',
        platformBookId: '1050460263',
        platformCategory: [],
        platformTags: [],
        status: 'serializing',
        genderChannel: 'unknown',
        wordCount: null,
        publishStartYear: null,
        synopsis: null,
        importanceTier: 'untiered',
        includedReason: ['测试'],
        sourceKind: 'crawl',
        sourceUrl: null,
        createdAt: '2026-12-14',
        updatedAt: '2026-12-14',
        notes: null,
      },
      authors: [],
      novelSource: null,
      chapters: [],
      observations: [],
      evidences: [],
      metrics: [],
    }),
  );
  world.files.set(join(libRoot, 'books', 'shen-chong.json'), bookDoc);
  const bound = await collectBoard(options, world.deps);
  const boundRaw = world.files.get(target) ?? '';
  const boundRecords = (JSON.parse(boundRaw) as { records: RankRecord[] }).records;
  check(
    '全流程：有书目时回填 bookId',
    bound.written.length === 1 &&
      boundRecords.find((record) => record.platformBookId === '1050460263')?.bookId === 'shen-chong' &&
      boundRecords.filter((record) => record.platformBookId !== '1050460263').every((record) => record.bookId === null),
    JSON.stringify(boundRecords.map((record) => record.bookId)),
  );
  const writesAfterBind = world.writes.length;
  const boundAgain = await collectBoard(options, world.deps);
  check(
    '全流程：回填后重抓保留 bookId 且零写盘',
    boundAgain.unchanged.length === 1 && world.writes.length === writesAfterBind,
    `${boundAgain.unchanged.length} / ${world.writes.length} vs ${writesAfterBind}`,
  );

  const mixedWorld = makeWorld([fixture]);
  const mixedDoc = JSON.parse(boundRaw) as { boardId: string; periodKey: string; records: RankRecord[] };
  mixedDoc.records.push({
    ...(mixedDoc.records[0] as RankRecord),
    sourceKind: 'api',
    bookId: null,
    sourceUrl: null,
  });
  mixedWorld.files.set(target, JSON.stringify(mixedDoc));
  mixedWorld.files.set(join(libRoot, 'books', 'shen-chong.json'), bookDoc);
  const mixedResult = await collectBoard(options, mixedWorld.deps);
  const mixedRecords = (JSON.parse(mixedWorld.files.get(target) ?? '{}') as { records: RankRecord[] }).records;
  check(
    '全流程：采集写入同时回填既有其他来源空 bookId',
    mixedResult.written.length === 1 &&
      mixedRecords.find((record) => record.sourceKind === 'api')?.bookId === 'shen-chong',
    JSON.stringify(mixedRecords.map((record) => [record.sourceKind, record.bookId])),
  );

  const dryWorld = makeWorld([fixture]);
  const dry = await collectBoard({ ...options, dryRun: true }, dryWorld.deps);
  check('--dry-run：不写盘', dryWorld.writes.length === 0 && dry.written.length === 1, `${dryWorld.writes.length} / ${dry.written.length}`);

  const shrinkWorld = makeWorld([fixture.slice(0, fixture.indexOf('<li data-rid="2"')) + '</ul></div></div></div></body></html>']);
  shrinkWorld.files.set(target, writtenRaw);
  const shrunk = await collectBoard(options, shrinkWorld.deps);
  check('收缩：拒绝写盘', shrunk.refused.length === 1 && shrinkWorld.writes.length === 0, JSON.stringify(shrunk));
  check(
    '收缩：逐期结果标记 shrink-refusal 与原因',
    shrunk.periods.length === 1 &&
      shrunk.periods[0]?.status === 'refused' &&
      shrunk.periods[0]?.kind === 'shrink-refusal' &&
      (shrunk.periods[0]?.reasons.length ?? 0) > 0,
    JSON.stringify(shrunk.periods),
  );

  const forceWorld = makeWorld([fixture.slice(0, fixture.indexOf('<li data-rid="2"')) + '</ul></div></div></div></body></html>']);
  forceWorld.files.set(target, writtenRaw);
  const forced = await collectBoard({ ...options, forceShrink: true }, forceWorld.deps);
  check('收缩：--force-shrink 放行', forced.written.length === 1, JSON.stringify(forced));

  const badPeriod = await collectBoard({ ...options, periodSpec: '2026-13' }, makeWorld([fixture]).deps).then(
    () => '',
    (error: Error) => (error.message.includes('不合法') ? 'ok' : error.message),
  );
  check('全流程：非法期号被拒', badPeriod === 'ok', badPeriod);

  const unknownBoard = await collectBoard({ ...options, boardId: 'nope' }, makeWorld([fixture]).deps).then(
    () => '',
    (error: Error) => (error.message.includes('未知榜单') ? 'ok' : error.message),
  );
  check('全流程：未知榜单被拒', unknownBoard === 'ok', unknownBoard);
  check(
    '全流程：可采集榜由来源适配器与模板派生',
    isCollectibleBoard({
      id: 'qidian-sales',
      platformId: 'qidian',
      name: '畅销榜',
      boardKind: 'sales',
      genderChannel: 'male',
      periodType: 'rolling',
      categoryScope: 'all',
      sourceUrlTemplate: 'https://www.qidian.com/rank/hotsales/',
      notes: null,
    }) &&
      isCollectibleBoard({
      id: 'qidian-monthly-ticket',
      platformId: 'qidian',
      name: '月票榜',
      boardKind: 'monthly_ticket',
      genderChannel: 'male',
      periodType: 'month',
      categoryScope: 'all',
      sourceUrlTemplate: template,
      notes: null,
    }) &&
      !isCollectibleBoard({
        id: 'faloo-monthly-tickets',
        platformId: 'faloo',
        name: '月票榜',
        boardKind: 'monthly_ticket',
        genderChannel: 'both',
        periodType: 'month',
        categoryScope: 'all',
        sourceUrlTemplate: template,
        notes: null,
      }) &&
      !isCollectibleBoard({
        id: 'qidian-new-book',
        platformId: 'qidian',
        name: '签约新书榜',
        boardKind: 'new_book',
        genderChannel: 'male',
        periodType: 'week',
        categoryScope: 'all',
        sourceUrlTemplate: null,
        notes: null,
      }),
  );

  const currentWorld = makeWorld([fixture]);
  const current = await collectBoard({ ...options, boardId: 'qidian-sales', periodSpec: '' }, currentWorld.deps);
  const currentTarget = join(libRoot, 'ranks', 'qidian-sales-2026-12-14.json');
  const currentDoc = JSON.parse(currentWorld.files.get(currentTarget) ?? '{}') as {
    boardId?: string;
    periodKey?: string | null;
    snapshotDate?: string | null;
    records?: RankRecord[];
  };
  check(
    '全流程：当前榜按采集日期落快照且记录无期号',
    current.written.length === 1 &&
      current.periods[0]?.periodKey === '2026-12-14' &&
      currentDoc.boardId === 'qidian-sales' &&
      currentDoc.periodKey === null &&
      currentDoc.snapshotDate === '2026-12-14' &&
      currentDoc.records?.every((record) => record.periodType === 'unknown' && record.periodKey === null) === true &&
      currentDoc.records?.[0]?.sourceUrl?.startsWith('https://www.qidian.com/rank/hotsales/') === true,
    JSON.stringify({ current, currentDoc }),
  );

  const tooLong = await collectBoard({ ...options, periodSpec: '2025-01..2026-12' }, makeWorld([fixture]).deps).then(
    () => '',
    (error: Error) => (error.message.includes('最多 12 期') ? 'ok' : error.message),
  );
  check('全流程：区间超过 12 期被拒', tooLong === 'ok', tooLong);
}

// 12.5) DaoSearch 番茄总榜：客户端翻页、缓存、解析与 collectBoard 接入
{
  let capturedUrl = '';
  const nextUrl = 'https://daosearch.test/api/v1/fanqie/rankings/reading?channel=0&page=2';
  const fakeHttp: HttpGet = async (url) => {
    capturedUrl = url;
    return {
      status: 200,
      headers: { get: (name) => (name === 'etag' ? '"etag-1"' : null) },
      text: async () => JSON.stringify({ data: { entries: [{ position: 1 }], refreshed_at: '2026-12-19T04:00:00Z' }, page: { number: 1, next_url: nextUrl } }),
    };
  };
  const client = createDaoSearchClient(
    { baseUrl: 'https://daosearch.test/api/v1', apiKey: 'secret', userAgent: 'tool/1.0' },
    { httpGet: fakeHttp },
  );
  const pageOne = await client.getRankingPage('fanqie', { board: 'reading', channel: '0' });
  check(
    'DaoSearch 榜单客户端：首页 URL、page 与 etag',
    capturedUrl === 'https://daosearch.test/api/v1/fanqie/rankings/reading?channel=0' &&
      pageOne.page?.next_url === nextUrl &&
      pageOne.etag === '"etag-1"',
    JSON.stringify({ capturedUrl, page: pageOne.page, etag: pageOne.etag }),
  );
  await client.getRankingPage('fanqie', { board: 'reading', channel: '0', nextUrl });
  check('DaoSearch 榜单客户端：同源 next_url 翻页', capturedUrl === nextUrl, capturedUrl);
  const crossOrigin = await client
    .getRankingPage('fanqie', { board: 'reading', nextUrl: 'https://evil.test/api/v1/fanqie/rankings/reading?page=2' })
    .then(() => '', (error: Error) => error.message);
  check('DaoSearch 榜单客户端：拒绝跨源 next_url', /跨源|越界/.test(crossOrigin), crossOrigin);
  const outsideBase = await client
    .getRankingPage('fanqie', { board: 'reading', nextUrl: 'https://daosearch.test/other' })
    .then(() => '', (error: Error) => error.message);
  check('DaoSearch 榜单客户端：拒绝越界 next_url', /越界/.test(outsideBase), outsideBase);
}

{
  const cacheDir = 'C:/mem/.data/daosearch';
  const cachePath = join(cacheDir, 'fanqie-rankings-reading-0.json');
  const fanqieEntry = (position: number, id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    position,
    book: {
      source: 'fanqie',
      source_book_id: id,
      url: `https://daosearch.io/fanqie/book/${id}/slug`,
      title: { zh: `书${position}` },
      author: { zh: `作者${position}` },
      genre: { zh: '玄幻' },
      status: 'ongoing',
      ...overrides,
    },
  });
  const makeResponse = (entries: unknown[], next: string | null, etag: string | null = '"e1"'): DaoSearchRankingResponse => ({
    status: 200,
    etag,
    data: { entries, refreshed_at: '2026-12-19T04:00:00Z' },
    page: { next_url: next },
  });
  const entriesPage1 = Array.from({ length: 50 }, (_, index) => fanqieEntry(index + 1, String(1001 + index), index === 1 ? { author: { zh: '' }, genre: null, status: 'completed', url: '' } : {}));
  const entriesPage2 = Array.from({ length: 14 }, (_, index) => fanqieEntry(51 + index, String(1051 + index)));
  const cacheFiles = new Map<string, string>();
  const calls: Array<{ apiBoard: string; channel: string; nextUrl?: string; ifNoneMatch?: string }> = [];
  const fetcher: FanqieRankingPageFetcher = async (input) => {
    calls.push(input);
    if (input.nextUrl !== undefined) return makeResponse(entriesPage2, null, '"e2"');
    return makeResponse(entriesPage1, 'https://daosearch.test/api/v1/fanqie/rankings/reading?channel=0&page=2');
  };
  const first = await collectFanqieRankRecords({
    boardId: 'fanqie-reading',
    top: 100,
    capturedAt: '2026-12-19T04:00:00Z',
    nowIso: '2026-12-19T04:00:00Z',
    cacheDir,
    fetchPage: fetcher,
    readFile: (path) => cacheFiles.get(path) ?? null,
    writeFile: (path, content) => cacheFiles.set(path, content),
  });
  const records = first.records;
  check(
    '番茄榜单：分页聚合与字段映射',
    records.length === 64 &&
      records[0]?.boardId === 'fanqie-reading' &&
      records[0]?.platformBookId === '1001' &&
      records[0]?.platformTitle === '书1' &&
      records[0]?.platformAuthorId === null &&
      records[0]?.platformAuthorName === '作者1' &&
      JSON.stringify(records[0]?.platformCategory) === JSON.stringify(['玄幻']) &&
      records[0]?.platformStatus === 'serializing' &&
      records[0]?.periodType === 'unknown' &&
      records[0]?.periodKey === null &&
      records[0]?.rank === 1 &&
      records[0]?.rankBucket === null &&
      records[0]?.metricKey === null &&
      records[0]?.metricValue === null &&
      records[0]?.sourceKind === 'api' &&
      records[0]?.sourceUrl === 'https://daosearch.io/fanqie/book/1001/slug' &&
      records[0]?.capturedAt === '2026-12-19T04:00:00Z' &&
      records[1]?.platformAuthorName === null &&
      JSON.stringify(records[1]?.platformCategory) === JSON.stringify([]) &&
      records[1]?.platformStatus === 'completed' &&
      records[1]?.sourceUrl === null,
    JSON.stringify({ count: records.length, first: records[0], second: records[1] }),
  );
  check('番茄榜单：分页请求 2 次且写入缓存', calls.length === 2 && cacheFiles.has(cachePath), `${calls.length} / ${cacheFiles.has(cachePath)}`);
  const cached = await collectFanqieRankRecords({
    boardId: 'fanqie-reading', top: 100, capturedAt: '2026-12-19T04:29:00Z', nowIso: '2026-12-19T04:29:00Z', cacheDir,
    fetchPage: fetcher, readFile: (path) => cacheFiles.get(path) ?? null, writeFile: (path, content) => cacheFiles.set(path, content),
  });
  check('番茄榜单：30 分钟内命中缓存', cached.fromCache && cached.records.length === 64 && calls.length === 2, JSON.stringify({ fromCache: cached.fromCache, calls: calls.length }));
  const conditionalCapture: { input?: { ifNoneMatch?: string } } = {};
  const conditionalFetcher: FanqieRankingPageFetcher = async (input) => {
    conditionalCapture.input = input;
    return { status: 304, etag: '"e1"', data: null, page: null };
  };
  const refreshed = await collectFanqieRankRecords({
    boardId: 'fanqie-reading', top: 100, capturedAt: '2026-12-19T04:31:00Z', nowIso: '2026-12-19T04:31:00Z', cacheDir,
    fetchPage: conditionalFetcher, readFile: (path) => cacheFiles.get(path) ?? null, writeFile: (path, content) => cacheFiles.set(path, content),
  });
  check('番茄榜单：过期带 If-None-Match，304 沿用缓存', conditionalCapture.input?.ifNoneMatch === '"e1"' && refreshed.records.length === 64, JSON.stringify({ conditionalCapture, count: refreshed.records.length }));
  const noCache304 = await collectFanqieRankRecords({
    boardId: 'fanqie-reading', top: 100, capturedAt: '2026-12-19T04:00:00Z', nowIso: '2026-12-19T04:00:00Z', cacheDir: 'C:/mem/empty',
    fetchPage: conditionalFetcher, readFile: () => null, writeFile: () => {},
  }).then(() => '', (error: Error) => error.message);
  check('番茄榜单：无缓存 304 报错', /304/.test(noCache304), noCache304);
  const corruptFiles = new Map<string, string>([[cachePath, '{bad']]);
  let corruptCalls = 0;
  const corrupt = await collectFanqieRankRecords({
    boardId: 'fanqie-reading', top: 100, capturedAt: '2026-12-19T04:00:00Z', nowIso: '2026-12-19T04:00:00Z', cacheDir,
    fetchPage: async (input) => { corruptCalls += 1; return input.nextUrl === undefined ? makeResponse(entriesPage1.slice(0, 1), null) : makeResponse([], null); },
    readFile: (path) => corruptFiles.get(path) ?? null, writeFile: (path, content) => corruptFiles.set(path, content),
  });
  check('番茄榜单：缓存损坏回落重新抓取', corrupt.records.length === 1 && corruptCalls === 1, `${corrupt.records.length}/${corruptCalls}`);
  const sliced = await collectFanqieRankRecords({
    boardId: 'fanqie-reading', top: 10, capturedAt: '2026-12-19T04:00:00Z', nowIso: '2026-12-19T04:00:00Z', cacheDir: 'C:/mem/slice',
    fetchPage: fetcher, readFile: () => null, writeFile: () => {},
  });
  check('番茄榜单：top 截断且仍完整翻页', sliced.records.length === 10 && calls.length === 4, JSON.stringify({ count: sliced.records.length, calls: calls.length }));
}

{
  const cacheDir = 'C:/mem/.data/daosearch';
  const run = async (entries: unknown[], fetcher?: FanqieRankingPageFetcher) =>
    collectFanqieRankRecords({
      boardId: 'fanqie-reading', top: 100, capturedAt: '2026-12-19T04:00:00Z', nowIso: '2026-12-19T04:00:00Z', cacheDir,
      fetchPage: fetcher ?? (async () => ({ status: 200, etag: null, data: { entries }, page: { next_url: null } })),
      readFile: () => null,
      writeFile: () => {},
    });
  const validBook = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    position: 1,
    book: { source: 'fanqie', source_book_id: '1', title: { zh: '书' }, author: { zh: '作者' }, genre: { zh: '玄幻' }, status: 'ongoing', url: 'https://daosearch.io/fanqie/book/1/x', ...overrides },
  });
  const invalidCases: Array<[string, unknown[]]> = [
    ['非字符串 source_book_id', [validBook({ source_book_id: 123 })]],
    ['缺少书名', [validBook({ title: { zh: '  ' } })]],
    ['非正 position', [{ ...validBook(), position: 0 }]],
    ['重复 position', [validBook(), validBook({ source_book_id: '2' })]],
    ['重复 platformBookId', [validBook(), validBook()]],
    ['书名超长', [validBook({ title: { zh: '书'.repeat(121) } })]],
    ['作者超长', [validBook({ author: { zh: '作'.repeat(61) } })]],
    ['分类超长', [validBook({ genre: { zh: '类'.repeat(41) } })]],
    ['来源链接超长', [validBook({ url: `https://daosearch.io/${'x'.repeat(290)}` })]],
  ];
  for (const [name, entries] of invalidCases) {
    const message = await run(entries).then(() => '', (error: Error) => error.message);
    check(`番茄榜单校验：${name} 被拒`, message !== '', message);
  }
  const emptyPage = await run([]).then(() => '', (error: Error) => error.message);
  check('番茄榜单校验：首页 0 条被拒', /首页为空/.test(emptyPage), emptyPage);
  const secondPageFail = await run([], async (input) => {
    if (input.nextUrl !== undefined) throw new DaoSearchError('boom', 500);
    return { status: 200, etag: null, data: { entries: [validBook()] }, page: { next_url: 'https://daosearch.test/api/v1/fanqie/rankings/reading?channel=0&page=2' } };
  }).then(() => '', (error: Error) => error.message);
  check('番茄榜单校验：第二页失败不写盘并报错', /boom/.test(secondPageFail), secondPageFail);
  const emptySecond = await run([], async (input) =>
    input.nextUrl === undefined
      ? { status: 200, etag: null, data: { entries: [validBook()] }, page: { next_url: 'https://daosearch.test/api/v1/fanqie/rankings/reading?channel=0&page=2' } }
      : { status: 200, etag: null, data: { entries: [] }, page: { next_url: null } },
  ).then(() => '', (error: Error) => error.message);
  check('番茄榜单校验：后续页为空被拒', /后续页为空/.test(emptySecond), emptySecond);
  const loop = await run([], async () => ({
    status: 200,
    etag: null,
    data: { entries: [validBook()] },
    page: { next_url: 'https://daosearch.test/api/v1/fanqie/rankings/reading?channel=0&page=2' },
  })).then(() => '', (error: Error) => error.message);
  check('番茄榜单校验：翻页循环被拒', /循环/.test(loop), loop);
  let rateCalls = 0;
  const rate = await run([], async () => {
    rateCalls += 1;
    throw new DaoSearchError('限流', 429, 30);
  }).then(() => '', (error: Error) => (error instanceof DaoSearchError && error.retryAfterSeconds === 30 ? 'ok' : error.message));
  check('番茄榜单：429 不重试并保留 retryAfterSeconds', rate === 'ok' && rateCalls === 1, `${rate}/${rateCalls}`);
  let retryCalls = 0;
  const retried = await run([], async () => {
    retryCalls += 1;
    if (retryCalls === 1) throw new DaoSearchError('网络', 0);
    return { status: 200, etag: null, data: { entries: [validBook()] }, page: { next_url: null } };
  });
  check('番茄榜单：网络错误重试一次', retried.records.length === 1 && retryCalls === 2, `${retried.records.length}/${retryCalls}`);
}

{
  const rec = (over: Partial<RankRecord>): RankRecord => ({
    boardId: 'fanqie-reading', platformBookId: '1', bookId: null, platformTitle: '旧名', platformAuthorId: null,
    platformAuthorName: '作者', platformCategory: [], platformStatus: 'serializing', periodType: 'unknown', periodKey: null,
    rank: 1, rankBucket: null, metricKey: null, metricValue: null, capturedAt: '2026-12-19T00:00:00Z', sourceKind: 'api', sourceUrl: 'u', ...over,
  });
  const preserved = mergeRankSource({
    existing: [rec({}), rec({ sourceKind: 'manual', platformBookId: '2', rank: 2 })],
    incoming: [rec({})],
    sourceKind: 'api',
    forceShrink: false,
  });
  check('合并：api 重采保留 manual 并列记录', preserved.kind === 'unchanged' && preserved.records.some((item) => item.sourceKind === 'manual'), preserved.kind);
  const renamed = mergeRankSource({
    existing: [rec({})],
    incoming: [rec({ platformTitle: '新名' })],
    sourceKind: 'api',
    forceShrink: false,
  });
  check('合并：同快照键改名触发写入而非换算或收缩', renamed.kind === 'write' && renamed.removed === 0 && renamed.rewritten === 0 && renamed.records[0]?.platformTitle === '新名', JSON.stringify(renamed));
  const apiShrink = mergeRankSource({
    existing: [rec({}), rec({ platformBookId: '2', rank: 2 })],
    incoming: [rec({})],
    sourceKind: 'api',
    forceShrink: false,
  });
  check('合并：api 来源同样执行收缩保护', apiShrink.kind === 'refused', apiShrink.kind);
}

{
  const libRoot = 'C:/mem/fanqie-library';
  const cacheDir = 'C:/mem/fanqie-cache';
  const platformsDoc = JSON.stringify({
    platforms: [{ id: 'fanqie', name: '番茄小说', chargeModel: 'free', metricKeys: [], syncedAt: null, notes: null }],
    boards: [
      { id: 'fanqie-reading', platformId: 'fanqie', name: '阅读榜', boardKind: 'read_index', genderChannel: 'both', periodType: 'rolling', categoryScope: 'all', sourceUrlTemplate: null, notes: null },
      { id: 'fanqie-following', platformId: 'fanqie', name: '追更榜', boardKind: 'follow', genderChannel: 'both', periodType: 'rolling', categoryScope: 'all', sourceUrlTemplate: null, notes: null },
    ],
  });
  const entry = (position: number, id: string, title = `书${position}`): Record<string, unknown> => ({
    position,
    book: { source: 'fanqie', source_book_id: id, title: { zh: title }, author: { zh: `作者${position}` }, genre: { zh: '玄幻' }, status: 'ongoing', url: `https://daosearch.io/fanqie/book/${id}/slug` },
  });
  const makeWorld = (current: () => string, entries: () => unknown[], etag = '"e1"') => {
    const files = new Map<string, string>([[join(libRoot, 'platforms.json'), platformsDoc]]);
    const writes: string[] = [];
    let calls = 0;
    const deps: CollectDeps = {
      fetchFanqieRankingPage: async (input) => {
        calls += 1;
        const all = entries();
        if (input.nextUrl !== undefined) {
          return { status: 200, etag, data: { entries: all.slice(50) }, page: { next_url: null } };
        }
        return { status: 200, etag, data: { entries: all.slice(0, 50) }, page: { next_url: all.length > 50 ? 'https://daosearch.test/api/v1/fanqie/rankings/reading?channel=0&page=2' : null } };
      },
      cacheDir,
      sleep: async () => {},
      readFile: (path) => files.get(path) ?? null,
      writeFile: (path, content) => { files.set(path, content); writes.push(path); },
      listBookFiles: () => [...files.keys()].filter((path) => path.startsWith(join(libRoot, 'books'))),
      now: current,
      log: () => {},
    };
    return { deps, files, writes, calls: () => calls };
  };
  const entries64 = () => Array.from({ length: 64 }, (_, index) => entry(index + 1, String(2001 + index)));
  let now = '2026-12-19T04:00:00Z';
  let dataEntries = entries64();
  const world = makeWorld(() => now, () => dataEntries);
  const options = { boardId: 'fanqie-reading', periodSpec: '', top: 100, dryRun: false, forceShrink: false, libraryRoot: libRoot };
  const first = await collectBoard(options, world.deps);
  const target = join(libRoot, 'ranks', 'fanqie-reading-2026-12-19.json');
  const firstDoc = JSON.parse(world.files.get(target) ?? '{}') as { boardId?: string; periodKey?: string | null; snapshotDate?: string | null; records?: RankRecord[] };
  check(
    '番茄采集：collectBoard 写入当前快照且不使用浏览器',
    first.written.length === 1 && first.periods[0]?.recordCount === 64 &&
      firstDoc.boardId === 'fanqie-reading' && firstDoc.periodKey === null && firstDoc.snapshotDate === '2026-12-19' &&
      firstDoc.records?.length === 64 && firstDoc.records.every((record) => record.sourceKind === 'api' && record.periodType === 'unknown' && record.periodKey === null),
    JSON.stringify({ first, firstDoc: { boardId: firstDoc.boardId, periodKey: firstDoc.periodKey, snapshotDate: firstDoc.snapshotDate, count: firstDoc.records?.length } }),
  );
  const writesAfterFirst = world.writes.length;
  const second = await collectBoard(options, world.deps);
  check('番茄采集：同轮重采零 diff（命中缓存）', second.unchanged.length === 1 && world.writes.length === writesAfterFirst, `${second.unchanged.length}/${world.writes.length - writesAfterFirst}`);
  now = '2026-12-19T05:00:00Z';
  dataEntries = entries64().map((item, index) => (index === 0 ? entry(1, '2001', '改名后的书') : item));
  const renamed = await collectBoard(options, world.deps);
  const renamedRecords = (JSON.parse(world.files.get(target) ?? '{}') as { records: RankRecord[] }).records;
  check('番茄采集：同一快照键改名不触发收缩/换人', renamed.written.length === 1 && renamed.refused.length === 0 && renamedRecords[0]?.platformTitle === '改名后的书', JSON.stringify({ renamed, title: renamedRecords[0]?.platformTitle }));
  const pastDate = await collectBoard({ ...options, periodSpec: '2026-12-18' }, makeWorld(() => now, () => dataEntries).deps).then(() => '', (error: Error) => error.message);
  check('番茄采集：拒绝非今日快照日期', /只支持当前快照/.test(pastDate), pastDate);
  check(
    '番茄采集：可采集榜白名单',
    isCollectibleBoard({ id: 'fanqie-reading', platformId: 'fanqie', name: '阅读榜', boardKind: 'read_index', genderChannel: 'both', periodType: 'rolling', categoryScope: 'all', sourceUrlTemplate: null, notes: null }) &&
      !isCollectibleBoard({ id: 'fanqie-gifts', platformId: 'fanqie', name: '礼物榜', boardKind: 'unknown', genderChannel: 'both', periodType: 'rolling', categoryScope: 'all', sourceUrlTemplate: null, notes: null }) &&
      isFanqieRankBoardId('fanqie-completed'),
  );
  const missingClient = await collectBoard(options, { ...makeWorld(() => now, () => dataEntries).deps, fetchFanqieRankingPage: undefined }).then(() => '', (error: Error) => error.message);
  check('番茄采集：缺少 DaoSearch 客户端报错', /缺少 DaoSearch 客户端/.test(missingClient), missingClient);
  const actualPlatforms = platformsFileSchema.parse(JSON.parse(readFileSync(join(here, '..', '..', 'data', 'library', 'platforms.json'), 'utf8')));
  const fanqieBoards = actualPlatforms.boards.filter((board) => board.platformId === 'fanqie');
  check(
    '配置：番茄只保留四个总榜且统一 rolling',
    fanqieBoards.length === 4 &&
      ['fanqie-reading', 'fanqie-new-book', 'fanqie-following', 'fanqie-completed'].every((id) => fanqieBoards.some((board) => board.id === id)) &&
      fanqieBoards.every((board) => board.periodType === 'rolling' && board.sourceUrlTemplate === null),
    JSON.stringify(fanqieBoards.map((board) => [board.id, board.periodType, board.sourceUrlTemplate])),
  );
}

// 13) book-draft：从榜单快照生成书目草稿
{
  const libRoot = 'C:/mem/books';
  const platformsDoc = JSON.stringify({
    platforms: [
      { id: 'qidian', name: '起点中文网', chargeModel: 'paid', metricKeys: [], syncedAt: null, notes: null },
      { id: 'fanqie', name: '番茄小说', chargeModel: 'free', metricKeys: [], syncedAt: null, notes: null },
    ],
    boards: [
      {
        id: 'qidian-monthly-ticket',
        platformId: 'qidian',
        name: '月票榜',
        boardKind: 'monthly_ticket',
        genderChannel: 'male',
        periodType: 'month',
        categoryScope: 'all',
        sourceUrlTemplate: 'https://www.qidian.com/rank/yuepiao/year{YYYY}-month{MM}-/',
        notes: null,
      },
      {
        id: 'fanqie-reading',
        platformId: 'fanqie',
        name: '阅读榜',
        boardKind: 'read_index',
        genderChannel: 'both',
        periodType: 'rolling',
        categoryScope: 'all',
        sourceUrlTemplate: null,
        notes: null,
      },
    ],
  });

  const rankRec = (over: Partial<RankRecord>): RankRecord => ({
    boardId: 'qidian-monthly-ticket',
    platformBookId: '1050460263',
    bookId: null,
    platformTitle: '神宠供应商',
    platformAuthorId: '400116550',
    platformAuthorName: '轻泉流响',
    platformCategory: ['轻小说', '原生幻想'],
    platformStatus: 'serializing',
    periodType: 'month',
    periodKey: '2026-11',
    rank: 1,
    rankBucket: null,
    metricKey: null,
    metricValue: null,
    capturedAt: '2026-12-14T00:00:00Z',
    sourceKind: 'crawl',
    sourceUrl: null,
    ...over,
  });

  const rankDoc = (periodKey: string, records: RankRecord[]): string =>
    JSON.stringify({ boardId: 'qidian-monthly-ticket', periodKey, records });
  const rankDocAny = (input: { boardId: string; periodKey: string | null; snapshotDate?: string | null; records: RankRecord[] }): string =>
    JSON.stringify({ boardId: input.boardId, periodKey: input.periodKey, snapshotDate: input.snapshotDate ?? null, records: input.records });

  const makeWorld = (input: { ranks: Record<string, string>; authors?: string }) => {
    const files = new Map<string, string>([[join(libRoot, 'platforms.json'), platformsDoc]]);
    for (const [name, content] of Object.entries(input.ranks)) files.set(join(libRoot, 'ranks', name), content);
    if (input.authors !== undefined) files.set(join(libRoot, 'authors.json'), input.authors);
    const writes: string[] = [];
    const deps: BookDraftDeps = {
      listRankFiles: () => [...files.keys()].filter((path) => path.includes('ranks')),
      listBookFiles: () => [...files.keys()].filter((path) => path.startsWith(join(libRoot, 'books'))),
      readFile: (path) => files.get(path) ?? null,
      writeFile: (path, content) => {
        files.set(path, content);
        writes.push(path);
      },
      today: () => '2026-12-14',
      log: () => {},
    };
    return { deps, files, writes };
  };

  const twoPeriods = { '2026-10.json': rankDoc('2026-10', [rankRec({ periodKey: '2026-10', rank: 18 })]), '2026-11.json': rankDoc('2026-11', [rankRec({ rank: 1 })]) };

  {
    const world = makeWorld({ ranks: twoPeriods });
    const result = createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps);
    const bookRaw = world.files.get(join(libRoot, 'books', 'shen-chong.json')) ?? '';
    const book = JSON.parse(bookRaw) as { book: Record<string, unknown>; authors: Array<Record<string, unknown>> };
    check('草稿：写入书目', result.bookId === 'shen-chong', result.bookId);
    check('草稿：取最新一期', result.periodKey === '2026-11' && result.snapshotDate === null, `${result.periodKey ?? 'null'}/${result.snapshotDate ?? 'null'}`);
    check('草稿：sourceKind 取快照记录', book.book.sourceKind === 'crawl', String(book.book.sourceKind));
    check('草稿：平台书籍 id', book.book.platformBookId === '1050460263', String(book.book.platformBookId));
    check('草稿：分类来自快照', JSON.stringify(book.book.platformCategory) === JSON.stringify(['轻小说', '原生幻想']), JSON.stringify(book.book.platformCategory));
    check('草稿：状态来自快照', book.book.status === 'serializing', String(book.book.status));
    check('草稿：新建作者', result.status === 'created' && result.authorCreated && result.authorId === 'qidian-a400116550', result.authorId ?? '');
    check('草稿：作者写进 authors.json', world.files.get(join(libRoot, 'authors.json'))?.includes('轻泉流响') === true, '');
    const backfilled = [...world.files.entries()]
      .filter(([path]) => path.includes('ranks'))
      .every(([, content]) => {
        const doc = JSON.parse(content) as { records: RankRecord[] };
        return doc.records.every((record) => record.bookId === 'shen-chong');
      });
    check(
      '草稿：回填所有期榜单 bookId',
      backfilled && result.backfilledRankFiles.length === 2,
      JSON.stringify(result.backfilledRankFiles),
    );
  }

  {
    const world = makeWorld({ ranks: twoPeriods });
    const result = createBookFromRank(
      { platformId: 'qidian', platformBookId: '1050460263', slug: 'qidian-1050460263', libraryRoot: libRoot },
      world.deps,
    );
    check(
      '草稿：按平台书籍定位并取最新一期',
      result.bookId === 'qidian-1050460263' && result.periodKey === '2026-11' && result.platformBookId === '1050460263',
      JSON.stringify(result),
    );
  }

  {
    const world = makeWorld({ ranks: twoPeriods });
    const created = createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps);
    for (const [path, content] of [...world.files.entries()]) {
      if (!path.includes('ranks')) continue;
      const doc = JSON.parse(content) as { records: RankRecord[] };
      doc.records = doc.records.map((record) => ({ ...record, bookId: null }));
      world.files.set(path, JSON.stringify(doc));
    }
    const linkedOtherSlug = createBookFromRank({ title: '神宠供应商', slug: 'other-slug', libraryRoot: libRoot }, world.deps);
    const linkedSameSlug = createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps);
    const backfilled = [...world.files.entries()]
      .filter(([path]) => path.includes('ranks'))
      .every(([, content]) => {
        const doc = JSON.parse(content) as { records: RankRecord[] };
        return doc.records.every((record) => record.bookId === 'shen-chong');
      });
    check(
      '草稿：同平台书目已存在时返回已绑定并回填所有期',
      created.status === 'created' &&
        linkedOtherSlug.status === 'linked' &&
        linkedOtherSlug.bookId === 'shen-chong' &&
        linkedOtherSlug.authorId === null &&
        linkedOtherSlug.backfilledRankFiles.length === 2 &&
        linkedSameSlug.status === 'linked' &&
        linkedSameSlug.bookId === 'shen-chong' &&
        linkedSameSlug.backfilledRankFiles.length === 0 &&
        backfilled &&
        world.files.get(join(libRoot, 'books', 'other-slug.json')) === undefined,
      JSON.stringify(linkedOtherSlug),
    );
    let missingCode = '';
    try {
      createBookFromRank({ platformId: 'qidian', platformBookId: '9999', slug: 'nope', libraryRoot: libRoot }, world.deps);
    } catch (error) {
      missingCode = error instanceof BookDraftError ? error.code : 'unknown';
    }
    check('草稿：平台书籍不存在时报 not-found', missingCode === 'not-found', missingCode);
  }

  {
    const world = makeWorld({ ranks: twoPeriods });
    const missing = throwsWith(
      () => createBookFromRank({ title: '不存在的书', slug: 'nope', libraryRoot: libRoot }, world.deps),
      /没有书名/,
    );
    check('草稿：书名不存在时报错', missing === 'ok', missing);
  }

  {
    const world = makeWorld({
      ranks: { '2026-11.json': rankDoc('2026-11', [rankRec({ rank: 1 }), rankRec({ rank: 2, platformBookId: '999', platformTitle: '神宠供应商' })]) },
    });
    const dup = throwsWith(
      () => createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps),
      /命中了 2 本书/,
    );
    check('草稿：多条命中时报错', dup === 'ok', dup);
  }

  {
    const world = makeWorld({ ranks: twoPeriods });
    world.files.set(join(libRoot, 'books', 'shen-chong.json'), '{}');
    const exists = throwsWith(
      () => createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps),
      /已存在/,
    );
    check('草稿：已有书目不覆盖', exists === 'ok', exists);
  }

  {
    const authors = JSON.stringify([
      { id: 'qidian-a400116550', name: '轻泉流响', aliases: [], platformAuthorIds: { qidian: '400116550' }, notes: null },
    ]);
    const world = makeWorld({ ranks: twoPeriods, authors });
    const result = createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps);
    check('作者：按平台 id 命中复用', !result.authorCreated && result.authorId === 'qidian-a400116550', JSON.stringify(result));
    check('作者：未改动时不写 authors.json', world.writes.every((path) => !path.endsWith('authors.json')), JSON.stringify(world.writes));
  }

  {
    const authors = JSON.stringify([{ id: 'light-spring', name: '轻泉流响', aliases: [], platformAuthorIds: {}, notes: null }]);
    const world = makeWorld({ ranks: twoPeriods, authors });
    const result = createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps);
    const written = world.files.get(join(libRoot, 'authors.json')) ?? '';
    check('作者：同名回填平台 id', !result.authorCreated && result.authorId === 'light-spring' && written.includes('400116550'), `${result.authorId} / ${written}`);
  }

  {
    const authors = JSON.stringify([
      { id: 'qidian-a400116550', name: '别人的笔名', aliases: [], platformAuthorIds: { qidian: '400116550' }, notes: null },
    ]);
    const world = makeWorld({ ranks: twoPeriods, authors });
    const conflict = throwsWith(
      () => createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps),
      /已属于/,
    );
    check('作者：同 id 不同名报错', conflict === 'ok', conflict);
  }

  {
    const world = makeWorld({
      ranks: {
        '2026-11.json': rankDoc('2026-11', [
          rankRec({ sourceKind: 'crawl', platformAuthorName: '甲作者', platformAuthorId: '111' }),
          rankRec({ sourceKind: 'api', platformAuthorName: '乙作者', platformAuthorId: '222' }),
        ]),
      },
    });
    const result = createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps);
    check('选源：api 优先于 crawl', result.authorId === 'qidian-a222', result.authorId ?? '');
  }

  const fanqieRec = (over: Partial<RankRecord>): RankRecord =>
    rankRec({
      boardId: 'fanqie-reading',
      platformBookId: 'F1',
      platformTitle: '番茄书',
      platformAuthorId: null,
      platformAuthorName: '番茄作者',
      platformCategory: ['玄幻'],
      periodType: 'unknown',
      periodKey: null,
      sourceKind: 'api',
      ...over,
    });
  const rollingRanks = {
    'fanqie-reading-2026-12-18.json': rankDocAny({
      boardId: 'fanqie-reading', periodKey: null, snapshotDate: '2026-12-18',
      records: [fanqieRec({ platformTitle: '番茄旧书名' })],
    }),
    'fanqie-reading-2026-12-19.json': rankDocAny({
      boardId: 'fanqie-reading', periodKey: null, snapshotDate: '2026-12-19',
      records: [fanqieRec({ platformTitle: '番茄新书名' })],
    }),
  };

  {
    const world = makeWorld({ ranks: rollingRanks });
    const result = createBookFromRank({ platformId: 'fanqie', platformBookId: 'F1', slug: 'fanqie-f1', libraryRoot: libRoot }, world.deps);
    const book = JSON.parse(world.files.get(join(libRoot, 'books', 'fanqie-f1.json')) ?? '{}') as {
      book: Record<string, unknown>;
      authors: Array<Record<string, unknown>>;
    };
    check(
      '草稿：滚动榜 created 返回 periodKey=null 与 snapshotDate',
      result.status === 'created' && result.periodKey === null && result.snapshotDate === '2026-12-19' && result.bookId === 'fanqie-f1',
      JSON.stringify(result),
    );
    check('草稿：滚动榜取最新快照书名与记录来源', book.book.title === '番茄新书名' && book.book.sourceKind === 'api', JSON.stringify({ title: book.book.title, sourceKind: book.book.sourceKind }));
    check(
      '草稿：缺平台作者 ID 且名称未命中时作者待补',
      result.authorId === null && result.authorCreated === false && book.authors.length === 0 && String(book.book.notes).includes('作者待补') && !String(book.book.notes).includes('作者待补；'),
      JSON.stringify({ result, authors: book.authors, notes: book.book.notes }),
    );
    check('草稿：authors=[] 通过 schema', bookFileSchema.safeParse(book).success);
    const linked = createBookFromRank({ platformId: 'fanqie', platformBookId: 'F1', slug: 'fanqie-f1-linked', libraryRoot: libRoot }, world.deps);
    check(
      '草稿：滚动榜 linked 返回 periodKey=null 与 snapshotDate',
      linked.status === 'linked' && linked.periodKey === null && linked.snapshotDate === '2026-12-19' && linked.authorId === null,
      JSON.stringify(linked),
    );
  }

  {
    const authors = JSON.stringify([{ id: 'fanqie-author', name: '番茄作者', aliases: [], platformAuthorIds: {}, notes: null }]);
    const world = makeWorld({ ranks: rollingRanks, authors });
    const result = createBookFromRank({ platformId: 'fanqie', platformBookId: 'F1', slug: 'fanqie-f1', libraryRoot: libRoot }, world.deps);
    const book = JSON.parse(world.files.get(join(libRoot, 'books', 'fanqie-f1.json')) ?? '{}') as {
      book: Record<string, unknown>;
      authors: Array<Record<string, unknown>>;
    };
    check(
      '草稿：无平台作者 ID 但名称命中已有作者时正常绑定',
      result.authorId === 'fanqie-author' && !result.authorCreated && book.authors[0]?.authorId === 'fanqie-author' && !String(book.book.notes).includes('作者待补') && world.writes.every((path) => !path.endsWith('authors.json')),
      JSON.stringify({ result, authors: book.authors, writes: world.writes }),
    );
  }

  {
    const world = makeWorld({
      ranks: {
        'fanqie-reading-2026-12-19.json': rankDocAny({
          boardId: 'fanqie-reading', periodKey: null, snapshotDate: '2026-12-19',
          records: [fanqieRec({ platformAuthorName: null })],
        }),
      },
    });
    const result = createBookFromRank({ platformId: 'fanqie', platformBookId: 'F1', slug: 'fanqie-f1', libraryRoot: libRoot }, world.deps);
    const book = JSON.parse(world.files.get(join(libRoot, 'books', 'fanqie-f1.json')) ?? '{}') as {
      book: Record<string, unknown>;
      authors: Array<Record<string, unknown>>;
    };
    check(
      '草稿：作者名为空且无平台作者 ID 时作者待补',
      result.authorId === null && book.authors.length === 0 && String(book.book.notes).includes('作者待补'),
      JSON.stringify({ result, authors: book.authors, notes: book.book.notes }),
    );
  }

  {
    const world = makeWorld({
      ranks: {
        '2026-11.json': rankDoc('2026-11', [rankRec({ sourceKind: 'manual', platformAuthorId: '333', platformAuthorName: '手工作者' })]),
      },
    });
    const result = createBookFromRank({ title: '神宠供应商', slug: 'shen-chong', libraryRoot: libRoot }, world.deps);
    const book = JSON.parse(world.files.get(join(libRoot, 'books', 'shen-chong.json')) ?? '{}') as { book: Record<string, unknown> };
    check('草稿：manual 来源书目记录 sourceKind=manual', result.status === 'created' && book.book.sourceKind === 'manual', String(book.book.sourceKind));
  }

  {
    const parsedTitle = parseBookCliArgs(['--from-rank', '神宠供应商', '--slug', 'shen-chong']);
    const parsedPlatform = parseBookCliArgs(['--platform-id', 'fanqie', '--platform-book-id', '1001', '--slug', 'fanqie-1001']);
    check(
      'CLI：书名与平台键定位参数',
      parsedTitle.title === '神宠供应商' && parsedTitle.platformId === undefined && parsedPlatform.platformId === 'fanqie' && parsedPlatform.platformBookId === '1001' && parsedPlatform.title === undefined,
      JSON.stringify({ parsedTitle, parsedPlatform }),
    );
    const both = throwsWith(() => parseBookCliArgs(['--from-rank', '书', '--platform-id', 'fanqie', '--platform-book-id', '1', '--slug', 'x']), /不能同时使用/);
    const missingOne = throwsWith(() => parseBookCliArgs(['--platform-id', 'fanqie', '--slug', 'x']), /必须同时提供/);
    const missingAll = throwsWith(() => parseBookCliArgs(['--slug', 'x']), /缺少 --from-rank/);
    const missingSlug = throwsWith(() => parseBookCliArgs(['--from-rank', '书']), /缺少 --slug/);
    const emptyTitle = throwsWith(() => parseBookCliArgs(['--from-rank', '  ', '--slug', 'x']), /不能为空/);
    const emptyPlatform = throwsWith(() => parseBookCliArgs(['--platform-id', ' ', '--platform-book-id', '1', '--slug', 'x']), /必须同时提供/);
    check(
      'CLI：参数互斥与缺省校验',
      both === 'ok' && missingOne === 'ok' && missingAll === 'ok' && missingSlug === 'ok' && emptyTitle === 'ok' && emptyPlatform === 'ok',
      JSON.stringify({ both, missingOne, missingAll, missingSlug, emptyTitle, emptyPlatform }),
    );
  }
}


// 14) DaoSearch：环境解析、客户端与映射
{
  const parsedEnv = parseDotEnv(`# comment\nDAO_SEARCH_API_KEY="abc"\nexport DAO_SEARCH_USER_AGENT='my-tool/1.0'\nBAD LINE\nEMPTY=\n`);
  check('env：解析注释/引号/export', parsedEnv.DAO_SEARCH_API_KEY === 'abc' && parsedEnv.DAO_SEARCH_USER_AGENT === 'my-tool/1.0' && parsedEnv.EMPTY === '', JSON.stringify(parsedEnv));
  const config = resolveDaoSearchConfig({ env: {}, fileEnv: { DAO_SEARCH_API_KEY: 'k' } });
  check(
    'env：默认 Base 与 UA',
    config.baseUrl === 'https://daosearch.io/api/v1' && config.userAgent === 'webnovel-opening-research/0.1' && config.apiKey === 'k',
    JSON.stringify({ ...config, apiKey: '***' }),
  );
  const missingKey = throwsWith(() => resolveDaoSearchConfig({ env: {}, fileEnv: {} }), /DAO_SEARCH_API_KEY/);
  check('env：缺密钥报错', missingKey === 'ok', missingKey);

  const statusMap = [mapDaoSearchStatus('ongoing'), mapDaoSearchStatus('completed'), mapDaoSearchStatus('paused'), mapDaoSearchStatus(null)];
  check('status 映射', statusMap.join(',') === 'serializing,completed,unknown,', statusMap.join(','));
  const periods = [
    mapDaoSearchPeriod('month'),
    mapDaoSearchPeriod('week'),
    mapDaoSearchPeriod('current'),
    mapDaoSearchPeriod('all_time'),
    mapDaoSearchPeriod(null),
  ];
  check('period 映射', periods.join(',') === 'month,week,current,all_time,point_in_time', periods.join(','));
  const badPeriod = throwsWith(() => mapDaoSearchPeriod('day'), /未知 DaoSearch period/);
  check('period 未知值报错', badPeriod === 'ok', badPeriod);

  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  const fakeHttp: HttpGet = async (url, headers) => {
    capturedUrl = url;
    capturedHeaders = headers;
    return {
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify({ data: [{ id: 'qidian:1', status: 'found', book: { source: 'qidian', source_book_id: '1', url: 'u', refreshed_at: '2026-12-14T00:00:00Z' } }] }),
    };
  };
  const client = createDaoSearchClient({ baseUrl: 'https://daosearch.test/api/v1', apiKey: 'secret-token', userAgent: 'tool/1.0' }, { httpGet: fakeHttp });
  const batch = await client.getBooksBatch([{ source: 'qidian', id: '1' }]);
  check('client：批量 URL 与鉴权头', capturedUrl === 'https://daosearch.test/api/v1/books?ids=qidian:1' && capturedHeaders.Authorization === 'Bearer secret-token' && capturedHeaders['User-Agent'] === 'tool/1.0', `${capturedUrl} / ${JSON.stringify(capturedHeaders)}`);
  check('client：批量解析 found', batch.get('qidian:1')?.source_book_id === '1', String(batch.size));
}

// 15) /sources 合并与 24h 缓存
{
  const existing = platformsFileSchema.parse({
    platforms: [
      { id: 'qidian', name: '起点中文网', chargeModel: 'paid', metricKeys: [], syncedAt: null, notes: '保留备注' },
      { id: 'fanqie', name: '番茄小说', chargeModel: 'free', metricKeys: [], syncedAt: null, notes: null },
    ],
    boards: [
      {
        id: 'qidian-monthly-ticket',
        platformId: 'qidian',
        name: '月票榜',
        boardKind: 'monthly_ticket',
        genderChannel: 'male',
        periodType: 'month',
        categoryScope: 'all',
        sourceUrlTemplate: 'https://www.qidian.com/rank/yuepiao/year{YYYY}-month{MM}-/',
        notes: null,
      },
    ],
  });
  const sources: DaoSearchSourceData[] = [
    { source: 'qidian', name_zh: '起点中文网', metrics: [{ key: 'monthly_votes', period: 'month' }, { key: 'monthly_votes', period: 'month' }, { key: 'fans', period: 'all_time' }] },
    { source: 'fanqie', name_zh: '番茄小说', metrics: [{ key: 'reads', period: 'current' }, { key: 'score', period: null }] },
    { source: 'jjwxc', label: 'JJWXC', name_zh: '晋江文学城', metrics: [{ key: 'favorites', period: 'all_time' }] },
  ];
  const merged = mergePlatformsFromSources({ existing, sources, syncedAt: '2026-12-15T00:00:00Z' });
  const qidian = merged.platforms.find((p) => p.id === 'qidian');
  const jjwxc = merged.platforms.find((p) => p.id === 'jjwxc');
  check('sources：metricKeys 去重并保留原字段', qidian?.metricKeys.join(',') === 'monthly_votes,fans' && qidian?.notes === '保留备注' && qidian?.syncedAt === '2026-12-15T00:00:00Z', JSON.stringify(qidian));
  check('sources：新增平台默认 chargeModel unknown', jjwxc?.chargeModel === 'unknown' && jjwxc?.metricKeys[0] === 'favorites', JSON.stringify(jjwxc));
  check('sources：boards 保留', merged.boards.length === 1 && merged.boards[0]?.id === 'qidian-monthly-ticket', String(merged.boards.length));

  const cachePath = 'C:/mem/.data/daosearch/sources.json';
  const libRoot = 'C:/mem/library';
  const makeSourcesWorld = () => {
    const files = new Map<string, string>([[join(libRoot, 'platforms.json'), JSON.stringify(existing)]]);
    let calls = 0;
    let lastHeaders: Record<string, string> = {};
    const deps: SourcesSyncDeps = {
      libraryRoot: libRoot,
      cachePath,
      config: { baseUrl: 'https://daosearch.test/api/v1', apiKey: 'k', userAgent: 'tool/1.0' },
      readFile: (path) => files.get(path) ?? null,
      writeFile: (path, content) => { files.set(path, content); },
      httpGet: async (_url, headers) => {
        calls += 1;
        lastHeaders = headers;
        return {
          status: 200,
          headers: { get: (name) => (name.toLowerCase() === 'etag' ? '"etag-1"' : null) },
          text: async () => JSON.stringify({ data: sources }),
        };
      },
      now: () => '2026-12-15T00:00:00Z',
      log: () => {},
    };
    return { deps, files, calls: () => calls, lastHeaders: () => lastHeaders };
  };
  const world = makeSourcesWorld();
  const first = await runSourcesSync(world.deps);
  check('sources 同步：首次拉取并写 platforms 与缓存', first.written && !first.fromCache && world.calls() === 1 && world.files.has(cachePath) && world.files.get(join(libRoot, 'platforms.json'))?.includes('jjwxc') === true, JSON.stringify(first));
  const second = await runSourcesSync({
    ...world.deps,
    now: () => '2026-12-15T01:00:00Z',
  });
  check('sources 同步：24h 内命中缓存不再请求', second.fromCache && world.calls() === 1 && !second.written, JSON.stringify(second));
  let staleHeaders: Record<string, string> = {};
  const stale = await runSourcesSync({
    ...world.deps,
    now: () => '2026-12-16T02:00:00Z',
    httpGet: async (_url, headers) => {
      staleHeaders = headers;
      return { status: 304, headers: { get: () => null }, text: async () => '' };
    },
  });
  check('sources 同步：过期带 If-None-Match，304 沿用缓存', staleHeaders['If-None-Match'] === '"etag-1"' && stale.platformCount === 3, JSON.stringify(staleHeaders));
}

// 16) 官方页解析：起点作者 ID / 番茄 page.authorId
{
  const qidianHtml = `<!doctype html><html><head>
<meta property="og:novel:book_name" content="神宠供应商">
<meta property="og:novel:author" content="轻泉流响">
<meta property="og:novel:author_link" content="https://my.qidian.com/author/400116550/">
<meta property="og:novel:status" content="连载">
<meta property="og:novel:category" content="原生幻想">
<meta property="og:description" content="官方简介">
<meta property="og:url" content="https://www.qidian.com/book/1050460263/">
<script type="application/ld+json">{"@type":"Book","datePublished":"2026-08-31T10:07:50+08:00"}</script>
</head><body><p class="count"><em>110.18万</em><cite>字</cite></p></body></html>`;
  const qidianMeta = parseOfficialBookMeta('qidian', qidianHtml);
  check(
    '起点官方页解析',
    qidianMeta.title === '神宠供应商' && qidianMeta.authorName === '轻泉流响' && qidianMeta.authorPlatformId === '400116550' && qidianMeta.status === 'serializing' && qidianMeta.wordCount === 1101800 && qidianMeta.publishStartYear === 2026,
    JSON.stringify(qidianMeta),
  );
  const fanqieHtml = `<html><body><script>(function(){ window.__INITIAL_STATE__={"page":{"author":"杀虫队队员","authorId":"66292947550","bookName":"十日终焉"},"originalAuthors":"[{\\"AuthorId\\":6914903776998462727,\\"AuthorName\\":\\"杀虫队队员\\"}]"};})();</script></body></html>`;
  const fanqieMeta = parseOfficialBookMeta('fanqie', fanqieHtml);
  check(
    '番茄官方页只用 page.authorId',
    fanqieMeta.title === '十日终焉' && fanqieMeta.authorName === '杀虫队队员' && fanqieMeta.authorPlatformId === '66292947550',
    JSON.stringify(fanqieMeta),
  );
}

// 17) 作者归属四步与冲突
{
  const baseAuthor = (over: Partial<Author>): Author => ({ id: 'a1', name: '轻泉流响', aliases: [], platformAuthorIds: {}, notes: null, ...over });
  const byId = matchAuthor({ authors: [baseAuthor({ platformAuthorIds: { qidian: '400116550' } })], platformId: 'qidian', platformAuthorId: '400116550', name: '轻泉流响' });
  check('作者：platformAuthorIds 命中', !byId.created && !byId.changed && byId.author.id === 'a1', JSON.stringify(byId));
  const byName = matchAuthor({ authors: [baseAuthor({ id: 'light-spring' })], platformId: 'qidian', platformAuthorId: '400116550', name: '轻泉流响' });
  check('作者：同名回填平台 ID', !byName.created && byName.changed && byName.author.platformAuthorIds.qidian === '400116550', JSON.stringify(byName));
  const createdAuthors: Author[] = [];
  const created = matchAuthor({ authors: createdAuthors, platformId: 'qidian', platformAuthorId: '400116550', name: '轻泉流响' });
  check('作者：新建 {platformId}-a{platformAuthorId}', created.created && created.author.id === 'qidian-a400116550' && createdAuthors.length === 1, JSON.stringify(created));
  const noId = throwsWith(() => matchAuthor({ authors: [], platformId: 'qidian', platformAuthorId: null, name: '新作者' }), /缺少平台作者 id/);
  check('作者：无 ID 不自动新建', noId === 'ok', noId);
  const conflict = throwsWith(
    () => matchAuthor({ authors: [baseAuthor({ platformAuthorIds: { qidian: '400116550' } })], platformId: 'qidian', platformAuthorId: '400116550', name: '别人的笔名' }),
    /已属于/,
  );
  check('作者：同 ID 不同名报错', conflict === 'ok', conflict);
}

// 18) enrichBook：元数据、metric 映射、标题保留与作者归属
{
  const sampleBook = (): BookFile => bookFileSchema.parse({
    book: {
      id: 'shen-chong',
      title: '旧书名',
      altTitles: ['旧别名'],
      platformId: 'qidian',
      platformBookId: '1050460263',
      platformCategory: [],
      platformTags: [],
      status: 'unknown',
      genderChannel: 'unknown',
      wordCount: null,
      publishStartYear: null,
      synopsis: null,
      importanceTier: 'untiered',
      includedReason: ['测试'],
      sourceKind: 'crawl',
      sourceUrl: null,
      createdAt: '2026-12-14',
      updatedAt: '2026-12-14',
      notes: null,
    },
    authors: [{ authorId: 'qidian-a400116550', role: 'author', order: 1 }],
    novelSource: null,
    chapters: [],
    observations: [],
    evidences: [],
    metrics: [
      { metricKey: 'legacy_manual', value: 1, unit: null, period: 'point_in_time', observedAt: '2026-12-14T00:00:00Z', sourceKind: 'manual', sourceUrl: null },
    ],
  });
  const sampleAuthors: Author[] = [
    { id: 'qidian-a400116550', name: '轻泉流响', aliases: [], platformAuthorIds: { qidian: '400116550' }, notes: null },
  ];
  const apiBook: DaoSearchBookData = {
    source: 'qidian',
    source_book_id: '1050460263',
    url: 'https://daosearch.io/qidian/book/1050460263/divine-pet-supplier',
    source_url: 'https://www.qidian.com/book/1050460263/',
    title: { zh: '新书名' },
    author: { zh: '轻泉流响' },
    synopsis_zh: '长'.repeat(250),
    genre: { zh: '轻小说' },
    subgenre: { zh: '原生幻想' },
    tags: [{ zh: '御兽流' }, { zh: '轻松' }],
    facets: [{ key: 'audience', value: 'male' }],
    status: 'ongoing',
    word_count: 1089486,
    chapter_count: 317,
    latest_chapter: '第六十八章：镜月大鳄！',
    refreshed_at: '2026-12-14T09:15:05Z',
    released: { date: '2026-08-31' },
    metrics: [
      { key: 'monthly_votes', value: 30898, period: 'month' },
      { key: 'recommendation_votes', value: 425902, period: 'all_time' },
      { key: 'reads', value: 100, period: 'current' },
      { key: 'weekly', value: 5, period: 'week' },
      { key: 'score', value: 9.1, period: null },
    ],
    other_names: ['旧别名', '别名二'],
  };
  const official = parseOfficialBookMeta('qidian', `<meta property="og:novel:book_name" content="神宠供应商"><meta property="og:novel:author" content="轻泉流响"><meta property="og:novel:author_link" content="https://my.qidian.com/author/400116550/">`);
  const result = enrichBook({ bookFile: sampleBook(), authors: sampleAuthors, apiBook, official, today: '2026-12-15' });
  const book = result.bookFile.book;
  check('enrich：不覆盖已有书名并补 altTitles', book.title === '旧书名' && book.altTitles.includes('新书名') && book.altTitles.includes('神宠供应商') && book.altTitles.includes('别名二'), JSON.stringify(book.altTitles));
  check('enrich：状态/分类/标签/受众/字数/年份', book.status === 'serializing' && JSON.stringify(book.platformCategory) === JSON.stringify(['轻小说', '原生幻想']) && JSON.stringify(book.platformTags) === JSON.stringify(['御兽流', '轻松']) && book.genderChannel === 'male' && book.wordCount === 1089486 && book.publishStartYear === 2026, JSON.stringify(book));
  check('enrich：简介截断 200 字', book.synopsis?.length === 200, String(book.synopsis?.length));
  check('enrich：归因链接设为 DaoSearch url', book.sourceKind === 'api' && book.sourceUrl === apiBook.url, String(book.sourceUrl));
  const metrics = result.bookFile.metrics;
  const byKey = (key: string) => metrics.find((m) => m.metricKey === key);
  check('enrich：metrics 映射与保留手工指标', metrics.length === 6 && metrics.filter((m) => m.sourceKind === 'manual').length === 1 && byKey('monthly_votes')?.period === 'month' && byKey('reads')?.period === 'current' && byKey('weekly')?.period === 'week' && byKey('score')?.period === 'point_in_time', JSON.stringify(metrics));
  check('enrich：metric observedAt/sourceUrl', byKey('monthly_votes')?.observedAt === '2026-12-14T09:15:05Z' && byKey('monthly_votes')?.sourceUrl === apiBook.url, JSON.stringify(byKey('monthly_votes')));
  check('enrich：作者不变、标题冲突记 warning', !result.authorsChanged && result.warnings.some((w) => w.includes('标题不一致')), JSON.stringify(result.warnings));
  const again = enrichBook({ bookFile: result.bookFile, authors: result.authors, apiBook, official, today: '2026-12-15' });
  check('enrich：重跑幂等', !again.bookChanged && !again.authorsChanged, `${again.bookChanged}/${again.authorsChanged}`);
  const objectNamesBook = structuredClone(apiBook);
  objectNamesBook.other_names = [
    { name: '旧曾用名', name_translated: null, kind: 'alias', last_seen_at: null },
    { name: null, name_translated: 'Corpse Retriever', kind: 'english', last_seen_at: '2026-11-06T08:22:20Z' },
  ];
  const withObjectNames = enrichBook({ bookFile: sampleBook(), authors: sampleAuthors, apiBook: objectNamesBook, official, today: '2026-12-15' });
  check(
    'enrich：other_names 对象数组兼容',
    withObjectNames.bookFile.book.altTitles.includes('旧曾用名') && withObjectNames.bookFile.book.altTitles.includes('Corpse Retriever'),
    JSON.stringify(withObjectNames.bookFile.book.altTitles),
  );

  const wrongAuthor = parseOfficialBookMeta('qidian', `<meta property="og:novel:author" content="别的作者"><meta property="og:novel:author_link" content="https://my.qidian.com/author/400116550/">`);
  const authorConflict = throwsWith(
    () => enrichBook({ bookFile: sampleBook(), authors: sampleAuthors, apiBook, official: wrongAuthor, today: '2026-12-15' }),
    /作者名冲突/,
  );
  check('enrich：来源作者名冲突报错', authorConflict === 'ok', authorConflict);
  const wrongBook = structuredClone(apiBook);
  wrongBook.source_book_id = '999';
  const mismatch = throwsWith(
    () => enrichBook({ bookFile: sampleBook(), authors: sampleAuthors, apiBook: wrongBook, official: null, today: '2026-12-15' }),
    /不一致/,
  );
  check('enrich：平台书 id 不符报错', mismatch === 'ok', mismatch);

  const files = new Map<string, string>();
  const bookPath = join('C:/mem/enrich', 'books', 'shen-chong.json');
  const authorsPath = join('C:/mem/enrich', 'authors.json');
  files.set(bookPath, JSON.stringify(sampleBook()));
  files.set(authorsPath, JSON.stringify(sampleAuthors));
  let writes = 0;
  const outcome = await runEnrich({
    libraryRoot: 'C:/mem/enrich',
    slug: 'shen-chong',
    readFile: (path) => files.get(path) ?? null,
    writeFile: (path, content) => { files.set(path, content); writes += 1; },
    fetchBook: async () => apiBook,
    fetchOfficial: async () => '<meta property="og:novel:author" content="轻泉流响"><meta property="og:novel:author_link" content="https://my.qidian.com/author/400116550/">',
    today: () => '2026-12-15',
    log: () => {},
  });
  const writtenBook = JSON.parse(files.get(bookPath) ?? '{}') as { book?: { title?: string; sourceUrl?: string } };
  check('runEnrich：写盘并保留已有书名', outcome.changed && writes === 1 && writtenBook.book?.title === '旧书名' && writtenBook.book?.sourceUrl === apiBook.url, `${writes} ${JSON.stringify(outcome)}`);
  const secondOutcome = await runEnrich({
    libraryRoot: 'C:/mem/enrich',
    slug: 'shen-chong',
    readFile: (path) => files.get(path) ?? null,
    writeFile: (path, content) => { files.set(path, content); writes += 1; },
    fetchBook: async () => apiBook,
    fetchOfficial: async () => '<meta property="og:novel:author" content="轻泉流响"><meta property="og:novel:author_link" content="https://my.qidian.com/author/400116550/">',
    today: () => '2026-12-15',
    log: () => {},
  });
  check('runEnrich：二次运行不写盘', !secondOutcome.changed && writes === 1, `${writes} ${JSON.stringify(secondOutcome)}`);
}

{
  const events: string[] = [];
  let clicked = false;
  let submitted = false;
  const form = {
    querySelector: () => ({ click: () => { clicked = true; } }),
    requestSubmit: () => { submitted = true; },
    submit: () => { submitted = true; },
  };
  const input = {
    name: 'searchkey',
    value: '',
    form,
    dispatchEvent: (event: { type: string }) => {
      events.push(event.type);
      return true;
    },
  };
  const sandbox = {
    document: { querySelectorAll: () => [input] },
    window: { HTMLInputElement: { prototype: {} } },
    Event: class {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    },
    setTimeout: (callback: () => void) => { callback(); },
  };
  const result = runInNewContext(buildSearchFormScript('searchkey', '捞尸人'), sandbox) as { ok?: boolean; mode?: string };
  check(
    'searchForm：脚本填写输入并点击搜索按钮',
    result.ok === true && result.mode === 'button' && input.value === '捞尸人' && clicked && !submitted && events.join('|') === 'input|change',
    JSON.stringify({ result, input, events, clicked, submitted }),
  );
  const missing = runInNewContext(buildSearchFormScript('searchkey', '不存在'), { ...sandbox, document: { querySelectorAll: () => [] } }) as { ok?: boolean; reason?: string };
  check('searchForm：找不到输入框返回可读原因', missing.ok === false && missing.reason === '未找到搜索输入框', JSON.stringify(missing));
}

{
  const bindingRecord = (over: Partial<RankRecord>): RankRecord => ({
    boardId: 'qidian-monthly-ticket',
    platformBookId: '1',
    bookId: null,
    platformTitle: '示例书',
    platformAuthorId: null,
    platformAuthorName: '作者',
    platformCategory: [],
    platformStatus: 'serializing',
    periodType: 'month',
    periodKey: '2026-11',
    rank: 1,
    rankBucket: null,
    metricKey: null,
    metricValue: null,
    capturedAt: '2026-12-14T00:00:00Z',
    sourceKind: 'crawl',
    sourceUrl: null,
    ...over,
  });
  const makeFile = (records: RankRecord[], boardId = 'qidian-monthly-ticket') => ({
    path: `C:/mem/bind/ranks/${boardId}-2026-11.json`,
    data: { boardId, periodKey: '2026-11', snapshotDate: null, records },
  });
  const boardPlatforms = new Map([['qidian-monthly-ticket', 'qidian']]);
  const books = [
    { id: 'book-1', platformId: 'qidian', platformBookId: '1' },
    { id: 'book-2', platformId: 'qidian', platformBookId: '2' },
    { id: 'dup-a', platformId: 'qidian', platformBookId: '3' },
    { id: 'dup-b', platformId: 'qidian', platformBookId: '3' },
  ];
  const file = makeFile([
    bindingRecord({ platformBookId: '1', bookId: null }),
    bindingRecord({ platformBookId: '2', bookId: 'existing-owner', rank: 2 }),
    bindingRecord({ platformBookId: '3', bookId: null, rank: 3 }),
    bindingRecord({ platformBookId: '4', bookId: null, rank: 4 }),
  ]);
  const plan = bindRankFiles({ files: [file], books, boardPlatformById: boardPlatforms });
  const nextRecords = plan.ok ? (plan.writes[0]?.data.records ?? []) : [];
  check(
    '绑定：只补空、不覆盖非空、重复书目与无主记录跳过',
    plan.ok &&
      plan.boundCount === 1 &&
      plan.unboundCount === 0 &&
      plan.writes.length === 1 &&
      nextRecords[0]?.bookId === 'book-1' &&
      nextRecords[1]?.bookId === 'existing-owner' &&
      nextRecords[2]?.bookId === null &&
      nextRecords[3]?.bookId === null &&
      plan.conflicts.length === 1,
    JSON.stringify(plan),
  );
  if (plan.ok && plan.writes[0]) {
    const second = bindRankFiles({
      files: [{ path: plan.writes[0].path, data: plan.writes[0].data }],
      books,
      boardPlatformById: boardPlatforms,
    });
    check('绑定：重复执行零写盘', second.ok && second.writes.length === 0 && second.boundCount === 0 && second.unboundCount === 0, JSON.stringify(second));
  }

  const keyChangeFile = makeFile([
    bindingRecord({ platformBookId: 'old', bookId: 'book-1', rank: 1 }),
    bindingRecord({ platformBookId: 'old', bookId: 'other-book', rank: 2 }),
    bindingRecord({ platformBookId: 'new', bookId: null, rank: 3 }),
    bindingRecord({ platformBookId: 'new', bookId: null, rank: 4, boardId: 'other-board' }),
  ]);
  const cleared = bindRankFiles({
    files: [keyChangeFile],
    books: [{ id: 'book-1', platformId: 'qidian', platformBookId: 'new' }],
    boardPlatformById: new Map([
      ['qidian-monthly-ticket', 'qidian'],
      ['other-board', 'fanqie'],
    ]),
    clear: { bookId: 'book-1', oldKeys: [{ platformId: 'qidian', platformBookId: 'old' }] },
  });
  const clearedRecords = cleared.ok ? (cleared.writes[0]?.data.records ?? []) : [];
  check(
    '绑定：换键只清旧键且指向本书的绑定，再按新键回填',
    cleared.ok &&
      cleared.unboundCount === 1 &&
      cleared.boundCount === 1 &&
      clearedRecords[0]?.bookId === null &&
      clearedRecords[1]?.bookId === 'other-book' &&
      clearedRecords[2]?.bookId === 'book-1' &&
      clearedRecords[3]?.bookId === null,
    JSON.stringify(cleared),
  );

  const invalidFile = makeFile([bindingRecord({ platformBookId: '1', bookId: null, rank: null, rankBucket: null })]);
  const invalid = bindRankFiles({ files: [invalidFile], books: [{ id: 'book-1', platformId: 'qidian', platformBookId: '1' }], boardPlatformById: boardPlatforms });
  check('绑定：校验失败返回错误且不产出写入', !invalid.ok && /不符合 schema/.test(invalid.error), JSON.stringify(invalid));
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
