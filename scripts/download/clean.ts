import { RAW_ENCODINGS, type RawEncoding } from '../raw/index.ts';
import { runCleanFromSource } from './book.ts';
import { makeCliDownloadFiles } from './cli-files.ts';

type CliArgs = { bookId: string; encoding: RawEncoding | null };

const USAGE = '用法：pnpm data:clean --book <bookId> [--encoding utf-8|gb18030|utf-16le]\n用 data/raw-novel/{bookId}.source 重跑 raw 清洗并回写 .txt/meta。\n';

const parseArgs = (argv: string[]): CliArgs => {
  const get = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const bookId = get('--book');
  if (!bookId) throw new Error('缺少 --book <bookId>');
  if (!/^[a-z0-9-]{1,40}$/u.test(bookId)) throw new Error(`--book 只能用小写字母、数字与连字符：${bookId}`);
  const encodingRaw = get('--encoding');
  if (encodingRaw !== undefined && !RAW_ENCODINGS.includes(encodingRaw as RawEncoding)) {
    throw new Error(`--encoding 只接受 ${RAW_ENCODINGS.join(' / ')}，收到：${encodingRaw}`);
  }
  return { bookId, encoding: encodingRaw === undefined ? null : (encodingRaw as RawEncoding) };
};

const main = (): number => {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  const args = parseArgs(argv);
  const outcome = runCleanFromSource({
    bookId: args.bookId,
    files: makeCliDownloadFiles(),
    forcedEncoding: args.encoding,
  });
  process.stdout.write(
    `完成：${outcome.ok ? '已重新清洗' : '失败'} ${outcome.rawPath}${outcome.ok ? '' : `（${outcome.error ?? '未知原因'}）`}\n`,
  );
  return outcome.ok ? 0 : 1;
};

try {
  process.exitCode = main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
