import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { bookFileSchema, splitPolicySchema, type SplitPolicy } from '@webnovel/schema';
import {
  emptyMeta,
  emptyRange,
  readAcquisitionMeta,
  writeAcquisitionMeta,
  type AcquisitionMeta,
  type DownloadSource,
} from '../../../../scripts/acquisition-meta.ts';
import { DEFAULT_POLICY, planSampleWrites, runSplit, type ChapterRecord, type SplitReport } from '../../../../scripts/split/pipeline.ts';
import { formatPath, readTextIfExists, writeFileAtomic } from './io.ts';

export type SplitServiceIssue = { path: string; message: string };

export type SplitServiceResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; code: '1001' | '1002' | '1003' | '1004'; issues?: SplitServiceIssue[]; hint?: string };

const shapeReport = (report: SplitReport): Record<string, unknown> => ({
  candidates: report.candidates.map((candidate) => ({
    lineNo: candidate.lineNumber,
    raw: candidate.raw,
    normalized: candidate.normalized,
    confidence: candidate.confidence,
    reasonCode: candidate.reasonCode,
    accepted: candidate.accepted,
  })),
  metrics: {
    ruleVersion: report.ruleVersion,
    rawFileName: report.rawFileName,
    rawSha256: report.rawSha256,
    encoding: report.encoding,
    detectedBy: report.detectedBy,
    counts: report.counts,
    chars: report.chars,
    chapterStats: report.chapterStats,
    sample: report.sample,
    sampleQualified: report.sample.qualified,
    judgments: report.judgments,
    volumes: report.volumes,
    policy: report.policy,
    warnings: report.warnings,
  },
  failures: report.failures,
  ruleVersion: report.ruleVersion,
  sampleQualified: report.sample.qualified,
  policy: report.policy,
  warnings: report.warnings,
});

export const readSplitReportFile = (root: string, bookId: string): { ok: true; data: Record<string, unknown> } | { ok: false; code: '1003' | '1004'; issues: SplitServiceIssue[]; hint?: string } => {
  const dir = join(root, 'data', 'preprocess-novel', bookId);
  const reportPath = join(dir, '_report.json');
  if (!existsSync(reportPath)) {
    return {
      ok: false,
      code: '1003',
      issues: [{ path: reportPath, message: '切章报告不存在' }],
      hint: `先上传原文并运行 pnpm data:split --book ${bookId}`,
    };
  }
  try {
    const parsed = JSON.parse(readFileSync(reportPath, 'utf8')) as SplitReport;
    return { ok: true, data: shapeReport(parsed) };
  } catch (error) {
    return {
      ok: false,
      code: '1004',
      issues: [{ path: reportPath, message: `切章报告解析失败：${(error as Error).message}` }],
    };
  }
};

const parseBody = (body: unknown): { ok: true; dropLeadingLines: number | null; dryRun: boolean } | { ok: false; issues: SplitServiceIssue[] } => {
  if (body === undefined || body === null) return { ok: true, dropLeadingLines: null, dryRun: false };
  if (typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, issues: [{ path: 'body', message: '请求体必须是对象' }] };
  }
  const record = body as Record<string, unknown>;
  const issues: SplitServiceIssue[] = [];
  for (const key of Object.keys(record)) {
    if (key !== 'dropLeadingLines' && key !== 'dryRun') issues.push({ path: key, message: `未知参数：${key}` });
  }
  if (record.dropLeadingLines !== undefined && (typeof record.dropLeadingLines !== 'number' || !Number.isInteger(record.dropLeadingLines) || record.dropLeadingLines < 0)) {
    issues.push({ path: 'dropLeadingLines', message: 'dropLeadingLines 必须是非负整数' });
  }
  if (record.dryRun !== undefined && typeof record.dryRun !== 'boolean') {
    issues.push({ path: 'dryRun', message: 'dryRun 必须是布尔值' });
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    dropLeadingLines: (record.dropLeadingLines as number | undefined) ?? null,
    dryRun: record.dryRun === true,
  };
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
    const issue = verified.error.issues[0];
    return {
      ok: false,
      reason: `${formatPath(issue?.path.filter((segment): segment is string | number => typeof segment === 'string' || typeof segment === 'number') ?? [])} ${issue?.message ?? 'schema 校验失败'}`,
    };
  }
  return { ok: true, data: verified.data };
};

