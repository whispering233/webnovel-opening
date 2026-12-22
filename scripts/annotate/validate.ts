import { expectedMotifAxis, type BookFile, type Dimension, type Motif, type Paradigm } from '../../packages/schema/src/index.ts';
import { countNonWhitespace } from '../split/text.ts';
import {
  parseAnnotationDraft,
  type DraftEvidenceInput,
  type DraftIssue,
  type DraftObservationInput,
} from './draft-schema.ts';

export type ValidationIssue = DraftIssue & { code?: 'missing-corpus' | 'stale-corpus' };

export type NormalizedEvidence = {
  quoteText: string;
  locatorChapter: number;
  locatorCharStart: number;
  locatorCharEnd: number;
  chapterSha256: string;
  sourceRef: string;
  quoteKind: 'evidence' | 'counter' | 'illustration';
  notes: string | null;
};

export type NormalizedObservation = {
  dimensionId: string;
  state: 'assessed' | 'absent' | 'na';
  value: string | number | boolean | null;
  fromChapter: number | null;
  fromChar: number | null;
  fromCumulativeChar: number | null;
  toChapter: number | null;
  toChar: number | null;
  toCumulativeChar: number | null;
  note: string | null;
  confidence: 'high' | 'medium' | 'low';
  annotatedAt: string;
  evidences: NormalizedEvidence[];
};

export type NormalizedDraft = {
  bookId: string;
  producer: string;
  createdAt: string;
  observations: NormalizedObservation[];
  warnings: string[];
};

export type ValidationContext = {
  bookId: string;
  bookFile: BookFile;
  dimensions: Dimension[];
  paradigms: Paradigm[];
  motifs: Motif[];
  chapterTexts: Map<number, string>;
  now?: string;
};

export type ValidationResult =
  | { ok: true; draft: NormalizedDraft }
  | { ok: false; issues: ValidationIssue[] };

const QUOTE_TOTAL_MAX = 3000;
const QUOTE_RATIO_MAX = 0.03;

const resolveCoordinate = (input: {
  chapterIndex: number | null;
  offset: number | null;
  declared: number | null;
  fieldPrefix: 'from' | 'to';
  path: string;
  context: ValidationContext;
  issues: ValidationIssue[];
}): number | null => {
  const { chapterIndex, offset, declared, fieldPrefix, path, context, issues } = input;
  if (chapterIndex === null || offset === null) return null;
  const chapter = context.bookFile.chapters.find((entry) => entry.index === chapterIndex);
  if (!chapter) {
    issues.push({ path: `${path}.${fieldPrefix}Chapter`, message: `第 ${chapterIndex} 章不存在于事实源` });
    return null;
  }
  const text = context.chapterTexts.get(chapterIndex);
  if (text === undefined) {
    issues.push({
      path: `${path}.${fieldPrefix}Chapter`,
      message: `缺少第 ${chapterIndex} 章本机样本（${chapter.fileName}）；请先完成切章`,
      code: 'missing-corpus',
    });
    return null;
  }
  const maxLength = Math.min(chapter.charLength, text.length);
  if (offset < 0 || offset > maxLength) {
    issues.push({
      path: `${path}.${fieldPrefix}Char`,
      message: `偏移 ${offset} 超出第 ${chapterIndex} 章长度 ${maxLength}`,
    });
    return null;
  }
  const previous = chapterIndex === 1 ? 0 : context.bookFile.chapters.find((entry) => entry.index === chapterIndex - 1)?.cumulativeCharCount;
  if (previous === undefined) {
    issues.push({ path: `${path}.${fieldPrefix}Chapter`, message: `缺少第 ${chapterIndex - 1} 章的累计字数` });
    return null;
  }
  const actual = previous + countNonWhitespace(text.slice(0, offset));
  if (declared !== null && declared !== actual) {
    issues.push({
      path: `${path}.${fieldPrefix}CumulativeChar`,
      message: `累计坐标与公式不符：应为 ${actual}，实际 ${declared}`,
    });
  }
  return actual;
};

