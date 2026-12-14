import { resolve } from 'node:path';
import { fetchDomWithRetry, resolveBrowser } from './browser.ts';
import { runEnrich, type EnrichDeps } from './book-enrich.ts';
import { createDaoSearchClient, loadDotEnv, resolveDaoSearchConfig } from './daosearch.ts';
import { readFileIfExists, writeFileAtomic } from './file-io.ts';
import { officialBookUrl } from './official-page.ts';

type CliArgs = { book: string };

const parseArgs = (argv: string[]): CliArgs => {
  const index = argv.indexOf('--book');
  const book = index >= 0 ? argv[index + 1] : undefined;
  if (!book) throw new Error('缺少 --book <bookId>');
  if (!/^[a-z0-9-]{1,40}$/u.test(book)) throw new Error(`--book 只能用小写字母、数字与连字符：${book}`);
  return { book };
};

const makeOfficialFetcher = (): EnrichDeps['fetchOfficial'] => {
  let browserPath: string | null = null;
  try {
    browserPath = resolveBrowser();
  } catch (error) {
    const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
    process.stderr.write(`[WARN] 未找到可用的无头浏览器，跳过官方页交叉校验：${message}\n`);
    return async () => null;
  }
  const resolvedBrowserPath = browserPath;
  return async (platformId, platformBookId) => {
    const url = officialBookUrl(platformId, platformBookId);
    if (url === null) return null;
    try {
      return await fetchDomWithRetry(url, { browserPath: resolvedBrowserPath });
    } catch (error) {
      process.stderr.write(`[WARN] 官方页抓取失败，跳过交叉校验：${error instanceof Error ? error.message : String(error)}\n`);
      return null;
    }
  };
};

const main = async (): Promise<number> => {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write('用法：pnpm data:enrich --book <bookId>\n用 DaoSearch /books 补齐书目元数据、指标与归因链接，并用官方书籍页交叉校验作者/元数据（不覆盖已有 book.title）。\n');
    return 0;
  }
  const { book } = parseArgs(args);
  const config = resolveDaoSearchConfig({ fileEnv: loadDotEnv(), env: process.env });
  const client = createDaoSearchClient(config);
  const deps: EnrichDeps = {
    libraryRoot: resolve('data', 'library'),
    slug: book,
    readFile: readFileIfExists,
    writeFile: writeFileAtomic,
    fetchBook: (source, id) => client.getBook(source, id).then((response) => response.data),
    fetchOfficial: makeOfficialFetcher(),
    today: () => new Date().toISOString().slice(0, 10),
    log: (message) => process.stdout.write(`${message}\n`),
  };
  const outcome = await runEnrich(deps);
  process.stdout.write(`完成：${outcome.bookId}（作者 ${outcome.authorId || '—'}）${outcome.changed ? '已更新' : '无变化'}\n`);
  return 0;
};

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