const clearStaleChapters = (outDir: string): void => {
  if (!existsSync(outDir)) return;
  for (const entry of readdirSync(outDir)) {
    if (/^\d{2,}\.txt$/.test(entry)) unlinkSync(join(outDir, entry));
  }
};

export const runSplitService = (input: {
  root: string;
  bookId: string;
  body: unknown;
  now: () => string;
}): SplitServiceResult => {
  const { root, bookId, now } = input;
  const parsedBody = parseBody(input.body);
  if (!parsedBody.ok) return { ok: false, code: '1001', issues: parsedBody.issues };

  const bookPath = join(root, 'data', 'library', 'books', `${bookId}.json`);
  if (!existsSync(bookPath)) {
    return { ok: false, code: '1002', issues: [{ path: bookPath, message: `书目文件不存在：${bookPath}` }] };
  }
  let bookRaw: unknown;
  try {
    bookRaw = JSON.parse(readFileSync(bookPath, 'utf8')) as unknown;
  } catch (error) {
    return { ok: false, code: '1004', issues: [{ path: bookPath, message: `读取书目失败：${(error as Error).message}` }] };
  }
  const bookParsed = bookFileSchema.safeParse(bookRaw);
  if (!bookParsed.success) {
    return { ok: false, code: '1004', issues: [{ path: bookPath, message: '书目 schema 校验失败' }] };
  }
  const book = bookParsed.data;
  const rawPath = join(root, 'data', 'raw-novel', `${bookId}.txt`);
  if (!existsSync(rawPath)) {
    return {
      ok: false,
      code: '1003',
      issues: [{ path: rawPath, message: '缺少原始文本' }],
      hint: `先上传原文或运行 pnpm data:download --book ${bookId}`,
    };
  }
  const metaPath = join(root, 'data', 'raw-novel', `${bookId}.meta.json`);
  let existingMeta: AcquisitionMeta | null = null;
  try {
    existingMeta = readAcquisitionMeta(metaPath, readTextIfExists);
  } catch {
    existingMeta = null;
  }
  const localPolicyPath = join(root, '.data', 'split-policies', `${bookId}.json`);
  let localPolicy: SplitPolicy | null = null;
  if (existsSync(localPolicyPath)) {
    try {
      const parsedPolicy = splitPolicySchema.safeParse(JSON.parse(readFileSync(localPolicyPath, 'utf8')));
      if (!parsedPolicy.success) {
        return { ok: false, code: '1004', issues: [{ path: localPolicyPath, message: '本地排除清单不符合 schema' }] };
      }
      localPolicy = parsedPolicy.data;
    } catch (error) {
      return { ok: false, code: '1004', issues: [{ path: localPolicyPath, message: `读取本地排除清单失败：${(error as Error).message}` }] };
    }
  }
  const basePolicy = localPolicy ?? book.novelSource?.splitPolicy ?? DEFAULT_POLICY;
  const policy: SplitPolicy = {
    dropLeadingLines: parsedBody.dropLeadingLines ?? basePolicy.dropLeadingLines,
    excludedLines: basePolicy.excludedLines,
    manualBoundaries: basePolicy.manualBoundaries,
  };
  const buffer = readFileSync(rawPath);
  const { report, files, chapters } = runSplit({ buffer, rawFileName: basename(rawPath), policy });
  const shaped = shapeReport(report);
  const nowIso = now();
  if (parsedBody.dryRun) {
    return { ok: true, data: { ...shaped, dryRun: true, meta: existingMeta } };
  }

  const outDir = join(root, 'data', 'preprocess-novel', bookId);
  mkdirSync(outDir, { recursive: true });
  writeFileAtomic(join(outDir, '_report.json'), `${JSON.stringify(report, null, 2)}\n`);
  const plan = planSampleWrites(report, files);
  if (!plan.cleanStale) {
    const reason = `切章判据未通过：${report.failures.join('；')}`;
    const meta = splitMeta({ book, existing: existingMeta, report, status: 'unqualified', reason, now: nowIso });
    writeSplitMeta(metaPath, meta);
    return { ok: true, data: { ...shaped, sampleQualified: false, meta } };
  }
  const applied = applyToBook(book, report, chapters, inferSource(book, existingMeta));
  if (!applied.ok) {
    const reason = `写回事实源校验失败：${applied.reason}`;
    const meta = splitMeta({ book, existing: existingMeta, report, status: 'unqualified', reason, now: nowIso });
    writeSplitMeta(metaPath, meta);
    return { ok: false, code: '1004', issues: [{ path: bookPath, message: reason }] };
  }
  clearStaleChapters(outDir);
  for (const file of plan.files) {
    writeFileAtomic(join(outDir, file.fileName), file.content);
  }
  writeFileAtomic(bookPath, `${JSON.stringify(applied.data, null, 2)}\n`);
  const reason = `样本合格（${report.sample.chapterCount} 章 / ${report.sample.charCount} 字），切章判据全部通过`;
  const meta = splitMeta({ book, existing: existingMeta, report, status: 'qualified', reason, now: nowIso });
  writeSplitMeta(metaPath, meta);
  if (existsSync(localPolicyPath)) {
    try {
      unlinkSync(localPolicyPath);
    } catch {
      // 本地规则清理失败不影响已写入事实源
    }
  }
  return { ok: true, data: { ...shaped, sampleQualified: true, meta } };
};

