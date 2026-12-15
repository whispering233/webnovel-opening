import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import {
  emptyMeta,
  emptyRange,
  readAcquisitionMeta,
  writeAcquisitionMeta,
  type AcquisitionMeta,
  type DownloadSource,
} from '../acquisition-meta.ts';
import { readFileIfExists, writeFileAtomic } from '../collect/file-io.ts';
import { bookFileSchema } from '../../packages/schema/src/index.ts';
import { parseArgs, USAGE } from './cli.ts';
import { DEFAULT_POLICY, formatSplitFailures, planSampleWrites, runSplit, type ChapterRecord, type SplitPolicy, type SplitReport } from './pipeline.ts';

const fail: (code: number, message: string) => never = (code, message) => {
  process.stderr.write(`${message}\n`);
  process.exit(code);
};

const loadBook = (bookPath: string): { data: ReturnType<typeof bookFileSchema.parse>; policy: SplitPolicy } => {
  if (!existsSync(bookPath)) {
    return fail(3, `书目文件不存在：${bookPath}\n请先录入书目（novel_source 块要写进已存在的书目文件），或用 --book-file 指定。`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(bookPath, 'utf8'));
  } catch (error) {
    return fail(2, `读取 ${bookPath} 失败：${(error as Error).message}`);
  }
  const parsed = bookFileSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(2, `${bookPath} 不符合 schema：${parsed.error.issues[0]?.path.join('.') ?? ''} ${parsed.error.issues[0]?.message ?? ''}`);
  }
  const policy = parsed.data.novelSource?.splitPolicy ?? DEFAULT_POLICY;
  return { data: parsed.data, policy };
};

const clearStaleChapters = (outDir: string): void => {
  if (!existsSync(outDir)) return;
  for (const entry of readdirSync(outDir)) {
    if (/^\d{2,}\.txt$/.test(entry)) unlinkSync(join(outDir, entry));
  }
};

const applyToBook = (
  book: ReturnType<typeof bookFileSchema.parse>,
  report: SplitReport,
  chapters: ChapterRecord[],
  acquiredFrom: string,
): { ok: true; data: unknown } | { ok: false; reason: string } => {
  const today = new Date().toISOString().slice(0, 10);
  book.novelSource = {
    acquiredFrom: book.novelSource?.acquiredFrom ?? acquiredFrom,
    acquiredAt: book.novelSource?.acquiredAt ?? today,
    rawFileName: report.rawFileName,
    rawSha256: report.rawSha256,
    encoding: report.encoding as 'utf-8' | 'gb18030' | 'utf-16le',
    chapterCount: report.counts.chapters,
    totalCharCount: report.chars.rawNonWhitespace,
    sampledChapterCount: report.counts.sampleChapters,
    sampledCharCount: report.sample.charCount,
    droppedLineCount: report.counts.droppedLines,
    splitRuleVersion: report.ruleVersion,
    splitPolicy: report.policy,
    notes: book.novelSource?.notes ?? null,
  };
  book.chapters = chapters.map((chapter) => ({
    index: chapter.index,
    title: chapter.title,
    charCount: chapter.charCount,
    charLength: chapter.charLength,
    cumulativeCharCount: chapter.cumulativeCharCount,
    sha256: chapter.sha256,
    fileName: chapter.fileName,
    droppedLines: chapter.droppedLines,
    metrics: chapter.metrics,
  }));
  const verified = bookFileSchema.safeParse(book);
  if (!verified.success) {
    return { ok: false, reason: `${verified.error.issues[0]?.path.join('.') ?? ''} ${verified.error.issues[0]?.message ?? ''}` };
  }
  return { ok: true, data: verified.data };
};

const inferSource = (book: ReturnType<typeof bookFileSchema.parse>, existing: AcquisitionMeta | null): DownloadSource => {
  if (existing) return existing.source;
  const acquired = book.novelSource?.acquiredFrom;
  if (acquired === 'qidian' || acquired === 'qishuxia' || acquired === 'manual') return acquired;
  return 'manual';
};

const splitMeta = (input: {
  book: ReturnType<typeof bookFileSchema.parse>;
  existing: AcquisitionMeta | null;
  report: SplitReport;
  status: 'qualified' | 'unqualified';
  reason: string;
  now: string;
}): AcquisitionMeta => {
  const { book, existing, report, status, reason, now } = input;
  const source = inferSource(book, existing);
  const base = existing ?? emptyMeta({ bookId: book.book.id, source, sourceUrl: null, fetchedAt: now, reason });
  const attempt = {
    at: now,
    action: 'split' as const,
    source,
    outcome: status === 'qualified' ? ('success' as const) : ('failed' as const),
    status,
    reason,
  };
  const range = existing
    ? existing.range
    : {
        ...emptyRange(),
        downloadedChapters: report.counts.chapters,
        downloadedCharCount: report.chars.rawNonWhitespace,
      };
  return {
    ...base,
    rawSha256: report.rawSha256,
    rawFileName: report.rawFileName,
    range,
    status,
    reason,
    attempts: [...(existing?.attempts ?? []), attempt],
  };
};