const validateValue = (input: {
  item: NormalizedObservation;
  dim: Dimension;
  path: string;
  context: ValidationContext;
  issues: ValidationIssue[];
}): void => {
  const { item, dim, path, context, issues } = input;
  const value = item.value;
  if (dim.valueType === 'position') {
    if (value !== null) issues.push({ path: `${path}.value`, message: 'position 型维度的 value 必须为 null' });
    return;
  }
  if (value === null) {
    issues.push({ path: `${path}.value`, message: `valueType=${dim.valueType} 在 assessed 状态下必须给出 value` });
    return;
  }
  if (dim.valueType === 'enum') {
    if (typeof value !== 'string' || !dim.options?.includes(value)) {
      issues.push({ path: `${path}.value`, message: `取值 "${String(value)}" 不在 options 内` });
    }
    return;
  }
  if (dim.valueType === 'ref') {
    const pool = dim.refTable === 'paradigm' ? new Set(context.paradigms.map((entry) => entry.id)) : new Set(context.motifs.map((entry) => entry.id));
    if (typeof value !== 'string' || !pool.has(value)) {
      issues.push({ path: `${path}.value`, message: `ref 值 "${String(value)}" 不在 ${dim.refTable ?? 'ref'} 字典内` });
      return;
    }
    const expectedAxis = dim.refTable === 'motif' ? expectedMotifAxis(dim.id) : null;
    if (expectedAxis !== null) {
      const motif = context.motifs.find((entry) => entry.id === value);
      if (motif && motif.axis !== expectedAxis) {
        issues.push({ path: `${path}.value`, message: `维度 ${dim.id} 只接受 axis=${expectedAxis} 的 motif，${value} 的 axis=${motif.axis}` });
      }
    }
    return;
  }
  if (dim.valueType === 'boolean') {
    if (typeof value !== 'boolean') issues.push({ path: `${path}.value`, message: 'boolean 型维度必须为布尔值' });
    return;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    issues.push({ path: `${path}.value`, message: `${dim.valueType} 型维度必须为数字` });
    return;
  }
  if (dim.valueType === 'number' && !Number.isInteger(value)) {
    issues.push({ path: `${path}.value`, message: 'number 型维度必须为整数' });
  } else if (dim.valueType === 'ratio' && (value < 0 || value > 1)) {
    issues.push({ path: `${path}.value`, message: 'ratio 必须在 0–1 之间' });
  } else if (dim.valueType === 'scale' && dim.range && (value < dim.range.min || value > dim.range.max)) {
    issues.push({ path: `${path}.value`, message: `scale 超出 range ${dim.range.min}–${dim.range.max}` });
  }
};

const validateObservationPositions = (input: {
  item: NormalizedObservation;
  dim: Dimension;
  path: string;
  context: ValidationContext;
  issues: ValidationIssue[];
}): void => {
  const { item, dim, path, context, issues } = input;
  const fromPresent = item.fromChapter !== null || item.fromChar !== null || item.fromCumulativeChar !== null;
  const toPresent = item.toChapter !== null || item.toChar !== null || item.toCumulativeChar !== null;

  if (item.state !== 'assessed') {
    if (item.value !== null) {
      issues.push({ path: `${path}.value`, message: `state=${item.state} 时 value 必须为 null` });
    }
    if (fromPresent || toPresent) {
      issues.push({ path: `${path}.fromChapter`, message: `state=${item.state} 时六个位置字段必须全空` });
    }
    return;
  }

  validateValue({ item, dim, path, context, issues });

  if (fromPresent && (item.fromChapter === null || item.fromChar === null)) {
    issues.push({
      path: `${path}.fromChapter`,
      message: '起点位置字段必须成组填写（fromChapter/fromChar/fromCumulativeChar）',
    });
  }
  if (dim.valueType === 'position' && !fromPresent) {
    issues.push({ path: `${path}.fromChapter`, message: 'position 型维度在 assessed 状态下必须给出起始章' });
  }
  if (toPresent) {
    if (!fromPresent) {
      issues.push({ path: `${path}.toChapter`, message: '区间观测必须同时填写 from* 与 to*' });
    }
    if (item.toChapter === null || item.toChar === null) {
      issues.push({
        path: `${path}.toChapter`,
        message: '终点位置字段必须成组填写（toChapter/toChar/toCumulativeChar）',
      });
    }
  }

  if (item.fromChapter !== null && item.fromChar !== null) {
    item.fromCumulativeChar = resolveCoordinate({
      chapterIndex: item.fromChapter,
      offset: item.fromChar,
      declared: item.fromCumulativeChar,
      fieldPrefix: 'from',
      path,
      context,
      issues,
    });
  }
  if (toPresent && item.toChapter !== null && item.toChar !== null) {
    item.toCumulativeChar = resolveCoordinate({
      chapterIndex: item.toChapter,
      offset: item.toChar,
      declared: item.toCumulativeChar,
      fieldPrefix: 'to',
      path,
      context,
      issues,
    });
  }

  if (item.fromChapter !== null && item.toChapter !== null) {
    if (item.toChapter < item.fromChapter) {
      issues.push({ path: `${path}.toChapter`, message: `结束章 ${item.toChapter} 早于起始章 ${item.fromChapter}` });
    } else if (
      item.toChapter === item.fromChapter &&
      item.fromChar !== null &&
      item.toChar !== null &&
      item.toChar < item.fromChar
    ) {
      issues.push({ path: `${path}.toChar`, message: '同一章内结束偏移早于起始偏移' });
    }
  }
  if (
    item.fromCumulativeChar !== null &&
    item.toCumulativeChar !== null &&
    item.toCumulativeChar < item.fromCumulativeChar
  ) {
    issues.push({ path: `${path}.toCumulativeChar`, message: '累计坐标顺序错误：结束坐标早于起始坐标' });
  }
};

