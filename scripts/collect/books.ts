import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createBookFromRank, type BookDraftDeps } from './book-draft.ts';

type CliArgs = {
  title: string;
  slug: string;
};

const parseArgs = (argv: string[]): CliArgs => {
  const get = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const title = get('--from-rank');
  const slug = get('--slug');
  if (!title) throw new Error('缺少 --from-rank <书名>');
  if (!slug) throw new Error('缺少 --slug <bookId>（不自动音译书名）');
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) throw new Error(`--slug 只能用小写字母、数字与连字符：${slug}`);
  return { title, slug };
};

const main = (): number => {
  const args = parseArgs(process.argv.slice(2));
  const libraryRoot = resolve('data', 'library');
  const ranksDir = join(libraryRoot, 'ranks');
  const booksDir = join(libraryRoot, 'books');

  const deps: BookDraftDeps = {
    listRankFiles: () =>
      existsSync(ranksDir)
        ? readdirSync(ranksDir)
            .filter((name) => name.endsWith('.json'))
            .map((name) => join(ranksDir, name))
        : [],
    listBookFiles: () =>
      existsSync(booksDir)
        ? readdirSync(booksDir)
            .filter((name) => name.endsWith('.json'))
            .map((name) => join(booksDir, name))
        : [],
    readFile: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null),
    writeFile: (path, content) => writeFileSync(path, content, 'utf8'),
    today: () => new Date().toISOString().slice(0, 10),
    log: (message) => process.stdout.write(`${message}\n`),
  };

  const result = createBookFromRank({ ...args, libraryRoot }, deps);
  if (result.status === 'linked') {
    process.stdout.write(`完成：已绑定已有书目 ${result.bookId}\n`);
  } else {
    process.stdout.write(`完成：${result.bookId}（作者 ${result.authorId ?? '—'}）\n`);
  }
  return 0;
};

try {
  process.exit(main());
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
}
