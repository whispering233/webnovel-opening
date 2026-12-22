import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BookFile, Dimension } from '../../../../packages/schema/src/index.ts';
import { loadValidationContext } from '../../../../scripts/annotate/context.ts';
import {
  parseAnnotationDraft,
  type DraftObservationInput,
} from '../../../../scripts/annotate/draft-schema.ts';
import {
  validateDraft,
  type NormalizedDraft,
  type ValidationContext,
} from '../../../../scripts/annotate/validate.ts';
import {
  expectedProducer,
  findMissingReviewGuides,
  isEntry,
  readSkillVersion,
  resolveRepoRoot,
  type ReviewIssue,
} from './shared.ts';

export type SkillValidationSummary = {
  dimensions: number;
  assessed: number;
  absent: number;
  na: number;
  evidences: number;
  quoteChars: number;
  budget: number;
};

export type SkillValidationSuccess = {
  ok: true;
  errors: ReviewIssue[];
  warnings: string[];
  summary: SkillValidationSummary;
  draft: NormalizedDraft;
  context: ValidationContext;
  skillVersion: string;
};

export type SkillValidationFailure = {
  ok: false;
  errors: ReviewIssue[];
  warnings: string[];
  summary: SkillValidationSummary;
  exitCode: number;
};

export type SkillValidationResult = SkillValidationSuccess | SkillValidationFailure;

type SummaryObservation = {
  dimensionId: string;
  state: string;
  evidences?: ReadonlyArray<{ quoteText: string }>;
};

const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;

const isLaxSourceRef = (value: string): boolean =>
  value.startsWith('《') && value.includes('· 第') && value.endsWith('章');

