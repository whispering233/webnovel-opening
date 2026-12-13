import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { resolveBrowser, fetchDom, type SpawnFn } from './browser.ts';
import { buildRankUrl, expandPeriods, PageStructureError, parseRankPage } from './qidian-rank.ts';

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

// 4) 名次断号
{
  const broken = fixture.replace('data-rid="2"', 'data-rid="5"');
  const outcome = throwsWith(() => parseRankPage(broken, { periodKey: '2026-11', page: 1 }), /名次断号/);
  check('名次断号被拦', outcome === 'ok', outcome);
}

// 5) 第 1 页 0 条 / 非首页 0 条
{
  const emptied = fixture.replace(/<li data-rid="[\s\S]*$/u, '');
  const firstPage = throwsWith(() => parseRankPage(emptied, { periodKey: '2026-11', page: 1 }), /没有任何条目/);
  check('首页 0 条报错', firstPage === 'ok', firstPage);
  const secondPage = parseRankPage(emptied, { periodKey: '2026-11', page: 2 });
  check('非首页 0 条视为结束', secondPage.records.length === 0, String(secondPage.records.length));
}

// 6) 第 2 页的名次期望值
{
  const outcome = throwsWith(() => parseRankPage(fixture, { periodKey: '2026-11', page: 2 }), /名次断号/);
  check('第 2 页期望 21 起', outcome === 'ok', outcome);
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

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
