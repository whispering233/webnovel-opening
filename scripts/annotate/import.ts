import { resolve } from 'node:path';
import { runImportFile } from './store.ts';

type CliArgs = { bookId: string; filePath: string; root: string };

const USAGE =
  '用法：pnpm data:annotate:import --book <bookId> --file <draft.json> [--root <dir>]\n' +
  '校验外部 agent CLI 等生成的标注草稿，只保存到 .data/annotation-drafts/（pending，不入库、不写事实源）。\n';

const parseArgs = (argv: string[]): CliArgs => {
  const get = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    if (index < 0) return undefined;
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} 缺少取值\n${USAGE}`);
    return value;
  };
  const unknown = argv.filter((token) => token.startsWith('--') && !['--book', '--file', '--root', '--help', '-h'].includes(token));
  if (unknown.length > 0) throw new Error(`未知参数：${unknown.join('、')}\n${USAGE}`);
  const bookId = get('--book');
  if (!bookId) throw new Error(`缺少 --book <bookId>\n${USAGE}`);
  if (!/^[a-z0-9-]{1,40}$/u.test(bookId)) throw new Error(`--book 只能用小写字母、数字与连字符：${bookId}`);
  const filePath = get('--file');
  if (!filePath) throw new Error(`缺少 --file <draft.json>\n${USAGE}`);
  const root = get('--root') ?? process.cwd();
  return { bookId, filePath, root };
};

const main = (): number => {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  const args = parseArgs(argv);
  const result = runImportFile({
    root: args.root,
    bookId: args.bookId,
    filePath: resolve(args.filePath),
  });
  if (result.ok) {
    process.stdout.write(
      `已导入草稿 ${result.draft.draftId}（pending，${result.draft.observations.length} 条观测）→ ${result.path}\n` +
        `未写入事实源（data/library/ 未修改），待人工确认。\n`,
    );
    return 0;
  }
  for (const issue of result.issues) {
    process.stderr.write(`- ${issue.path}: ${issue.message}\n`);
  }
  return result.exitCode;
};

try {
  process.exitCode = main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