const writeSplitMeta = (metaPath: string, meta: AcquisitionMeta): void => {
  writeAcquisitionMeta(metaPath, meta, writeFileAtomic);
};

const statusLabel = (status: 'pass' | 'fail' | 'na'): string => {
  if (status === 'pass') return 'OK';
  if (status === 'na') return 'NA';
  return 'FAIL';
};

const main = (): void => {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(USAGE);
    return;
  }
  const bookId = args.book;
  if (bookId === null) fail(2, `缺少 --book <bookId>\n${USAGE}`);

  const rawPath = resolve(args.raw ?? join('data', 'raw-novel', `${bookId}.txt`));
  if (!existsSync(rawPath)) fail(2, `原始文本不存在：${rawPath}`);

  const bookPath = resolve(args.bookFile ?? join('data', 'library', 'books', `${bookId}.json`));
  const { data: book, policy } = loadBook(bookPath);
  const metaPath = join(dirname(rawPath), `${bookId}.meta.json`);
  const existingMeta = readAcquisitionMeta(metaPath, readFileIfExists);
  const now = new Date().toISOString();

  const outDir = resolve(args.out ?? join('data', 'preprocess-novel', bookId));
  const buffer = readFileSync(rawPath);
  const { report, files, chapters } = runSplit({
    buffer,
    rawFileName: basename(rawPath),
    policy,
    forcedEncoding: args.encoding,
  });

  mkdirSync(outDir, { recursive: true });
  writeFileAtomic(join(outDir, '_report.json'), `${JSON.stringify(report, null, 2)}\n`);

  const summary = [
    `书目 ${bookId} · 规则 ${report.ruleVersion}`,
    `编码 ${report.encoding}（${report.detectedBy}）· 原始 ${report.rawSha256.slice(0, 12)}`,
    `全书 ${report.counts.chapters} 章 ${report.chars.rawNonWhitespace} 字 · 样本 ${report.sample.chapterCount} 章 ${report.sample.charCount} 字 · 丢弃行 ${report.counts.droppedLines}`,
    `守恒：章节 ${report.chars.chapterNonWhitespace} + 丢弃 ${report.chars.droppedNonWhitespace} + 行内 ${report.chars.inlineRemovedNonWhitespace} vs 原文 ${report.chars.rawNonWhitespace}（误差 ${(report.chars.conservationError * 100).toFixed(3)}%）`,
    ...report.judgments.map((item) => `  [${statusLabel(item.status)}] ${item.label} = ${item.value}（阈值 ${item.threshold}）`),
    ...report.warnings.map((item) => `  [WARN] ${item}`),
    report.failures.length > 0 ? `判据失败 ${report.failures.length} 项` : '判据全部通过',
  ];
  process.stdout.write(`${summary.join('\n')}\n`);

  const plan = planSampleWrites(report, files);
  if (!plan.cleanStale) {
    const reason = `切章判据未通过：${formatSplitFailures(report).join('；')}`;
    writeSplitMeta(metaPath, splitMeta({ book, existing: existingMeta, report, status: 'unqualified', reason, now }));
    fail(1, '判据未通过，未写入样本与事实源（不提供绕过开关，_report.json 已落盘供诊断）。');
  }

  const applied = applyToBook(book, report, chapters, inferSource(book, existingMeta));
  if (!applied.ok) {
    const reason = `写回事实源校验失败：${applied.reason}`;
    writeSplitMeta(metaPath, splitMeta({ book, existing: existingMeta, report, status: 'unqualified', reason, now }));
    fail(2, `写回后将不符合 schema，已中止：${applied.reason}`);
  }

  clearStaleChapters(outDir);
  for (const file of plan.files) {
    writeFileAtomic(join(outDir, file.fileName), file.content);
  }
  writeFileAtomic(bookPath, `${JSON.stringify(applied.data, null, 2)}\n`);

  const reason = `样本合格（${report.sample.chapterCount} 章 / ${report.sample.charCount} 字），切章判据全部通过`;
  writeSplitMeta(metaPath, splitMeta({ book, existing: existingMeta, report, status: 'qualified', reason, now }));
  process.stdout.write(`已更新 ${bookPath}（novelSource + ${chapters.length} 条 book_chapter + metrics）\n`);
};

try {
  main();
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exit(2);
}
