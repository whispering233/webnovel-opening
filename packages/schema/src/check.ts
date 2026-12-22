import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { z } from 'zod';
import { observationSchema } from './analysis.ts';
import { bookFileSchema } from './bookFile.ts';
import {
  dimensionsFileSchema,
  expectedMotifAxis,
  motifsFileSchema,
  paradigmsFileSchema,
  platformsFileSchema,
  type Dimension,
  type MotifAxis,
} from './dictionaries.ts';
import { authorsFileSchema } from './library.ts';
import { isValidSnapshotKeyPair, periodTypeOfKey, snapshotKeyOf } from './period.ts';
import { rankFileSchema } from './rank.ts';

export type Severity = 'error' | 'warning';
export type CheckMode = 'ci' | 'strict';

export type Issue = {
  severity: Severity;
  path: string;
  message: string;
};

export type CheckCounts = {
  books: number;
  observations: number;
  evidences: number;
  ranks: number;
};

export type CheckReport = {
  ok: boolean;
  mode: CheckMode;
  root: string;
  issues: Issue[];
  counts: CheckCounts;
};

const RESERVED_KEYS = new Set(['content', 'body', 'text', 'raw']);
const QUOTE_TOTAL_MAX = 3000;
const QUOTE_RATIO_MAX = 0.03;

const REQUIRED_DIMENSIONS = [
  { id: 'coreSettingFirst', valueType: 'position', cardinality: 'single', refTable: null },
  { id: 'goldenFingerFirst', valueType: 'position', cardinality: 'single', refTable: null },
  { id: 'strongConflictFirst', valueType: 'position', cardinality: 'single', refTable: null },
  { id: 'firstPayoffLoop', valueType: 'position', cardinality: 'single', refTable: null },
  { id: 'paradigmMembership', valueType: 'ref', cardinality: 'multi', refTable: 'paradigm' },
  { id: 'openingTrigger', valueType: 'ref', cardinality: 'multi', refTable: 'motif' },
  { id: 'openingEvent', valueType: 'ref', cardinality: 'multi', refTable: 'motif' },
] as const;

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readJson = (file: string): JsonValue => JSON.parse(readFileSync(file, 'utf8')) as JsonValue;

const renderSegments = (segments: readonly (string | number)[]): string => {
  let rendered = '';
  for (const segment of segments) {
    if (typeof segment === 'number') {
      rendered += `[${segment}]`;
    } else {
      rendered = rendered ? `${rendered}.${segment}` : segment;
    }
  }
  return rendered;
};

const describeZodIssues = (file: string, error: z.ZodError, prefix = ''): Issue[] =>
  error.issues.map((issue) => {
    const segments = issue.path.filter((segment): segment is string | number => typeof segment !== 'symbol');
    const path = [prefix, renderSegments(segments)].filter(Boolean).join('.');
    return {
      severity: 'error' as const,
      path: `${file}#${path || '<root>'}`,
      message: issue.message,
    };
  });

const scanReservedKeys = (file: string, node: unknown, path: string, out: Issue[]): void => {
  if (Array.isArray(node)) {
    node.forEach((child, index) => scanReservedKeys(file, child, `${path}[${index}]`, out));
    return;
  }
  if (!isRecord(node)) return;
  for (const [key, value] of Object.entries(node)) {
    const childPath = path ? `${path}.${key}` : key;
    if (RESERVED_KEYS.has(key)) {
      out.push({ severity: 'error', path: `${file}#${childPath}`, message: `保留字 "${key}" 不得出现在事实源中` });
    }
    scanReservedKeys(file, value, childPath, out);
  }
};

type DimIndex = Map<string, Dimension>;

type ChapterCheckInfo = {
  charLength: number;
  charCount: number;
  cumulativeStart: number;
  cumulativeEnd: number;
  text: string | null;
};

type BookCheckContext = {
  root: string;
  dims: DimIndex;
  paradigmIds: Set<string>;
  motifIds: Set<string>;
  motifAxes: Map<string, MotifAxis>;
  platformIds: Set<string>;
  mode: CheckMode;
  out: Issue[];
  counts: CheckCounts;
};

type ObservationContext = {
  dims: DimIndex;
  chapters: Map<number, ChapterCheckInfo>;
  totalChars: number;
  mode: CheckMode;
  out: Issue[];
};

const countNonWhitespace = (text: string): number => {
  let count = 0;
  for (const char of text) {
    if (!/\s/u.test(char)) count += 1;
  }
  return count;
};

const sha256Hex = (text: string): string =>
  createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

const resolveCorpusDir = (root: string, bookId: string): string => {
  const sibling = join(resolve(root, '..'), 'preprocess-novel', bookId);
  const nested = join(root, 'preprocess-novel', bookId);
  return existsSync(nested) && !existsSync(sibling) ? nested : sibling;
};

