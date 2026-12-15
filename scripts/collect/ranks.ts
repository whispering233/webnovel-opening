import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fetchDomWithRetry, resolveBrowser } from './browser.ts';
import { COLLECT } from './config.ts';
import { collectBoard, type CollectDeps } from './collect.ts';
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
  const periodSpec = get('--period');
  if (!boardId) throw new Error('缺少 --board <boardId>');
  if (!periodSpec) throw new Error('缺少 --period <YYYY-MM 或 YYYY-MM..YYYY-MM>');
  const topRaw = get('--top');
  const top = topRaw === undefined ? COLLECT.topN : Number(topRaw);
  return { boardId, periodSpec, top, dryRun: argv.includes('--dry-run'), forceShrink: argv.includes('--force-shrink') };
};

const main = async (): Promise<number> => {
  const args = parseArgs(process.argv.slice(2));
  const browserPath = resolveBrowser();
  const libraryRoot = resolve('data', 'library');
  const booksDir = join(libraryRoot, 'books');

  const deps: CollectDeps = {
    fetchPage: (url) => fetchDomWithRetry(url, { browserPath }),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    readFile: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null),
    writeFile: (path, content) => writeFileSync(path, content, 'utf8'),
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
