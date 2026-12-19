import { resolve } from 'node:path';
import { fetchBytesViaBrowser, fetchDom, resolveBrowser } from '../collect/browser.ts';
import { RAW_ENCODINGS, type RawEncoding } from '../raw/index.ts';
import { runManualImport, runWebDownload } from './book.ts';
import { makeCliDownloadFiles } from './cli-files.ts';
import { resolveDownloadSource, resolveDownloadSourceByUrl } from './sources.ts';

type CliArgs = {
  bookId: string;
  source: string | null;
  url: string | null;
  from: string | null;
  encoding: RawEncoding | null;
};

const USAGE =
  '用法：pnpm data:download --book <bookId> --url <bookUrl> [--source <sourceId>] [--encoding utf-8|gb18030|utf-16le]\n' +
  '      pnpm data:download --book <bookId> --from <local.txt> [--encoding utf-8|gb18030|utf-16le]\n' +
  '省略 --source 时按 URL 自动匹配来源适配器；提供 --source 时强制使用指定适配器。\n';

const parseEncoding = (value: string | undefined): RawEncoding | null => {
  if (value === undefined) return null;
  if (!RAW_ENCODINGS.includes(value as RawEncoding)) {
    throw new Error(`--encoding 只接受 ${RAW_ENCODINGS.join(' / ')}，收到：${value}`);
  }
  return value as RawEncoding;
};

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
  const encoding = parseEncoding(get('--encoding'));
  if (from !== null) {
    if (sourceRaw !== undefined && sourceRaw !== 'manual') throw new Error('--from 只能与 --source manual 同时使用');
    if (url !== null) throw new Error('--from 与 --url 不能同时使用');
    return { bookId, source: 'manual', url: null, from, encoding };
  }
  if (sourceRaw === 'manual') throw new Error('--source manual 只能与 --from 同时使用');
  if (url === null) throw new Error('缺少 --url <bookUrl>（或 --from <local.txt>）');
  if (sourceRaw !== undefined) resolveDownloadSource(sourceRaw);
  return { bookId, source: sourceRaw ?? null, url, from: null, encoding };
};

const main = async (): Promise<number> => {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  const args = parseArgs(argv);
  const files = makeCliDownloadFiles();
  if (args.source === 'manual' && args.from !== null) {
    const outcome = runManualImport({
      bookId: args.bookId,
      filePath: resolve(args.from),
      files,
      forcedEncoding: args.encoding,
    });
    process.stdout.write(
      `完成：${outcome.ok ? '已导入并清洗' : '失败'} ${outcome.rawPath}（${outcome.meta.status}：${outcome.meta.reason}）\n`,
    );
    return outcome.ok ? 0 : 1;
  }
  if (args.url === null) throw new Error('参数不完整');
  const adapter = args.source === null ? resolveDownloadSourceByUrl(args.url) : resolveDownloadSource(args.source);
  if (adapter === null) throw new Error('该链接不受支持');
  const browserPath = resolveBrowser();
  const outcome = await runWebDownload({
    bookId: args.bookId,
    source: adapter.id,
    sourceUrl: args.url,
    files,
    forcedEncoding: args.encoding,
    network: {
      fetchPage: (url) => fetchDom(url, { browserPath }),
      fetchBytes: (input) => fetchBytesViaBrowser({ ...input, browserPath }),
      sleep: (ms) =>
        new Promise((resolveSleep) => {
          setTimeout(resolveSleep, ms);
        }),
    },
    onProgress: (event) => {
      process.stdout.write(`[${event.phase}] ${event.message}\n`);
    },
  });
  process.stdout.write(
    `完成：${outcome.ok ? '已获取并清洗' : '失败'} ${outcome.rawPath}（${outcome.meta.status}：${outcome.meta.reason}）\n`,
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
