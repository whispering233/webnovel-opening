import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { resolveBrowser, fetchDom, type SpawnFn } from './browser.ts';
import { buildRankUrl, expandPeriods, PageStructureError, parseRankPage } from './qidian-rank.ts';
import { mergeCrawl, pagesNeeded, validateTop } from './merge.ts';
import { collectBoard, type CollectDeps } from './collect.ts';
import type { RankRecord } from '../../packages/schema/src/index.ts';
import { createBookFromRank, type BookDraftDeps } from './book-draft.ts';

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

  const dryWorld = makeWorld([fixture]);
  const dry = await collectBoard({ ...options, dryRun: true }, dryWorld.deps);
  check('--dry-run：不写盘', dryWorld.writes.length === 0 && dry.written.length === 1, `${dryWorld.writes.length} / ${dry.written.length}`);

  const shrinkWorld = makeWorld([fixture.slice(0, fixture.indexOf('<li data-rid="2"')) + '</ul></div></div></div></body></html>']);
  shrinkWorld.files.set(target, writtenRaw);
  const shrunk = await collectBoard(options, shrinkWorld.deps);
  check('收缩：拒绝写盘', shrunk.refused.length === 1 && shrinkWorld.writes.length === 0, JSON.stringify(shrunk));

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

  const tooLong = await collectBoard({ ...options, periodSpec: '2025-01..2026-12' }, makeWorld([fixture]).deps).then(
    () => '',
    (error: Error) => (error.message.includes('最多 12 期') ? 'ok' : error.message),
  );
  check('全流程：区间超过 12 期被拒', tooLong === 'ok', tooLong);
}

// 13) book-draft：从榜单快照生成书目草稿
{
  const libRoot = 'C:/mem/books';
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

  const makeWorld = (input: { ranks: Record<string, string>; authors?: string }) => {
    const files = new Map<string, string>([[join(libRoot, 'platforms.json'), platformsDoc]]);
    for (const [name, content] of Object.entries(input.ranks)) files.set(join(libRoot, 'ranks', name), content);
    if (input.authors !== undefined) files.set(join(libRoot, 'authors.json'), input.authors);
    const writes: string[] = [];
    const deps: BookDraftDeps = {
      listRankFiles: () => [...files.keys()].filter((path) => path.includes('ranks')),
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
    check('草稿：取最新一期', result.periodKey === '2026-11', result.periodKey);
    check('草稿：平台书籍 id', book.book.platformBookId === '1050460263', String(book.book.platformBookId));
    check('草稿：分类来自快照', JSON.stringify(book.book.platformCategory) === JSON.stringify(['轻小说', '原生幻想']), JSON.stringify(book.book.platformCategory));
    check('草稿：状态来自快照', book.book.status === 'serializing', String(book.book.status));
    check('草稿：新建作者', result.authorCreated && result.authorId === 'qidian-a400116550', result.authorId);
    check('草稿：作者写进 authors.json', world.files.get(join(libRoot, 'authors.json'))?.includes('轻泉流响') === true, '');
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
    check('选源：api 优先于 crawl', result.authorId === 'qidian-a222', result.authorId);
  }
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