const validateEvidences = (input: {
  evidences: DraftEvidenceInput[];
  path: string;
  context: ValidationContext;
  issues: ValidationIssue[];
}): number => {
  const { evidences, path, context, issues } = input;
  const chapters = new Map(context.bookFile.chapters.map((entry) => [entry.index, entry]));
  let total = 0;
  for (const [index, evidence] of evidences.entries()) {
    const at = `${path}.evidences[${index}]`;
    total += evidence.quoteText.length;
    if (evidence.sourceRef.trim().length === 0) {
      issues.push({ path: `${at}.sourceRef`, message: 'sourceRef 不得为空' });
    }
    const chapter = chapters.get(evidence.locatorChapter);
    if (!chapter) {
      issues.push({ path: `${at}.locatorChapter`, message: `章节不存在：${evidence.locatorChapter}` });
      continue;
    }
    const text = context.chapterTexts.get(evidence.locatorChapter);
    if (text === undefined) {
      issues.push({
        path: `${at}.locatorChapter`,
        message: `缺少第 ${evidence.locatorChapter} 章本机样本（${chapter.fileName}）；请先完成切章`,
        code: 'missing-corpus',
      });
      continue;
    }
    const maxLength = Math.min(chapter.charLength, text.length);
    if (evidence.locatorCharStart > maxLength) {
      issues.push({
        path: `${at}.locatorCharStart`,
        message: `起始偏移 ${evidence.locatorCharStart} 超出第 ${evidence.locatorChapter} 章长度 ${maxLength}`,
      });
    }
    if (evidence.locatorCharEnd > maxLength) {
      issues.push({
        path: `${at}.locatorCharEnd`,
        message: `结束偏移 ${evidence.locatorCharEnd} 超出第 ${evidence.locatorChapter} 章长度 ${maxLength}`,
      });
    }
    if (evidence.locatorCharEnd <= evidence.locatorCharStart) {
      issues.push({ path: `${at}.locatorCharEnd`, message: '结束偏移必须大于起始偏移' });
    }
    if (evidence.chapterSha256 !== chapter.sha256) {
      issues.push({
        path: `${at}.chapterSha256`,
        message: `chapterSha256 与第 ${evidence.locatorChapter} 章事实源不一致`,
      });
    }
    if (
      evidence.locatorCharStart <= maxLength &&
      evidence.locatorCharEnd <= maxLength &&
      evidence.locatorCharEnd > evidence.locatorCharStart &&
      text.slice(evidence.locatorCharStart, evidence.locatorCharEnd) !== evidence.quoteText
    ) {
      issues.push({
        path: `${at}.quoteText`,
        message: `引文与第 ${evidence.locatorChapter} 章偏移 ${evidence.locatorCharStart}–${evidence.locatorCharEnd} 的原文不匹配`,
      });
    }
  }
  return total;
};

