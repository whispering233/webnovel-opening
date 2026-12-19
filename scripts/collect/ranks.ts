import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fetchDomWithRetry, resolveBrowser } from './browser.ts';
import { writeFileAtomic } from './file-io.ts';
import { COLLECT } from './config.ts';
import { collectBoard, type CollectDeps } from './collect.ts';
import { createDaoSearchClient, loadDotEnv, resolveDaoSearchConfig, type DaoSearchClient } from './daosearch.ts';
type CliArgs = {
  boardId: string;
  periodSpec: string;
  top: number;
  dryRun: boolean;
  forceShrink: boolean;
};

const parseArgs = (argv: string[]): CliArgs => {
  const get = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const boardId = get('--board');
  const periodSpec = get('--period') ?? '';
  if (!boardId) throw new Error('缺少 --board <boardId>');
  const topRaw = get('--top');
  const top = topRaw === undefined ? COLLECT.topN : Number(topRaw);
  return { boardId, periodSpec, top, dryRun: argv.includes('--dry-run'), forceShrink: argv.includes('--force-shrink') };
};

const main = async (): Promise<number> => {
  const args = parseArgs(process.argv.slice(2));
  const libraryRoot = resolve('data', 'library');
  const booksDir = join(libraryRoot, 'books');
  let browserPath: string | null = null;
  const getBrowserPath = (): string => {
    if (browserPath === null) browserPath = resolveBrowser();
    return browserPath;
  };
  let daoSearchClient: DaoSearchClient | null = null;
  const getDaoSearchClient = (): DaoSearchClient => {
    if (daoSearchClient !== null) return daoSearchClient;
    const config = resolveDaoSearchConfig({ fileEnv: loadDotEnv(), env: process.env });
    daoSearchClient = createDaoSearchClient(config);
    return daoSearchClient;
  };

  const deps: CollectDeps = {
    fetchPage: (url) => fetchDomWithRetry(url, { browserPath: getBrowserPath() }),
    fetchFanqieRankingPage: (input) =>
      getDaoSearchClient().getRankingPage('fanqie', {
        board: input.apiBoard,
        channel: input.channel,
        ...(input.nextUrl === undefined ? {} : { nextUrl: input.nextUrl }),
        ...(input.ifNoneMatch === undefined ? {} : { ifNoneMatch: input.ifNoneMatch }),
      }),
    cacheDir: resolve('.data', 'daosearch'),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    readFile: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null),
    writeFile: writeFileAtomic,
    listBookFiles: () =>
      existsSync(booksDir)
        ? readdirSync(booksDir)
            .filter((name) => name.endsWith('.json'))
            .map((name) => join(booksDir, name))
        : [],
    now: () => new Date().toISOString(),
    log: (message) => process.stdout.write(`${message}\n`),
  };

  const result = await collectBoard({ ...args, libraryRoot }, deps);
  process.stdout.write(
    `完成：写入 ${result.written.length} 期，一致 ${result.unchanged.length} 期，拒绝 ${result.refused.length} 期\n`,
  );
  return result.refused.length > 0 ? 1 : 0;
};

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  });