const checkStrictCumulative = (
  obs: z.infer<typeof observationSchema>,
  at: (field: string) => string,
  chapters: Map<number, ChapterCheckInfo>,
  out: Issue[],
): void => {
  const checks = [
    { chapter: obs.fromChapter, offset: obs.fromChar, expected: obs.fromCumulativeChar, field: 'fromCumulativeChar' },
    { chapter: obs.toChapter, offset: obs.toChar, expected: obs.toCumulativeChar, field: 'toCumulativeChar' },
  ];
  for (const check of checks) {
    if (check.chapter === null || check.offset === null || check.expected === null) continue;
    const info = chapters.get(check.chapter);
    if (!info || info.text === null) continue;
    if (check.offset > info.text.length) continue;
    const actual = info.cumulativeStart + countNonWhitespace(info.text.slice(0, check.offset));
    if (actual !== check.expected) {
      out.push({
        severity: 'error',
        path: at(check.field),
        message: `累计坐标应为 ${actual}，实际 ${check.expected}（第 ${check.chapter} 章偏移 ${check.offset}）`,
      });
    }
  }
};

const checkCumulativeBounds = (
  obs: z.infer<typeof observationSchema>,
  at: (field: string) => string,
  chapters: Map<number, ChapterCheckInfo>,
  out: Issue[],
): void => {
  const checks = [
    { chapter: obs.fromChapter, value: obs.fromCumulativeChar, field: 'fromCumulativeChar' },
    { chapter: obs.toChapter, value: obs.toCumulativeChar, field: 'toCumulativeChar' },
  ];
  for (const check of checks) {
    if (check.chapter === null || check.value === null) continue;
    const info = chapters.get(check.chapter);
    if (!info) continue;
    if (check.value < info.cumulativeStart || check.value > info.cumulativeEnd) {
      out.push({
        severity: 'error',
        path: at(check.field),
        message: `累计坐标 ${check.value} 不在第 ${check.chapter} 章范围 [${info.cumulativeStart}, ${info.cumulativeEnd}]`,
      });
    }
  }
};

const checkObservation = (
  file: string,
  index: number,
  obs: z.infer<typeof observationSchema>,
  ctx: ObservationContext,
): void => {
  const at = (field: string) => `${file}#observations[${index}].${field}`;
  const dim = ctx.dims.get(obs.dimensionId);
  if (!dim) {
    ctx.out.push({ severity: 'error', path: at('dimensionId'), message: `悬空维度：${obs.dimensionId}` });
    return;
  }

  const fromAny = obs.fromChapter !== null || obs.fromChar !== null || obs.fromCumulativeChar !== null;
  const toAny = obs.toChapter !== null || obs.toChar !== null || obs.toCumulativeChar !== null;

  if (obs.state !== 'assessed') {
    if (obs.value !== null) {
      ctx.out.push({ severity: 'error', path: at('value'), message: `state=${obs.state} 时 value 必须为 null` });
    }
    if (fromAny || toAny) {
      ctx.out.push({ severity: 'error', path: at('fromChapter'), message: `state=${obs.state} 时六个位置字段必须全空` });
    }
    return;
  }

  if (dim.valueType === 'position') {
    if (obs.fromChapter === null) {
      ctx.out.push({ severity: 'error', path: at('fromChapter'), message: 'position 型维度在 assessed 状态下必须给出起始章' });
    }
    if (obs.value !== null) {
      ctx.out.push({ severity: 'error', path: at('value'), message: 'position 型维度的 value 必须为 null' });
    }
  } else if (obs.value === null) {
    ctx.out.push({ severity: 'error', path: at('value'), message: `valueType=${dim.valueType} 在 assessed 状态下必须给出 value` });
  }

  if (fromAny && (obs.fromChapter === null || obs.fromChar === null || obs.fromCumulativeChar === null)) {
    ctx.out.push({
      severity: 'error',
      path: at('fromChapter'),
      message: '起点位置字段必须成组填写（fromChapter/fromChar/fromCumulativeChar）',
    });
  }
  if (toAny && (obs.toChapter === null || obs.toChar === null || obs.toCumulativeChar === null)) {
    ctx.out.push({
      severity: 'error',
      path: at('toChapter'),
      message: '终点位置字段必须成组填写（toChapter/toChar/toCumulativeChar）',
    });
  }
  if (toAny && !fromAny) {
    ctx.out.push({ severity: 'error', path: at('toChapter'), message: '区间观测必须同时填写 from* 与 to*' });
  }

  if (obs.fromChapter !== null && obs.fromChar !== null) {
    const info = ctx.chapters.get(obs.fromChapter);
    if (info && obs.fromChar > info.charLength) {
      ctx.out.push({ severity: 'error', path: at('fromChar'), message: `偏移 ${obs.fromChar} 超出第 ${obs.fromChapter} 章的 charLength ${info.charLength}` });
    }
  }
  if (obs.toChapter !== null && obs.toChar !== null) {
    const info = ctx.chapters.get(obs.toChapter);
    if (info && obs.toChar > info.charLength) {
      ctx.out.push({ severity: 'error', path: at('toChar'), message: `偏移 ${obs.toChar} 超出第 ${obs.toChapter} 章的 charLength ${info.charLength}` });
    }
  }
  if (obs.fromChapter !== null && !ctx.chapters.has(obs.fromChapter)) {
    ctx.out.push({ severity: 'error', path: at('fromChapter'), message: `第 ${obs.fromChapter} 章不存在` });
  }
  if (obs.toChapter !== null && !ctx.chapters.has(obs.toChapter)) {
    ctx.out.push({ severity: 'error', path: at('toChapter'), message: `第 ${obs.toChapter} 章不存在` });
  }

  checkCumulativeBounds(obs, at, ctx.chapters, ctx.out);

  if (obs.fromChapter !== null && obs.toChapter !== null) {
    if (obs.toChapter < obs.fromChapter) {
      ctx.out.push({ severity: 'error', path: at('toChapter'), message: `结束章 ${obs.toChapter} 早于起始章 ${obs.fromChapter}` });
    } else if (obs.toChapter === obs.fromChapter && obs.fromChar !== null && obs.toChar !== null && obs.toChar < obs.fromChar) {
      ctx.out.push({ severity: 'error', path: at('toChar'), message: '同一章内结束偏移早于起始偏移' });
    }
  }
  if (obs.fromCumulativeChar !== null && obs.toCumulativeChar !== null && obs.toCumulativeChar < obs.fromCumulativeChar) {
    ctx.out.push({ severity: 'error', path: at('toCumulativeChar'), message: '累计坐标顺序错误：结束坐标早于起始坐标' });
  }
  if (ctx.mode === 'strict') {
    checkStrictCumulative(obs, at, ctx.chapters, ctx.out);
  }

  if (obs.value === null) return;
  if (dim.valueType === 'enum') {
    if (!dim.options || !dim.options.includes(String(obs.value))) {
      ctx.out.push({ severity: 'error', path: at('value'), message: `取值 "${String(obs.value)}" 不在 options 内` });
    }
  } else if (dim.valueType === 'ref') {
    if (typeof obs.value !== 'string') {
      ctx.out.push({ severity: 'error', path: at('value'), message: 'ref 型维度的 value 必须是字符串 id' });
    }
  } else if (dim.valueType === 'boolean') {
    if (typeof obs.value !== 'boolean') {
      ctx.out.push({ severity: 'error', path: at('value'), message: 'boolean 型维度的 value 必须是布尔值' });
    }
  } else if (typeof obs.value !== 'number') {
    ctx.out.push({ severity: 'error', path: at('value'), message: `${dim.valueType} 型维度的 value 必须是数字` });
  } else if (dim.valueType === 'ratio' && (obs.value < 0 || obs.value > 1)) {
    ctx.out.push({ severity: 'error', path: at('value'), message: 'ratio 必须在 0–1 之间' });
  } else if (dim.valueType === 'scale' && dim.range) {
    if (obs.value < dim.range.min || obs.value > dim.range.max) {
      ctx.out.push({ severity: 'error', path: at('value'), message: `scale 超出 range ${dim.range.min}–${dim.range.max}` });
    }
  }
};