const normalizeObservation = (raw: DraftObservationInput, createdAt: string): NormalizedObservation => ({
  dimensionId: raw.dimensionId,
  state: raw.state,
  value: raw.value ?? null,
  fromChapter: raw.fromChapter ?? null,
  fromChar: raw.fromChar ?? null,
  fromCumulativeChar: raw.fromCumulativeChar ?? null,
  toChapter: raw.toChapter ?? null,
  toChar: raw.toChar ?? null,
  toCumulativeChar: raw.toCumulativeChar ?? null,
  note: raw.note ?? null,
  confidence: raw.confidence,
  annotatedAt: raw.annotatedAt ?? createdAt.slice(0, 10),
  evidences: (raw.evidences ?? []).map((evidence) => ({
    quoteText: evidence.quoteText,
    locatorChapter: evidence.locatorChapter,
    locatorCharStart: evidence.locatorCharStart,
    locatorCharEnd: evidence.locatorCharEnd,
    chapterSha256: evidence.chapterSha256,
    sourceRef: evidence.sourceRef,
    quoteKind: evidence.quoteKind ?? 'evidence',
    notes: evidence.notes ?? null,
  })),
});

export const validateDraft = (input: { raw: unknown; context: ValidationContext }): ValidationResult => {
  const parsed = parseAnnotationDraft(input.raw);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  const { context } = input;
  const issues: ValidationIssue[] = [];
  if (parsed.draft.bookId !== context.bookId) {
    issues.push({
      path: 'bookId',
      message: `草稿 bookId=${parsed.draft.bookId} 与 --book=${context.bookId} 不一致`,
    });
  }
  if (!context.bookFile.novelSource || context.bookFile.chapters.length === 0) {
    issues.push({
      path: 'book',
      message: `该书事实源缺少 novelSource/chapters；请先完成切章`,
      code: 'missing-corpus',
    });
    return { ok: false, issues };
  }

  const dimMap = new Map(context.dimensions.map((dimension) => [dimension.id, dimension]));
  const singleSeen = new Map<string, number>();
  const createdAt = parsed.draft.createdAt ?? context.now ?? new Date().toISOString();
  const observations: NormalizedObservation[] = [];
  let draftQuoteTotal = 0;

  for (const [index, rawObservation] of parsed.draft.observations.entries()) {
    const path = `observations[${index}]`;
    const item = normalizeObservation(rawObservation, createdAt);
    const dim = dimMap.get(item.dimensionId);
    if (!dim) {
      issues.push({ path: `${path}.dimensionId`, message: `未知维度：${item.dimensionId}` });
    } else {
      if (dim.cardinality === 'single') {
        const seen = singleSeen.get(item.dimensionId);
        if (seen !== undefined) {
          issues.push({ path: `${path}.dimensionId`, message: `单值维度 ${item.dimensionId} 重复（首见于 observations[${seen}]）` });
        } else {
          singleSeen.set(item.dimensionId, index);
        }
      }
      validateObservationPositions({ item, dim, path, context, issues });
    }
    draftQuoteTotal += validateEvidences({ evidences: rawObservation.evidences ?? [], path, context, issues });
    observations.push(item);
  }

  const existingQuoteTotal = context.bookFile.evidences.reduce((sum, evidence) => sum + evidence.quoteText.length, 0);
  const totalQuote = existingQuoteTotal + draftQuoteTotal;
  if (totalQuote > QUOTE_TOTAL_MAX) {
    issues.push({ path: 'evidences', message: `单本引文累计 ${totalQuote} 字超过 ${QUOTE_TOTAL_MAX} 字` });
  }
  const bodyChars =
    context.bookFile.novelSource?.sampledCharCount ??
    context.bookFile.chapters.reduce((sum, chapter) => sum + chapter.charCount, 0);
  if (bodyChars > 0 && totalQuote / bodyChars > QUOTE_RATIO_MAX) {
    issues.push({
      path: 'evidences',
      message: `单本引文累计 ${totalQuote} 字占正文 ${((totalQuote / bodyChars) * 100).toFixed(2)}% 超过 ${QUOTE_RATIO_MAX * 100}%`,
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    draft: {
      bookId: parsed.draft.bookId,
      producer: parsed.draft.producer,
      createdAt,
      observations,
      warnings: [],
    },
  };
};
