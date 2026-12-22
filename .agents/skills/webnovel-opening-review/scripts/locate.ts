import { loadValidationContext } from '../../../../scripts/annotate/context.ts';
import { countNonWhitespace } from '../../../../scripts/split/text.ts';
import { isEntry, resolveRepoRoot, type ReviewIssue } from './shared.ts';

export type LocateMatch = { startChar: number; endChar: number; cumulativeChar: number };

export type LocateOutput = {
  bookId: string;
  chapter: number;
  sha256: string;
  quoteText: string;
  matches: LocateMatch[];
};

export type LocateResult =
  | { ok: true; exitCode: 0; output: LocateOutput; errors: [] }
  | { ok: false; exitCode: number; output?: LocateOutput; errors: ReviewIssue[] };

const fail = (exitCode: number, errors: ReviewIssue[], output?: LocateOutput): LocateResult =>
  output === undefined ? { ok: false, exitCode, errors } : { ok: false, exitCode, output, errors };

export const locateQuote = (input: {
  root: string;
  bookId: string;
  chapter: number;
  quote: string;
  occurrence?: number;
}): LocateResult => {
  if (!input.quote || input.quote.length === 0) {
    return fail(2, [{ path: 'quote', message: '引文不能为空' }]);
  }
  const loaded = loadValidationContext({ root: input.root, bookId: input.bookId });
  if (!loaded.ok) {
    return fail(
      loaded.exitCode,
      loaded.issues.map((issue) => ({ path: issue.path, message: issue.message, code: issue.code })),
    );
  }
  const { context } = loaded;
  const chapterEntry = context.bookFile.chapters.find((entry) => entry.index === input.chapter);
  if (!chapterEntry) {
    return fail(2, [{ path: 'chapter', message: `第 ${input.chapter} 章不存在于事实源` }]);
  }
  const chapterText = context.chapterTexts.get(input.chapter);
  if (chapterText === undefined) {
    return fail(3, [
      {
        path: `${input.chapter}.txt`,
        message: `缺少第 ${input.chapter} 章本机样本（${chapterEntry.fileName}）；请先完成切章`,
        code: 'missing-corpus',
      },
    ]);
  }
  let previousCumulative = 0;
  if (input.chapter > 1) {
    const previous = context.bookFile.chapters.find((entry) => entry.index === input.chapter - 1);
    if (!previous) {
      return fail(2, [{ path: 'chapter', message: `缺少第 ${input.chapter - 1} 章的累计字数` }]);
    }
    previousCumulative = previous.cumulativeCharCount;
  }
  const matches: LocateMatch[] = [];
  let searchFrom = 0;
  for (;;) {
    const start = chapterText.indexOf(input.quote, searchFrom);
    if (start < 0) break;
    matches.push({
      startChar: start,
      endChar: start + input.quote.length,
      cumulativeChar: previousCumulative + countNonWhitespace(chapterText.slice(0, start)),
    });
    searchFrom = start + 1;
  }
  const base: LocateOutput = {
    bookId: input.bookId,
    chapter: input.chapter,
    sha256: chapterEntry.sha256,
    quoteText: input.quote,
    matches,
  };
  if (matches.length === 0) {
    return fail(1, [{ path: 'quote', message: `未在第 ${input.chapter} 章找到指定引文` }], base);
  }
  if (input.occurrence !== undefined) {
    if (!Number.isInteger(input.occurrence) || input.occurrence < 1 || input.occurrence > matches.length) {
      return fail(
        1,
        [{ path: 'occurrence', message: `--occurrence 超出第 ${input.chapter} 章命中范围：共 ${matches.length} 处` }],
        base,
      );
    }
    const selected = matches[input.occurrence - 1]!;
    return { ok: true, exitCode: 0, output: { ...base, matches: [selected] }, errors: [] };
  }
  if (matches.length > 1) {
    return fail(
      1,
      [
        {
          path: 'quote',
          message: `第 ${input.chapter} 章命中 ${matches.length} 处引文，请用 --occurrence 指定第几处（1–${matches.length}）`,
        },
      ],
      base,
    );
  }
  return { ok: true, exitCode: 0, output: base, errors: [] };
};

const USAGE =
  '用法：node .agents/skills/webnovel-opening-review/scripts/locate.ts --book <bookId> --chapter <章号> --quote <精确引文> [--occurrence <第几处>]\n' +
  '从仓库根目录运行；只读在指定章正文中查找精确引文，返回章内偏移、累计坐标与章节指纹。\n' +
  '零命中和多命中都会非零退出（多命中在 JSON 中列出全部候选）；不猜偏移。\n';

const parseArgs = (
  argv: string[],
): { bookId: string; chapter: number; quote: string; occurrence?: number } => {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (!['--book', '--chapter', '--quote', '--occurrence'].includes(token)) {
      throw new Error(`未知参数：${token}\n${USAGE}`);
    }
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`${token} 缺少取值\n${USAGE}`);
    values.set(token, value);
    index += 1;
  }
  const bookId = values.get('--book');
  if (!bookId) throw new Error(`缺少 --book <bookId>\n${USAGE}`);
  if (!/^[a-z0-9-]{1,40}$/u.test(bookId)) throw new Error(`--book 只能用小写字母、数字与连字符：${bookId}`);
  const chapterText = values.get('--chapter');
  if (!chapterText) throw new Error(`缺少 --chapter <章号>\n${USAGE}`);
  if (!/^\d+$/u.test(chapterText) || Number(chapterText) < 1) {
    throw new Error(`--chapter 必须为正整数：${chapterText}`);
  }
  const quote = values.get('--quote');
  if (quote === undefined || quote.length === 0) throw new Error(`缺少 --quote <精确引文>\n${USAGE}`);
  const occurrenceText = values.get('--occurrence');
  let occurrence: number | undefined;
  if (occurrenceText !== undefined) {
    if (!/^\d+$/u.test(occurrenceText) || Number(occurrenceText) < 1) {
      throw new Error(`--occurrence 必须为正整数：${occurrenceText}`);
    }
    occurrence = Number(occurrenceText);
  }
  return { bookId, chapter: Number(chapterText), quote, occurrence };
};

const main = (): number => {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  const args = parseArgs(argv);
  const result = locateQuote({ root: resolveRepoRoot(), ...args });
  if (result.output !== undefined) {
    process.stdout.write(`${JSON.stringify(result.output, null, 2)}\n`);
  }
  for (const issue of result.errors) {
    process.stderr.write(`- ${issue.path}: ${issue.message}\n`);
  }
  return result.exitCode;
};

if (isEntry(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}