const checkBookFile = (root: string, file: string, raw: unknown, ctx: BookCheckContext): void => {
  const out = ctx.out;
  const parsed = bookFileSchema.safeParse(raw);
  if (!parsed.success) {
    out.push(...describeZodIssues(file, parsed.error));
    return;
  }
  const data = parsed.data;
  ctx.counts.books += 1;
  ctx.counts.observations += data.observations.length;
  ctx.counts.evidences += data.evidences.length;

  if (!ctx.platformIds.has(data.book.platformId)) {
    out.push({ severity: 'error', path: `${file}#book.platformId`, message: `悬空平台：${data.book.platformId}` });
  }
  if (data.book.id !== basename(file, '.json')) {
    out.push({ severity: 'error', path: `${file}#book.id`, message: `book.id 与文件名不一致` });
  }
  if (data.book.sourceKind === 'api' && data.book.sourceUrl === null) {
    out.push({ severity: 'error', path: `${file}#book.sourceUrl`, message: '来自 API 的书目必须提供 DaoSearch 归因链接 sourceUrl' });
  }

  const chapters = new Map<number, ChapterCheckInfo>();
  const chapterById = new Map<number, (typeof data.chapters)[number]>();
  const chapterIds = new Set<number>();
  let cumulative = 0;
  let totalChars = 0;
  for (const [i, chapter] of data.chapters.entries()) {
    const expectedIndex = i + 1;
    if (chapter.index !== expectedIndex) {
      out.push({ severity: 'error', path: `${file}#chapters[${i}].index`, message: `章号应为 ${expectedIndex}，实际 ${chapter.index}` });
    }
    if (chapterIds.has(chapter.index)) {
      out.push({ severity: 'error', path: `${file}#chapters[${i}].index`, message: `章号重复：${chapter.index}` });
    }
    chapterIds.add(chapter.index);
    const start = cumulative;
    cumulative += chapter.charCount;
    totalChars += chapter.charCount;
    chapters.set(chapter.index, {
      charLength: chapter.charLength,
      charCount: chapter.charCount,
      cumulativeStart: start,
      cumulativeEnd: cumulative,
      text: null,
    });
    chapterById.set(chapter.index, chapter);
    if (chapter.cumulativeCharCount !== cumulative) {
      out.push({
        severity: 'error',
        path: `${file}#chapters[${i}].cumulativeCharCount`,
        message: `累计字数应为 ${cumulative}，实际 ${chapter.cumulativeCharCount}`,
      });
    }
    const expectedName = `${String(chapter.index).padStart(2, '0')}.txt`;
    if (chapter.fileName !== expectedName) {
      out.push({ severity: 'error', path: `${file}#chapters[${i}].fileName`, message: `应为 ${expectedName}` });
    }
  }

  if (data.chapters.length > 30) {
    out.push({ severity: 'error', path: `${file}#chapters`, message: `样本章数 ${data.chapters.length} 超过 30` });
  }

  const source = data.novelSource;
  if (source) {
    if (source.sampledChapterCount !== data.chapters.length) {
      out.push({ severity: 'error', path: `${file}#novelSource.sampledChapterCount`, message: `应为 ${data.chapters.length}` });
    }
    if (source.sampledCharCount !== totalChars) {
      out.push({ severity: 'error', path: `${file}#novelSource.sampledCharCount`, message: `应为 ${totalChars}` });
    }
    if (source.totalCharCount < source.sampledCharCount) {
      out.push({ severity: 'error', path: `${file}#novelSource.totalCharCount`, message: '原始文本字数不得小于样本字数' });
    }
    if (source.sampledChapterCount > source.chapterCount) {
      out.push({ severity: 'error', path: `${file}#novelSource.chapterCount`, message: '原始文本章数不得小于样本章数' });
    }
    const qualified = data.chapters.length === 30 || totalChars >= 100000;
    if (source.acquiredFrom !== 'fixture' && !qualified) {
      out.push({
        severity: 'error',
        path: `${file}#novelSource.sampledCharCount`,
        message: `sample-qualified：样本需满足 30 章 OR ≥100000 非空白字符，当前 ${data.chapters.length} 章 ${totalChars} 字`,
      });
    }
  }

  if (ctx.mode === 'strict' && data.chapters.length > 0) {
    const corpusDir = resolveCorpusDir(root, data.book.id);
    if (!existsSync(corpusDir)) {
      out.push({ severity: 'error', path: `${file}#chapters`, message: `本机缺少切章产物目录：${corpusDir}` });
    } else {
      let actualCumulative = 0;
      for (const [i, chapter] of data.chapters.entries()) {
        const chapterPath = join(corpusDir, chapter.fileName);
        if (!existsSync(chapterPath)) {
          out.push({ severity: 'error', path: `${file}#chapters[${i}].fileName`, message: `缺少本机切章样本文件：${chapterPath}` });
          continue;
        }
        let text: string;
        try {
          text = readFileSync(chapterPath, 'utf8');
        } catch (error) {
          out.push({ severity: 'error', path: `${file}#chapters[${i}].fileName`, message: `读取样本文件失败：${(error as Error).message}` });
          continue;
        }
        const info = chapters.get(chapter.index);
        if (info) info.text = text;
        const actualSha = sha256Hex(text);
        if (actualSha !== chapter.sha256) {
          out.push({ severity: 'error', path: `${file}#chapters[${i}].sha256`, message: `本机章节 sha256 ${actualSha} 与事实源 ${chapter.sha256} 不一致` });
        }
        if (text.length !== chapter.charLength) {
          out.push({ severity: 'error', path: `${file}#chapters[${i}].charLength`, message: `本机章节字符数 ${text.length} 与事实源 ${chapter.charLength} 不一致` });
        }
        const actualCount = countNonWhitespace(text);
        if (actualCount !== chapter.charCount) {
          out.push({ severity: 'error', path: `${file}#chapters[${i}].charCount`, message: `本机章节非空白字符数 ${actualCount} 与事实源 ${chapter.charCount} 不一致` });
        }
        actualCumulative += actualCount;
        if (actualCumulative !== chapter.cumulativeCharCount) {
          out.push({ severity: 'error', path: `${file}#chapters[${i}].cumulativeCharCount`, message: `本机累计字数 ${actualCumulative} 与事实源 ${chapter.cumulativeCharCount} 不一致` });
        }
      }
    }
  }

  const obsContext: ObservationContext = {
    dims: ctx.dims,
    chapters,
    totalChars,
    mode: ctx.mode,
    out,
  };
  const singleSeen = new Map<string, string>();
  for (const [i, obs] of data.observations.entries()) {
    checkObservation(file, i, obs, obsContext);
    const dim = ctx.dims.get(obs.dimensionId);
    if (!dim) continue;
    if (dim.valueType === 'ref' && typeof obs.value === 'string') {
      const pool = dim.refTable === 'paradigm' ? ctx.paradigmIds : ctx.motifIds;
      if (!pool.has(obs.value)) {
        out.push({ severity: 'error', path: `${file}#observations[${i}].value`, message: `悬空 ${dim.refTable}：${obs.value}` });
      } else {
        const expectedAxis = dim.refTable === 'motif' ? expectedMotifAxis(dim.id) : null;
        if (expectedAxis !== null) {
          const actualAxis = ctx.motifAxes.get(obs.value);
          if (actualAxis !== expectedAxis) {
            out.push({
              severity: 'error',
              path: `${file}#observations[${i}].value`,
              message: `维度 ${dim.id} 只接受 axis=${expectedAxis} 的 motif，${obs.value} 的 axis=${actualAxis ?? '未知'}`,
            });
          }
        }
      }
    }
    if (dim.cardinality === 'single') {
      const seen = singleSeen.get(obs.dimensionId);
      if (seen) {
        out.push({ severity: 'error', path: `${file}#observations[${i}].dimensionId`, message: `单值维度 ${obs.dimensionId} 重复（首见于 ${seen}）` });
      } else {
        singleSeen.set(obs.dimensionId, obs.id);
      }
    }
  }

  const observationIds = new Set(data.observations.map((o) => o.id));
  if (observationIds.size !== data.observations.length) {
    out.push({ severity: 'error', path: `${file}#observations`, message: '观测 id 重复' });
  }

  let quoteTotal = 0;
  for (const [i, ev] of data.evidences.entries()) {
    quoteTotal += ev.quoteText.length;
    if (!observationIds.has(ev.observationId)) {
      out.push({ severity: 'error', path: `${file}#evidences[${i}].observationId`, message: `悬空观测：${ev.observationId}` });
    }
    const chapter = chapterById.get(ev.locatorChapter);
    const info = chapters.get(ev.locatorChapter);
    if (!info || !chapter) {
      out.push({ severity: 'error', path: `${file}#evidences[${i}].locatorChapter`, message: `章节不存在：${ev.locatorChapter}` });
    } else {
      if (ev.locatorCharEnd > info.charLength) {
        out.push({ severity: 'error', path: `${file}#evidences[${i}].locatorCharEnd`, message: `偏移超出 charLength ${info.charLength}` });
      }
      if (ev.chapterSha256 !== chapter.sha256) {
        out.push({ severity: 'error', path: `${file}#evidences[${i}].chapterSha256`, message: 'chapterSha256 与对应章节不一致' });
      }
      if (ev.locatorCharEnd < ev.locatorCharStart) {
        out.push({ severity: 'error', path: `${file}#evidences[${i}].locatorCharEnd`, message: '结束偏移早于起始偏移' });
      }
      if (ctx.mode === 'strict' && info.text !== null && ev.locatorCharStart <= info.text.length && ev.locatorCharEnd <= info.text.length) {
        const actual = info.text.slice(ev.locatorCharStart, ev.locatorCharEnd);
        if (actual !== ev.quoteText) {
          out.push({ severity: 'error', path: `${file}#evidences[${i}].quoteText`, message: `引文与原文偏移不匹配：实际「${actual}」` });
        }
      }
    }
  }
  if (quoteTotal > QUOTE_TOTAL_MAX) {
    out.push({ severity: 'error', path: `${file}#evidences`, message: `引文累计 ${quoteTotal} 字超过 ${QUOTE_TOTAL_MAX}` });
  }
  if (totalChars > 0 && quoteTotal / totalChars > QUOTE_RATIO_MAX) {
    out.push({ severity: 'error', path: `${file}#evidences`, message: `引文占正文 ${(quoteTotal / totalChars * 100).toFixed(1)}% 超过 ${QUOTE_RATIO_MAX * 100}%` });
  }
};

