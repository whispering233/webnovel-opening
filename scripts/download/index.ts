import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fetchDom, resolveBrowser } from '../collect/browser.ts';
import { readFileIfExists, writeFileAtomic } from '../collect/file-io.ts';
import { runManualImport, runWebDownload, type DownloadFileDeps } from './book.ts';

type CliArgs = {
  bookId: string;
  source: 'qidian' | 'qishuxia' | 'manual' | null;
  url: string | null;
  from: string | null;
};

const USAGE =
  '用法：pnpm data:download --book <bookId> (--source qidian|qishuxia --url <bookUrl> | --from <local.txt>)\n' +
  '只抓取免费章节（起点仅免费卷内从第 1 章起逐章连续的无锁免费正文章；VIP/付费永不请求）。\n';

const parseArgs = (argv: string[]): CliArgs => {
  const get = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const bookId = get('--book');
  if (!bookId) throw new Error('缺少 --book <bookId>');
  if (!/^[a-z0-9-]{1,40}$/u.test(bookId)) throw new Error(`--book 只能用小写字母、数字与连字符：${bookId}`);
  const sourceRaw = get('--source');
  const from = get('--from') ?? null;
  const url = get('--url') ?? null;
  if (from !== null) {
    if (sourceRaw !== undefined && sourceRaw !== 'manual') throw new Error('--from 只能与 --source manual 同时使用');
    if (url !== null) throw new Error('--from 与 --url 不能同时使用');
    return { bookId, source: 'manual', url: null, from };
  }
  if (sourceRaw !== 'qidian' && sourceRaw !== 'qishuxia') {
    throw new Error('缺少 --source（qidian / qishuxia）或 --from <local.txt>');
  }
  if (url === null) throw new Error('缺少 --url <bookUrl>');
  return { bookId, source: sourceRaw, url, from: null };
};

const writeBytesAtomic = (path: string, bytes: Uint8Array): void => {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const temp = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(temp, bytes);
    renameSync(temp, path);
  } catch (error) {
    try {
      if (existsSync(temp)) unlinkSync(temp);
    } catch {
      // 清理临时文件失败不覆盖原始错误
    }
    throw error;
  }
};

const makeFiles = (): DownloadFileDeps => ({
  rawDir: resolve('data', 'raw-novel'),
  readText: readFileIfExists,
  readBytes: (path) => (existsSync(path) ? readFileSync(path) : null),
  writeTextAtomic: writeFileAtomic,
  writeBytesAtomic,
  now: () => new Date().toISOString(),
  log: (message) => process.stdout.write(`${message}\n`),
});

const main = async (): Promise<number> => {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  const args = parseArgs(argv);
  const files = makeFiles();
  if (args.source === 'manual' && args.from !== null) {
    const outcome = runManualImport({ bookId: args.bookId, filePath: resolve(args.from), files });
    process.stdout.write(
      `完成：${outcome.ok ? '已导入' : '失败'} ${outcome.rawPath}（${outcome.meta.status}：${outcome.meta.reason}）\n`,
    );
    return outcome.ok ? 0 : 1;
  }
  if ((args.source !== 'qidian' && args.source !== 'qishuxia') || args.url === null) throw new Error('参数不完整');
  const browserPath = resolveBrowser();
  const outcome = await runWebDownload({
    bookId: args.bookId,
    source: args.source,
    sourceUrl: args.url,
    files,
    fetcher: {
      fetchPage: (url) => fetchDom(url, { browserPath }),
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    },
  });
  process.stdout.write(
    `完成：${outcome.ok ? '已下载' : '失败'} ${outcome.rawPath}（${outcome.meta.status}：${outcome.meta.reason}）\n`,
  );
  return outcome.ok ? 0 : 1;
};

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