const emptySummary: SkillValidationSummary = {
  dimensions: 0,
  assessed: 0,
  absent: 0,
  na: 0,
  evidences: 0,
  quoteChars: 0,
  budget: 0,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const summarizeDraft = (input: {
  dimensions: Dimension[];
  bookFile: BookFile;
  observations: ReadonlyArray<SummaryObservation>;
}): SkillValidationSummary => {
  const byDimension = new Map<string, SummaryObservation[]>();
  for (const observation of input.observations) {
    const list = byDimension.get(observation.dimensionId) ?? [];
    list.push(observation);
    byDimension.set(observation.dimensionId, list);
  }
  let assessed = 0;
  let absent = 0;
  let na = 0;
  for (const dim of input.dimensions) {
    const entries = byDimension.get(dim.id) ?? [];
    if (entries.length === 0) continue;
    if (entries.some((entry) => entry.state === 'assessed')) assessed += 1;
    else if (entries.some((entry) => entry.state === 'absent')) absent += 1;
    else if (entries.some((entry) => entry.state === 'na')) na += 1;
  }
  let evidences = 0;
  let quoteChars = 0;
  for (const observation of input.observations) {
    const list = observation.evidences ?? [];
    evidences += list.length;
    for (const evidence of list) quoteChars += evidence.quoteText.length;
  }
  const sampledCharCount =
    input.bookFile.novelSource?.sampledCharCount ??
    input.bookFile.chapters.reduce((sum, chapter) => sum + chapter.charCount, 0);
  const budget = Math.min(2000, Math.floor(sampledCharCount * 0.03));
  return {
    dimensions: input.dimensions.length,
    assessed,
    absent,
    na,
    evidences,
    quoteChars,
    budget,
  };
};

const validationFailure = (input: {
  exitCode: number;
  errors: ReviewIssue[];
  warnings?: string[];
  summary?: SkillValidationSummary;
}): SkillValidationFailure => ({
  ok: false,
  exitCode: input.exitCode,
  errors: input.errors,
  warnings: input.warnings ?? [],
  summary: input.summary ?? emptySummary,
});

const coverageAndStateIssues = (input: {
  dimensions: Dimension[];
  observations: DraftObservationInput[];
}): ReviewIssue[] => {
  const issues: ReviewIssue[] = [];
  const dimMap = new Map(input.dimensions.map((dim) => [dim.id, dim]));
  const indexed = input.observations.map((obs, index) => ({ obs, index }));
  const byDimension = new Map<string, Array<{ obs: DraftObservationInput; index: number }>>();
  for (const entry of indexed) {
    if (!dimMap.has(entry.obs.dimensionId)) continue;
    const list = byDimension.get(entry.obs.dimensionId) ?? [];
    list.push(entry);
    byDimension.set(entry.obs.dimensionId, list);
  }
  for (const dim of input.dimensions) {
    const entries = byDimension.get(dim.id) ?? [];
    if (entries.length === 0) {
      issues.push({
        path: 'observations',
        message: `缺少维度：${dim.id}（${dim.label}）的观测`,
      });
      continue;
    }
    const assessedEntries = entries.filter((entry) => entry.obs.state === 'assessed');
    const nonAssessedEntries = entries.filter((entry) => entry.obs.state !== 'assessed');
    if (dim.cardinality === 'multi' && assessedEntries.length > 0 && nonAssessedEntries.length > 0) {
      issues.push({
        path: `observations[${nonAssessedEntries[0]!.index}].state`,
        message: `维度 ${dim.id}（${dim.label}）为 multi，不得混用 assessed 与 absent/na`,
      });
    }
    if (assessedEntries.length > 0) {
      const evidenceCount = assessedEntries.reduce(
        (sum, entry) => sum + (entry.obs.evidences?.length ?? 0),
        0,
      );
      if (evidenceCount === 0) {
        issues.push({
          path: `observations[${assessedEntries[0]!.index}].evidences`,
          message: `维度 ${dim.id}（${dim.label}）的 assessed 观测至少需要 1 条证据（按维度汇总）`,
        });
      }
    }
  }
  const seenQuotes = new Map<string, { obsIndex: number; evidenceIndex: number }>();
  for (const entry of indexed) {
    const dim = dimMap.get(entry.obs.dimensionId);
    if (!dim) continue;
    const evidences = entry.obs.evidences ?? [];
    for (const [evidenceIndex, evidence] of evidences.entries()) {
      const key = [
        entry.obs.dimensionId,
        String(evidence.locatorChapter),
        String(evidence.locatorCharStart),
        String(evidence.locatorCharEnd),
        evidence.quoteText,
      ].join('\u0000');
      const first = seenQuotes.get(key);
      if (first) {
        issues.push({
          path: `observations[${entry.index}].evidences[${evidenceIndex}]`,
          message: `同一维度 ${dim.id} 内引文重复挂载（首次出现于 observations[${first.obsIndex}].evidences[${first.evidenceIndex}]）`,
        });
      } else {
        seenQuotes.set(key, { obsIndex: entry.index, evidenceIndex });
      }
      if (!isLaxSourceRef(evidence.sourceRef)) {
        issues.push({
          path: `observations[${entry.index}].evidences[${evidenceIndex}].sourceRef`,
          message: 'sourceRef 需符合「《书名》作者名 · 第 N 章」格式（以「《」开头、包含「· 第」并以「章」结尾）',
        });
      }
    }
  }
  for (const entry of indexed) {
    const { obs, index } = entry;
    if (obs.state === 'absent' || obs.state === 'na') {
      if ((obs.evidences?.length ?? 0) > 0) {
        issues.push({
          path: `observations[${index}].evidences`,
          message: `state=${obs.state} 时不得挂证据`,
        });
      }
      if (!obs.note || obs.note.trim().length === 0) {
        issues.push({
          path: `observations[${index}].note`,
          message: `state=${obs.state} 时必须用 note 写明判定依据或原因`,
        });
      }
    }
    if (obs.confidence === 'low' && (!obs.note || obs.note.trim().length === 0)) {
      issues.push({
        path: `observations[${index}].note`,
        message: 'confidence=low 时必须用 note 说明不确定点',
      });
    }
  }
  return issues;
};

export const validateSkillDraft = (input: {
  root: string;
  bookId: string;
  raw: unknown;
  skillVersion?: string;
}): SkillValidationResult => {
  const version = input.skillVersion ?? readSkillVersion();
  const expected = expectedProducer(version);
  const loaded = loadValidationContext({ root: input.root, bookId: input.bookId });
  if (!loaded.ok) {
    return validationFailure({
      exitCode: loaded.exitCode,
      errors: loaded.issues.map((issue) => ({ path: issue.path, message: issue.message, code: issue.code })),
    });
  }
  const { context } = loaded;
  const issues: ReviewIssue[] = [];
  const rawRecord = isRecord(input.raw) ? input.raw : null;
  if (rawRecord) {
    if (rawRecord.createdAt === undefined) {
      issues.push({ path: 'createdAt', message: 'createdAt 必填（ISO 8601 UTC 时刻）' });
    } else if (
      typeof rawRecord.createdAt === 'string' &&
      ISO_UTC_PATTERN.test(rawRecord.createdAt) &&
      Number.isNaN(Date.parse(rawRecord.createdAt))
    ) {
      issues.push({ path: 'createdAt', message: 'createdAt 必须为合法的 ISO 8601 UTC 时刻' });
    }
    if (
      typeof rawRecord.producer === 'string' &&
      rawRecord.producer.length > 0 &&
      rawRecord.producer !== expected
    ) {
      issues.push({ path: 'producer', message: `producer 必须为 ${expected}（版本来自 SKILL.md）` });
    }
  }
  if (`draft:${expected}`.length > 40) {
    issues.push({ path: 'producer', message: 'producer 过长：后台记录 draft:<producer> 超过 40 字符' });
  }
  issues.push(...findMissingReviewGuides(context.dimensions));
  const parsed = parseAnnotationDraft(input.raw);
  const core = validateDraft({ raw: input.raw, context });
  if (!core.ok) issues.push(...core.issues);
  let warnings: string[] = [];
  let summary = summarizeDraft({ dimensions: context.dimensions, bookFile: context.bookFile, observations: [] });
  if (parsed.ok) {
    issues.push(
      ...coverageAndStateIssues({
        dimensions: context.dimensions,
        observations: parsed.draft.observations,
      }),
    );
    summary = summarizeDraft({
      dimensions: context.dimensions,
      bookFile: context.bookFile,
      observations: parsed.draft.observations,
    });
    if (summary.quoteChars > summary.budget) {
      warnings = [
        `草稿引文合计 ${summary.quoteChars} 字超过本地目标 ${summary.budget} 字（min(2000, floor(样本非空白字符数×3%))）；建议精简引文（硬上限仍由导入校验与既有引文合并强制）`,
      ];
    }
  }
  if (issues.length > 0 || !core.ok) {
    const exitCode = issues.some((issue) => issue.code === 'missing-corpus' || issue.code === 'stale-corpus')
      ? 3
      : 1;
    return validationFailure({ exitCode, errors: issues, warnings, summary });
  }
  return {
    ok: true,
    errors: [],
    warnings,
    summary,
    draft: core.draft,
    context,
    skillVersion: version,
  };
};

export const readDraftJson = (
  filePath: string,
): { ok: true; raw: unknown } | { ok: false; error: ReviewIssue; exitCode: 2 } => {
  const absolute = resolve(filePath);
  if (!existsSync(absolute)) {
    return { ok: false, error: { path: absolute, message: `草稿文件不存在：${absolute}` }, exitCode: 2 };
  }
  try {
    return { ok: true, raw: JSON.parse(readFileSync(absolute, 'utf8')) as unknown };
  } catch (error) {
    return {
      ok: false,
      error: { path: absolute, message: `读取或解析草稿 JSON 失败：${(error as Error).message}` },
      exitCode: 2,
    };
  }
};

export const validateFile = (input: {
  root: string;
  bookId: string;
  filePath: string;
  skillVersion?: string;
}): SkillValidationResult => {
  const read = readDraftJson(input.filePath);
  if (!read.ok) {
    return validationFailure({ exitCode: read.exitCode, errors: [read.error] });
  }
  return validateSkillDraft({
    root: input.root,
    bookId: input.bookId,
    raw: read.raw,
    skillVersion: input.skillVersion,
  });
};

const USAGE =
  '用法：node .agents/skills/webnovel-opening-review/scripts/validate.ts --book <bookId> --file <draft.json>\n' +
  '从仓库根目录运行；只读校验 AI 评审草稿：复用现有草稿校验并叠加覆盖、按维度证据、multi 状态一致、sourceRef 基础格式、absent/na、低置信说明、createdAt、producer 与引文预算检查。\n' +
  '结果输出为 JSON（ok/errors/warnings/summary）；退出码：结构或校验失败 1，输入/读取失败 2，缺少语料或语料过期 3。\n';

const parseArgs = (argv: string[]): { bookId: string; filePath: string } => {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (!['--book', '--file'].includes(token)) throw new Error(`未知参数：${token}\n${USAGE}`);
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`${token} 缺少取值\n${USAGE}`);
    values.set(token, value);
    index += 1;
  }
  const bookId = values.get('--book');
  if (!bookId) throw new Error(`缺少 --book <bookId>\n${USAGE}`);
  if (!/^[a-z0-9-]{1,40}$/u.test(bookId)) throw new Error(`--book 只能用小写字母、数字与连字符：${bookId}`);
  const filePath = values.get('--file');
  if (!filePath) throw new Error(`缺少 --file <draft.json>\n${USAGE}`);
  return { bookId, filePath };
};

const main = (): number => {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  const args = parseArgs(argv);
  const result = validateFile({
    root: resolveRepoRoot(),
    bookId: args.bookId,
    filePath: resolve(args.filePath),
  });
  const payload = {
    ok: result.ok,
    errors: result.errors,
    warnings: result.warnings,
    summary: result.summary,
  };
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  return result.ok ? 0 : result.exitCode;
};

if (isEntry(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}