const listJson = (dir: string): string[] => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b))
    .map((name) => join(dir, name));
};

export const checkLibrary = (root: string, mode: CheckMode = 'strict'): CheckReport => {
  const issues: Issue[] = [];
  const counts: CheckCounts = { books: 0, observations: 0, evidences: 0, ranks: 0 };

  if (!existsSync(root)) {
    return {
      ok: false,
      mode,
      root,
      issues: [{ severity: 'error', path: root, message: '事实源目录不存在' }],
      counts,
    };
  }

  const readOptional = (name: string): JsonValue | null => {
    const file = join(root, name);
    if (!existsSync(file)) {
      issues.push({ severity: 'error', path: file, message: `缺少必需文件 ${name}` });
      return null;
    }
    try {
      return readJson(file);
    } catch (error) {
      issues.push({ severity: 'error', path: file, message: `JSON 解析失败：${(error as Error).message}` });
      return null;
    }
  };

  const platformsRaw = readOptional('platforms.json');
  const dimensionsRaw = readOptional('dimensions.json');
  const paradigmsRaw = readOptional('paradigms.json');
  const motifsRaw = readOptional('motifs.json');
  const authorsRaw = readOptional('authors.json');

  const platformIds = new Set<string>();
  const boardIds = new Set<string>();
  const boardPlatform = new Map<string, string>();
  const boardPeriodType = new Map<string, 'month' | 'day' | 'week' | 'rolling' | 'unknown'>();
  if (platformsRaw !== null) {
    const parsed = platformsFileSchema.safeParse(platformsRaw);
    if (!parsed.success) {
      issues.push(...describeZodIssues(join(root, 'platforms.json'), parsed.error));
    } else {
      for (const platform of parsed.data.platforms) platformIds.add(platform.id);
      const boardKeys = new Set<string>();
      for (const [index, board] of parsed.data.boards.entries()) {
        const at = `${join(root, 'platforms.json')}#boards[${index}]`;
        if (boardIds.has(board.id)) {
          issues.push({ severity: 'error', path: at, message: `榜单 id 重复：${board.id}` });
        }
        boardIds.add(board.id);
        const uniqueKey = `${board.platformId}|${board.boardKind}|${board.genderChannel}|${board.categoryScope}`;
        if (boardKeys.has(uniqueKey)) {
          issues.push({ severity: 'error', path: at, message: `榜单唯一键重复：${board.platformId}/${board.boardKind}/${board.genderChannel}/${board.categoryScope}` });
        }
        boardKeys.add(uniqueKey);
        boardPlatform.set(board.id, board.platformId);
        boardPeriodType.set(board.id, board.periodType);
        if (!platformIds.has(board.platformId)) {
          issues.push({ severity: 'error', path: at, message: `悬空平台：${board.platformId}` });
        }
      }
    }
  }

  const dims: DimIndex = new Map();
  const dimensionsFile = join(root, 'dimensions.json');
  if (dimensionsRaw !== null) {
    const parsed = dimensionsFileSchema.safeParse(dimensionsRaw);
    if (!parsed.success) {
      issues.push(...describeZodIssues(dimensionsFile, parsed.error));
    } else {
      for (const dim of parsed.data) {
        if (dims.has(dim.id)) {
          issues.push({ severity: 'error', path: `${dimensionsFile}#${dim.id}`, message: '维度 id 重复' });
        }
        dims.set(dim.id, dim);
        if (dim.reviewGuide === null) {
          issues.push({ severity: 'error', path: `${dimensionsFile}#${dim.id}.reviewGuide`, message: '维度必须具备非空 reviewGuide' });
        } else {
          if (dim.reviewGuide.criterion.trim() === '') {
            issues.push({ severity: 'error', path: `${dimensionsFile}#${dim.id}.reviewGuide.criterion`, message: 'reviewGuide.criterion 不得为空' });
          }
          if (dim.reviewGuide.evidence.trim() === '') {
            issues.push({ severity: 'error', path: `${dimensionsFile}#${dim.id}.reviewGuide.evidence`, message: 'reviewGuide.evidence 不得为空' });
          }
          if (dim.reviewGuide.boundary !== null && dim.reviewGuide.boundary.trim() === '') {
            issues.push({ severity: 'error', path: `${dimensionsFile}#${dim.id}.reviewGuide.boundary`, message: 'reviewGuide.boundary 必须非空或为 null' });
          }
        }
        if (dim.valueType === 'enum' && (!dim.options || dim.options.length === 0)) {
          issues.push({ severity: 'error', path: `${join(root, 'dimensions.json')}#${dim.id}.options`, message: 'valueType=enum 时 options 必填且非空' });
        }
        if (dim.valueType === 'enum') {
          if (dim.optionLabels === null) {
            issues.push({ severity: 'error', path: `${join(root, 'dimensions.json')}#${dim.id}.optionLabels`, message: 'valueType=enum 时 optionLabels 必填' });
          } else if (dim.options && dim.options.length > 0) {
            const optionSet = new Set(dim.options);
            const missing = dim.options.filter((option) => dim.optionLabels?.[option] === undefined);
            const extra = Object.keys(dim.optionLabels).filter((key) => !optionSet.has(key));
            if (missing.length > 0 || extra.length > 0) {
              const detail = [
                missing.length > 0 ? `缺少 ${missing.join('/')}` : '',
                extra.length > 0 ? `多余 ${extra.join('/')}` : '',
              ]
                .filter((part) => part !== '')
                .join('；');
              issues.push({
                severity: 'error',
                path: `${join(root, 'dimensions.json')}#${dim.id}.optionLabels`,
                message: `optionLabels 键集合必须与 options 完全一致（${detail}）`,
              });
            }
          }
        } else if (dim.optionLabels !== null) {
          issues.push({ severity: 'error', path: `${join(root, 'dimensions.json')}#${dim.id}.optionLabels`, message: '非 enum 维度的 optionLabels 必须为 null' });
        }
        if (dim.valueType === 'ref' && dim.refTable === null) {
          issues.push({ severity: 'error', path: `${join(root, 'dimensions.json')}#${dim.id}.refTable`, message: 'valueType=ref 时 refTable 必填' });
        }
        if (dim.valueType === 'scale' && dim.range === null) {
          issues.push({ severity: 'error', path: `${join(root, 'dimensions.json')}#${dim.id}.range`, message: 'valueType=scale 时 range 必填' });
        }
      }
      for (const required of REQUIRED_DIMENSIONS) {
        const dim = dims.get(required.id);
        if (!dim) {
          issues.push({ severity: 'error', path: `${dimensionsFile}#${required.id}`, message: `缺少语义必需维度：${required.id}` });
          continue;
        }
        if (dim.valueType !== required.valueType || dim.cardinality !== required.cardinality || dim.refTable !== required.refTable) {
          issues.push({
            severity: 'error',
            path: `${dimensionsFile}#${required.id}`,
            message: `语义必需维度 ${required.id} 必须为 valueType=${required.valueType}、cardinality=${required.cardinality}${required.refTable === null ? '' : `、refTable=${required.refTable}`}`,
          });
        }
      }
    }
  }

  const paradigmIds = new Set<string>();
  if (paradigmsRaw !== null) {
    const parsed = paradigmsFileSchema.safeParse(paradigmsRaw);
    if (!parsed.success) {
      issues.push(...describeZodIssues(join(root, 'paradigms.json'), parsed.error));
    } else {
      for (const p of parsed.data) paradigmIds.add(p.id);
    }
  }

  const motifIds = new Set<string>();
  const motifAxes = new Map<string, MotifAxis>();
  if (motifsRaw !== null) {
    const parsed = motifsFileSchema.safeParse(motifsRaw);
    if (!parsed.success) {
      issues.push(...describeZodIssues(join(root, 'motifs.json'), parsed.error));
    } else {
      const byId = new Map(parsed.data.map((m) => [m.id, m]));
      for (const m of parsed.data) {
        motifIds.add(m.id);
        motifAxes.set(m.id, m.axis);
      }
      for (const m of parsed.data) {
        if (m.parentId === null) continue;
        const parent = byId.get(m.parentId);
        if (!parent) {
          issues.push({ severity: 'error', path: `${join(root, 'motifs.json')}#${m.id}.parentId`, message: `悬空父级：${m.parentId}` });
        } else if (parent.parentId !== null) {
          issues.push({ severity: 'error', path: `${join(root, 'motifs.json')}#${m.id}.parentId`, message: '父子层级不得超过两级' });
        }
      }
    }
  }

  if (authorsRaw !== null) {
    const parsed = authorsFileSchema.safeParse(authorsRaw);
    if (!parsed.success) {
      issues.push(...describeZodIssues(join(root, 'authors.json'), parsed.error));
    } else {
      const nameOwners = new Map<string, string>();
      const platformAuthorOwners = new Map<string, string>();
      for (const author of parsed.data) {
        const nameOwner = nameOwners.get(author.name);
        if (nameOwner !== undefined && nameOwner !== author.id) {
          issues.push({
            severity: 'error',
            path: `${join(root, 'authors.json')}#${author.id}.name`,
            message: `作者名重复：「${author.name}」已属于 ${nameOwner}`,
          });
        } else {
          nameOwners.set(author.name, author.id);
        }
        for (const [platformId, platformAuthorId] of Object.entries(author.platformAuthorIds)) {
          const key = `${platformId}:${platformAuthorId}`;
          const owner = platformAuthorOwners.get(key);
          if (owner !== undefined && owner !== author.id) {
            issues.push({
              severity: 'error',
              path: `${join(root, 'authors.json')}#${author.id}.platformAuthorIds`,
              message: `平台作者 id 重复：${key} 同时属于 ${owner} 与 ${author.id}`,
            });
          } else {
            platformAuthorOwners.set(key, author.id);
          }
        }
      }
    }
  }

  const bookPlatform = new Map<string, { platformId: string; platformBookId: string }>();
  const platformBookOwners = new Map<string, string>();

  const bookFiles = listJson(join(root, 'books'));
  const authorIds = new Set<string>();
  if (authorsRaw !== null) {
    const parsed = authorsFileSchema.safeParse(authorsRaw);
    if (parsed.success) for (const a of parsed.data) authorIds.add(a.id);
  }
  for (const file of bookFiles) {
    let raw: unknown;
    try {
      raw = readJson(file);
    } catch (error) {
      issues.push({ severity: 'error', path: file, message: `JSON 解析失败：${(error as Error).message}` });
      continue;
    }
    scanReservedKeys(file, raw, '', issues);
    checkBookFile(root, file, raw, { root, dims, paradigmIds, motifIds, motifAxes, platformIds, mode, out: issues, counts });
    const parsed = bookFileSchema.safeParse(raw);
    if (parsed.success) {
      const book = parsed.data.book;
      bookPlatform.set(book.id, { platformId: book.platformId, platformBookId: book.platformBookId });
      if (book.platformBookId !== '') {
        const key = `${book.platformId}:${book.platformBookId}`;
        const owner = platformBookOwners.get(key);
        if (owner !== undefined && owner !== book.id) {
          issues.push({
            severity: 'error',
            path: `${file}#book.platformBookId`,
            message: `平台书籍 id 重复：${key} 同时属于 ${owner} 与 ${book.id}`,
          });
        } else {
          platformBookOwners.set(key, book.id);
        }
      }
      if (authorIds.size > 0) {
        for (const [i, entry] of parsed.data.authors.entries()) {
          if (!authorIds.has(entry.authorId)) {
            issues.push({ severity: 'error', path: `${file}#authors[${i}].authorId`, message: `悬空作者：${entry.authorId}` });
          }
        }
      }
    }
  }

  for (const file of listJson(join(root, 'ranks'))) {
    let raw: unknown;
    try {
      raw = readJson(file);
    } catch (error) {
      issues.push({ severity: 'error', path: file, message: `JSON 解析失败：${(error as Error).message}` });
      continue;
    }
    scanReservedKeys(file, raw, '', issues);
    const parsed = rankFileSchema.safeParse(raw);
    if (!parsed.success) {
      issues.push(...describeZodIssues(file, parsed.error));
      continue;
    }
    counts.ranks += parsed.data.records.length;
    if (boardIds.size > 0 && !boardIds.has(parsed.data.boardId)) {
      issues.push({ severity: 'error', path: `${file}#boardId`, message: `悬空榜单：${parsed.data.boardId}` });
    }
    const boardPlatformId = boardPlatform.get(parsed.data.boardId);
    const expectedKey = snapshotKeyOf(parsed.data);
    const expectedFileName = `${parsed.data.boardId}-${expectedKey}.json`;
    if (basename(file) !== expectedFileName) {
      issues.push({ severity: 'error', path: `${file}#periodKey`, message: `快照文件名与内容不一致：应为 ${expectedFileName}` });
    }
    const boardPeriod = boardPeriodType.get(parsed.data.boardId);
    if (
      boardPeriod !== undefined &&
      !isValidSnapshotKeyPair({ boardPeriodType: boardPeriod, periodKey: parsed.data.periodKey, snapshotDate: parsed.data.snapshotDate })
    ) {
      issues.push({
        severity: 'error',
        path: `${file}#periodKey`,
        message: `快照周期与榜单周期类型不一致：榜单 ${boardPeriod}`,
      });
    }
    if (parsed.data.periodKey !== null && periodTypeOfKey(parsed.data.periodKey) === null) {
      issues.push({ severity: 'error', path: `${file}#periodKey`, message: '期号格式或日历不合法' });
    }
    const seenRecords = new Set<string>();
    for (const [i, record] of parsed.data.records.entries()) {
      const at = (suffix: string) => `${file}#records[${i}].${suffix}`;
      const identity = `${record.platformBookId}|${record.sourceKind}`;
      if (seenRecords.has(identity)) {
        issues.push({ severity: 'error', path: at('platformBookId'), message: `重复记录：同一本书在同一来源重复（${identity}）` });
      } else {
        seenRecords.add(identity);
      }
      if (record.boardId !== parsed.data.boardId) {
        issues.push({ severity: 'error', path: at('boardId'), message: '记录榜单与文件名不一致' });
      }
      if (record.periodKey !== null && record.periodKey !== parsed.data.periodKey) {
        issues.push({ severity: 'error', path: at('periodKey'), message: '记录期号与文件名不一致' });
      }
      if (record.rank === null && record.rankBucket === null) {
        issues.push({ severity: 'error', path: at('rank'), message: 'rank 与 rankBucket 至少一个非空' });
      }
      if (record.rank !== null && record.rankBucket !== null) {
        issues.push({ severity: 'error', path: at('rankBucket'), message: 'rank 非空时 rankBucket 必须为 null' });
      }
      if (record.bookId !== null) {
        const book = bookPlatform.get(record.bookId);
        if (book === undefined) {
          issues.push({ severity: 'error', path: at('bookId'), message: `悬空书：${record.bookId}` });
        } else {
          if (boardPlatformId !== undefined && book.platformId !== boardPlatformId) {
            issues.push({ severity: 'error', path: at('bookId'), message: `跨平台绑定：榜单属于 ${boardPlatformId}，书目属于 ${book.platformId}` });
          }
          if (book.platformBookId !== record.platformBookId) {
            issues.push({
              severity: 'error',
              path: at('platformBookId'),
              message: `平台书籍 id 不一致：记录 ${record.platformBookId}，书目 ${book.platformBookId}`,
            });
          }
        }
      } else if (boardPlatformId !== undefined) {
        const owner = platformBookOwners.get(`${boardPlatformId}:${record.platformBookId}`);
        if (owner !== undefined) {
          issues.push({ severity: 'warning', path: at('bookId'), message: `可绑定但未绑定：应指向 ${owner}` });
        }
      }
    }
  }

  if (mode === 'ci') {
    issues.push({ severity: 'warning', path: root, message: '语料相关检查已跳过（--ci）' });
  }

  return {
    ok: issues.every((issue) => issue.severity !== 'error'),
    mode,
    root,
    issues,
    counts,
  };
};

export const formatReport = (report: CheckReport): string => {
  const lines: string[] = [];
  lines.push(`数据校验 [${report.mode}] root=${report.root}`);
  lines.push(`书目 ${report.counts.books} · 观测 ${report.counts.observations} · 引文 ${report.counts.evidences} · 名次 ${report.counts.ranks}`);
  for (const issue of report.issues) {
    lines.push(`${issue.severity === 'error' ? 'ERROR' : 'WARN '} ${issue.path} — ${issue.message}`);
  }
  lines.push(report.ok ? '结论：通过' : '结论：失败');
  return lines.join('\n');
};