export const saveSplitExclusions = (input: {
  root: string;
  bookId: string;
  body: unknown;
}): { ok: true; data: Record<string, unknown> } | { ok: false; code: '1001' | '1002' | '1004'; issues: SplitServiceIssue[] } => {
  const { root, bookId, body } = input;
  const bookPath = join(root, 'data', 'library', 'books', `${bookId}.json`);
  if (!existsSync(bookPath)) {
    return { ok: false, code: '1002', issues: [{ path: bookPath, message: `书目文件不存在：${bookPath}` }] };
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, code: '1001', issues: [{ path: 'body', message: '请求体必须是对象' }] };
  }
  const record = body as Record<string, unknown>;
  const issues: SplitServiceIssue[] = [];
  for (const key of Object.keys(record)) {
    if (key !== 'excludedLines' && key !== 'manualBoundaries') issues.push({ path: key, message: `未知字段：${key}` });
  }
  const localPolicyPath = join(root, '.data', 'split-policies', `${bookId}.json`);
  let existingPolicy: SplitPolicy = DEFAULT_POLICY;
  if (existsSync(localPolicyPath)) {
    const parsed = splitPolicySchema.safeParse(JSON.parse(readFileSync(localPolicyPath, 'utf8')));
    if (parsed.success) existingPolicy = parsed.data;
  } else if (existsSync(bookPath)) {
    try {
      const book = bookFileSchema.safeParse(JSON.parse(readFileSync(bookPath, 'utf8')));
      if (book.success && book.data.novelSource) existingPolicy = book.data.novelSource.splitPolicy;
    } catch {
      // 书目未通过 schema 时后续 split 会报错
    }
  }
  const candidate = {
    dropLeadingLines: existingPolicy.dropLeadingLines,
    excludedLines: record.excludedLines === undefined ? existingPolicy.excludedLines : record.excludedLines,
    manualBoundaries: record.manualBoundaries === undefined ? existingPolicy.manualBoundaries : record.manualBoundaries,
  };
  const parsed = splitPolicySchema.safeParse(candidate);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: formatPath(issue.path.filter((segment): segment is string | number => typeof segment === 'string' || typeof segment === 'number')),
      message: issue.message,
    }));
    return { ok: false, code: '1004', issues };
  }
  const policy = parsed.data;
  writeFileAtomic(localPolicyPath, `${JSON.stringify(policy, null, 2)}\n`);
  return { ok: true, data: { path: localPolicyPath, policy } };
};
