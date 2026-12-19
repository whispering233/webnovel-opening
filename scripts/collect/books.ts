import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBookFromRank, type BookDraftDeps } from './book-draft.ts';

export type BookCliArgs = {
  title?: string;
  platformId?: string;
  platformBookId?: string;
  slug: string;
};

export const parseBookCliArgs = (argv: string[]): BookCliArgs => {
  const get = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const title = get('--from-rank');
  const platformId = get('--platform-id');
  const platformBookId = get('--platform-book-id');
  const slug = get('--slug');
  if (!slug) throw new Error('缺少 --slug <bookId>（不自动音译书名）');
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) throw new Error(`--slug 只能用小写字母、数字与连字符：${slug}`);
  const hasTitle = title !== undefined;
  const hasPlatform = platformId !== undefined || platformBookId !== undefined;
  if (hasTitle && hasPlatform) throw new Error('--from-rank 与 --platform-id/--platform-book-id 不能同时使用');
  if (hasTitle) {
    if (title.trim() === '') throw new Error('--from-rank 不能为空');
    return { title, slug };
  }
  if (!hasPlatform) throw new Error('缺少 --from-rank <书名> 或 --platform-id <id> --platform-book-id <平台书号>');
  if (!platformId || platformId.trim() === '' || !platformBookId || platformBookId.trim() === '') {
    throw new Error('--platform-id 与 --platform-book-id 必须同时提供且非空');
  }
  return { platformId: platformId.trim(), platformBookId: platformBookId.trim(), slug };
};

const parseArgs = parseBookCliArgs;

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

const invokedPath = process.argv[1];
if (invokedPath !== undefined && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  try {
    process.exit(main());
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }
}
