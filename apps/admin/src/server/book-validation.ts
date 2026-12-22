import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bookFileSchema, dimensionsFileSchema, expectedMotifAxis, motifsFileSchema, paradigmsFileSchema, type BookFile, type Dimension, type Motif, type Paradigm } from '@webnovel/schema';
import { countNonWhitespace } from '../../../../scripts/split/text.ts';
import { formatPath, sha256Text } from './io.ts';

export type BookValidationIssue = {
  path: string;
  message: string;
  kind?: 'unknown-dimension' | 'corpus';
};

export type BookValidationResult =
  | { ok: true; bookFile: BookFile; updatedAt: string }
  | { ok: false; code: '1003' | '1004' | '1005'; issues: BookValidationIssue[]; hint?: string };

const RESERVED_KEYS = new Set(['content', 'body', 'text', 'raw']);
const QUOTE_TOTAL_MAX = 3000;
const QUOTE_RATIO_MAX = 0.03;

type ChapterInfo = {
  index: number;
  charLength: number;
  charCount: number;
  cumulativeStart: number;
  cumulativeEnd: number;
  sha256: string;
  fileName: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const scanReservedKeys = (node: unknown, path: string, issues: BookValidationIssue[]): void => {
  if (Array.isArray(node)) {
    node.forEach((child, index) => scanReservedKeys(child, `${path}[${index}]`, issues));
    return;
  }
  if (!isRecord(node)) return;
  for (const [key, value] of Object.entries(node)) {
    const childPath = path ? `${path}.${key}` : key;
    if (RESERVED_KEYS.has(key)) {
      issues.push({ path: childPath, message: `保留字 "${key}" 不得出现在事实源中` });
    }
    scanReservedKeys(value, childPath, issues);
  }
};

const loadDictionaries = (root: string): { ok: true; dimensions: Dimension[]; paradigms: Paradigm[]; motifs: Motif[] } | { ok: false; issues: BookValidationIssue[] } => {
  const libraryRoot = join(root, 'data', 'library');
  const issues: BookValidationIssue[] = [];
  const read = (name: string): unknown | null => {
    const path = join(libraryRoot, name);
    if (!existsSync(path)) {
      issues.push({ path, message: `缺少字典文件 ${name}` });
      return null;
    }
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch (error) {
      issues.push({ path, message: `读取 ${name} 失败：${(error as Error).message}` });
      return null;
    }
  };
  const dimensionsRaw = read('dimensions.json');
  const paradigmsRaw = read('paradigms.json');
  const motifsRaw = read('motifs.json');
  if (issues.length > 0 || dimensionsRaw === null || paradigmsRaw === null || motifsRaw === null) {
    return { ok: false, issues };
  }
  const dimensions = dimensionsFileSchema.safeParse(dimensionsRaw);
  const paradigms = paradigmsFileSchema.safeParse(paradigmsRaw);
  const motifs = motifsFileSchema.safeParse(motifsRaw);
  for (const [name, parsed] of [
    ['dimensions.json', dimensions],
    ['paradigms.json', paradigms],
    ['motifs.json', motifs],
  ] as const) {
    if (!parsed.success) {
      issues.push({ path: join(libraryRoot, name), message: `字典 schema 校验失败：${parsed.error.issues[0]?.message ?? '未知错误'}` });
    }
  }
  if (!dimensions.success || !paradigms.success || !motifs.success) return { ok: false, issues };
  return { ok: true, dimensions: dimensions.data, paradigms: paradigms.data, motifs: motifs.data };
};

const chapterInfoMap = (book: BookFile, issues: BookValidationIssue[]): Map<number, ChapterInfo> => {
  const map = new Map<number, ChapterInfo>();
  let running = 0;
  for (const [index, chapter] of book.chapters.entries()) {
    if (chapter.index !== index + 1) {
      issues.push({ path: `chapters[${index}].index`, message: `章号应为 ${index + 1}，实际 ${chapter.index}` });
    }
    if (map.has(chapter.index)) {
      issues.push({ path: `chapters[${index}].index`, message: `章号重复：${chapter.index}` });
    }
    const expectedName = `${String(chapter.index).padStart(2, '0')}.txt`;
    if (chapter.fileName !== expectedName) {
      issues.push({ path: `chapters[${index}].fileName`, message: `应为 ${expectedName}` });
    }
    const start = running;
    running += chapter.charCount;
    if (chapter.cumulativeCharCount !== running) {
      issues.push({ path: `chapters[${index}].cumulativeCharCount`, message: `累计字数应为 ${running}，实际 ${chapter.cumulativeCharCount}` });
    }
    map.set(chapter.index, {
      index: chapter.index,
      charLength: chapter.charLength,
      charCount: chapter.charCount,
      cumulativeStart: start,
      cumulativeEnd: running,
      sha256: chapter.sha256,
      fileName: chapter.fileName,
    });
  }
  return map;
};

const validateValue = (input: {
  value: BookFile['observations'][number]['value'];
  dim: Dimension;
  path: string;
  paradigms: Paradigm[];
  motifs: Motif[];
  issues: BookValidationIssue[];
}): void => {
  const { value, dim, path, paradigms, motifs, issues } = input;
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
    const pool = dim.refTable === 'paradigm' ? new Set(paradigms.map((item) => item.id)) : new Set(motifs.map((item) => item.id));
    if (typeof value !== 'string' || !pool.has(value)) {
      issues.push({ path: `${path}.value`, message: `ref 值 "${String(value)}" 不在 ${dim.refTable ?? 'ref'} 字典内` });
      return;
    }
    const expectedAxis = dim.refTable === 'motif' ? expectedMotifAxis(dim.id) : null;
    if (expectedAxis !== null) {
      const motif = motifs.find((item) => item.id === value);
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
  observation: BookFile['observations'][number];
  dim: Dimension | undefined;
  path: string;
  chapters: Map<number, ChapterInfo>;
  issues: BookValidationIssue[];
}): void => {
  const { observation, dim, path, chapters, issues } = input;
  const fromFields = [observation.fromChapter, observation.fromChar, observation.fromCumulativeChar];
  const toFields = [observation.toChapter, observation.toChar, observation.toCumulativeChar];
  const fromAny = fromFields.some((value) => value !== null);
  const toAny = toFields.some((value) => value !== null);

  if (observation.state !== 'assessed') {
    if (observation.value !== null) {
      issues.push({ path: `${path}.value`, message: `state=${observation.state} 时 value 必须为 null` });
    }
    if (fromAny || toAny) {
      issues.push({ path: `${path}.fromChapter`, message: `state=${observation.state} 时六个位置字段必须全空` });
    }
    return;
  }

  if (dim?.valueType === 'position' && observation.fromChapter === null) {
    issues.push({ path: `${path}.fromChapter`, message: 'position 型维度在 assessed 状态下必须给出起始章' });
  }
  if (fromAny && fromFields.some((value) => value === null)) {
    issues.push({ path: `${path}.fromChapter`, message: '起点位置字段必须成组填写（fromChapter/fromChar/fromCumulativeChar）' });
  }
  if (toAny && toFields.some((value) => value === null)) {
    issues.push({ path: `${path}.toChapter`, message: '终点位置字段必须成组填写（toChapter/toChar/toCumulativeChar）' });
  }
  if (toAny && !fromAny) {
    issues.push({ path: `${path}.toChapter`, message: '区间观测必须同时填写 from* 与 to*' });
  }

  const checkPoint = (point: 'from' | 'to'): void => {
    const chapterNo = point === 'from' ? observation.fromChapter : observation.toChapter;
    const offset = point === 'from' ? observation.fromChar : observation.toChar;
    const cumulative = point === 'from' ? observation.fromCumulativeChar : observation.toCumulativeChar;
    if (chapterNo === null) return;
    const chapter = chapters.get(chapterNo);
    if (!chapter) {
      issues.push({ path: `${path}.${point}Chapter`, message: `第 ${chapterNo} 章不存在于事实源` });
      return;
    }
    if (offset !== null && offset > chapter.charLength) {
      issues.push({ path: `${path}.${point}Char`, message: `偏移 ${offset} 超出第 ${chapterNo} 章的 charLength ${chapter.charLength}` });
    }
    if (cumulative !== null && (cumulative < chapter.cumulativeStart || cumulative > chapter.cumulativeEnd)) {
      issues.push({
        path: `${path}.${point}CumulativeChar`,
        message: `累计坐标 ${cumulative} 不在第 ${chapterNo} 章范围 [${chapter.cumulativeStart}, ${chapter.cumulativeEnd}]`,
      });
    }
  };
  checkPoint('from');
  checkPoint('to');

  if (observation.fromChapter !== null && observation.toChapter !== null) {
    if (observation.toChapter < observation.fromChapter) {
      issues.push({ path: `${path}.toChapter`, message: `结束章 ${observation.toChapter} 早于起始章 ${observation.fromChapter}` });
    } else if (
      observation.toChapter === observation.fromChapter &&
      observation.fromChar !== null &&
      observation.toChar !== null &&
      observation.toChar < observation.fromChar
    ) {
      issues.push({ path: `${path}.toChar`, message: '同一章内结束偏移早于起始偏移' });
    }
  }
  if (
    observation.fromCumulativeChar !== null &&
    observation.toCumulativeChar !== null &&
    observation.toCumulativeChar < observation.fromCumulativeChar
  ) {
    issues.push({ path: `${path}.toCumulativeChar`, message: '累计坐标顺序错误：结束坐标早于起始坐标' });
  }
};

const validateSemantic = (input: {
  book: BookFile;
  dimensions: Dimension[];
  paradigms: Paradigm[];
  motifs: Motif[];
}): { issues: BookValidationIssue[]; chapters: Map<number, ChapterInfo> } => {
  const { book, dimensions, paradigms, motifs } = input;
  const issues: BookValidationIssue[] = [];
  const dims = new Map(dimensions.map((dimension) => [dimension.id, dimension]));
  const chapters = chapterInfoMap(book, issues);
  const observationIds = new Set<string>();
  const evidenceIds = new Set<string>();
  const singleSeen = new Map<string, string>();

  for (const [index, observation] of book.observations.entries()) {
    const path = `observations[${index}]`;
    if (observationIds.has(observation.id)) {
      issues.push({ path: `${path}.id`, message: `观测 id 重复：${observation.id}` });
    }
    observationIds.add(observation.id);
    const dim = dims.get(observation.dimensionId);
    if (!dim) {
      issues.push({ path: `${path}.dimensionId`, message: `未声明的维度：${observation.dimensionId}`, kind: 'unknown-dimension' });
    } else {
      if (dim.cardinality === 'single') {
        const seen = singleSeen.get(observation.dimensionId);
        if (seen !== undefined) {
          issues.push({ path: `${path}.dimensionId`, message: `单值维度 ${observation.dimensionId} 重复（首见于 ${seen}）` });
        } else {
          singleSeen.set(observation.dimensionId, observation.id);
        }
      }
      if (observation.state === 'assessed' || observation.state === 'absent' || observation.state === 'na') {
        if (observation.state === 'assessed') {
          validateValue({ value: observation.value, dim, path, paradigms, motifs, issues });
        }
      }
    }
    validateObservationPositions({ observation, dim, path, chapters, issues });
  }

  for (const [index, evidence] of book.evidences.entries()) {
    const path = `evidences[${index}]`;
    if (evidenceIds.has(evidence.id)) {
      issues.push({ path: `${path}.id`, message: `证据 id 重复：${evidence.id}` });
    }
    evidenceIds.add(evidence.id);
    if (!observationIds.has(evidence.observationId)) {
      issues.push({ path: `${path}.observationId`, message: `悬空观测：${evidence.observationId}` });
    }
    if (evidence.sourceRef.trim().length === 0) {
      issues.push({ path: `${path}.sourceRef`, message: 'sourceRef 不得为空' });
    }
    const chapter = chapters.get(evidence.locatorChapter);
    if (!chapter) {
      issues.push({ path: `${path}.locatorChapter`, message: `章节不存在：${evidence.locatorChapter}` });
      continue;
    }
    if (evidence.locatorCharEnd > chapter.charLength) {
      issues.push({ path: `${path}.locatorCharEnd`, message: `偏移超出 charLength ${chapter.charLength}` });
    }
    if (evidence.locatorCharEnd <= evidence.locatorCharStart) {
      issues.push({ path: `${path}.locatorCharEnd`, message: '结束偏移必须大于起始偏移' });
    }
    if (evidence.chapterSha256 !== chapter.sha256) {
      issues.push({ path: `${path}.chapterSha256`, message: 'chapterSha256 与对应章节不一致' });
    }
  }

  const quoteTotal = book.evidences.reduce((sum, evidence) => sum + evidence.quoteText.length, 0);
  if (quoteTotal > QUOTE_TOTAL_MAX) {
    issues.push({ path: 'evidences', message: `引文累计 ${quoteTotal} 字超过 ${QUOTE_TOTAL_MAX}` });
  }
  const bodyChars =
    book.novelSource?.sampledCharCount ??
    book.chapters.reduce((sum, chapter) => sum + chapter.charCount, 0);
  if (bodyChars > 0 && quoteTotal / bodyChars > QUOTE_RATIO_MAX) {
    issues.push({
      path: 'evidences',
      message: `引文占正文 ${((quoteTotal / bodyChars) * 100).toFixed(1)}% 超过 ${QUOTE_RATIO_MAX * 100}%`,
    });
  }
  return { issues, chapters };
};

const validateCorpus = (input: {
  root: string;
  bookId: string;
  book: BookFile;
  chapters: Map<number, ChapterInfo>;
}): { issues: BookValidationIssue[]; hint?: string } => {
  const { root, bookId, book, chapters } = input;
  const needsCorpus =
    book.observations.some(
      (observation) =>
        observation.fromChapter !== null ||
        observation.fromChar !== null ||
        observation.fromCumulativeChar !== null ||
        observation.toChapter !== null ||
        observation.toChar !== null ||
        observation.toCumulativeChar !== null,
    ) || book.evidences.length > 0;
  if (!needsCorpus) return { issues: [] };
  const hint = `缺少本机切章样本（data/preprocess-novel/${bookId}/）；请先上传原文并完成切章`;
  const corpusDir = join(root, 'data', 'preprocess-novel', bookId);
  if (!existsSync(corpusDir)) {
    return { issues: [{ path: corpusDir, message: hint, kind: 'corpus' }], hint };
  }
  const needed = new Set<number>();
  for (const observation of book.observations) {
    if (observation.fromChapter !== null) needed.add(observation.fromChapter);
    if (observation.toChapter !== null) needed.add(observation.toChapter);
  }
  for (const evidence of book.evidences) needed.add(evidence.locatorChapter);
  const texts = new Map<number, string>();
  for (const chapterNo of needed) {
    const chapter = chapters.get(chapterNo);
    if (!chapter) continue;
    const path = join(corpusDir, chapter.fileName);
    if (!existsSync(path)) {
      return {
        issues: [{ path, message: `缺少第 ${chapterNo} 章本机切章样本 ${chapter.fileName}；请先完成切章`, kind: 'corpus' }],
        hint,
      };
    }
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (error) {
      return { issues: [{ path, message: `读取切章样本失败：${(error as Error).message}`, kind: 'corpus' }], hint };
    }
    if (sha256Text(text) !== chapter.sha256 || text.length !== chapter.charLength || countNonWhitespace(text) !== chapter.charCount) {
      return {
        issues: [
          {
            path,
            message: `第 ${chapterNo} 章本机切章样本与事实源不一致；请切章`,
            kind: 'corpus',
          },
        ],
        hint,
      };
    }
    texts.set(chapterNo, text);
  }

  const issues: BookValidationIssue[] = [];
  for (const [index, observation] of book.observations.entries()) {
    for (const point of ['from', 'to'] as const) {
      const chapterNo = point === 'from' ? observation.fromChapter : observation.toChapter;
      const offset = point === 'from' ? observation.fromChar : observation.toChar;
      const cumulative = point === 'from' ? observation.fromCumulativeChar : observation.toCumulativeChar;
      if (chapterNo === null || offset === null || cumulative === null) continue;
      const text = texts.get(chapterNo);
      const chapter = chapters.get(chapterNo);
      if (text === undefined || chapter === undefined || offset > text.length) continue;
      const actual = chapter.cumulativeStart + countNonWhitespace(text.slice(0, offset));
      if (actual !== cumulative) {
        issues.push({
          path: `observations[${index}].${point}CumulativeChar`,
          message: `累计坐标与公式不符：应为 ${actual}，实际 ${cumulative}`,
        });
      }
    }
  }
  for (const [index, evidence] of book.evidences.entries()) {
    const text = texts.get(evidence.locatorChapter);
    if (text === undefined) continue;
    if (
      evidence.locatorCharStart <= text.length &&
      evidence.locatorCharEnd <= text.length &&
      evidence.locatorCharEnd > evidence.locatorCharStart &&
      text.slice(evidence.locatorCharStart, evidence.locatorCharEnd) !== evidence.quoteText
    ) {
      issues.push({
        path: `evidences[${index}].quoteText`,
        message: `引文与第 ${evidence.locatorChapter} 章偏移 ${evidence.locatorCharStart}–${evidence.locatorCharEnd} 的原文不匹配`,
      });
    }
  }
  return { issues };
};

export const validateBookForApi = (input: {
  root: string;
  bookId: string;
  raw: unknown;
  now: () => string;
}): BookValidationResult => {
  const { root, bookId, raw, now } = input;
  const reservedIssues: BookValidationIssue[] = [];
  scanReservedKeys(raw, '', reservedIssues);
  if (reservedIssues.length > 0) return { ok: false, code: '1004', issues: reservedIssues };

  const parsed = bookFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: formatPath(issue.path.filter((segment): segment is string | number => typeof segment === 'string' || typeof segment === 'number')),
      message: issue.message,
    }));
    return { ok: false, code: '1004', issues };
  }
  const bookFile = parsed.data;
  const semanticIssues: BookValidationIssue[] = [];
  if (bookFile.book.id !== bookId) {
    semanticIssues.push({ path: 'book.id', message: `book.id=${bookFile.book.id} 与路径参数 ${bookId} 不一致` });
  }
  const dictionaries = loadDictionaries(root);
  if (!dictionaries.ok) return { ok: false, code: '1004', issues: dictionaries.issues };
  const semantic = validateSemantic({
    book: bookFile,
    dimensions: dictionaries.dimensions,
    paradigms: dictionaries.paradigms,
    motifs: dictionaries.motifs,
  });
  semanticIssues.push(...semantic.issues);
  if (semanticIssues.length > 0) {
    const code = semanticIssues.every((issue) => issue.kind === 'unknown-dimension') ? '1005' : '1004';
    return { ok: false, code, issues: semanticIssues };
  }
  const corpus = validateCorpus({ root, bookId, book: bookFile, chapters: semantic.chapters });
  if (corpus.issues.length > 0) {
    const isMissing = corpus.issues.some((issue) => issue.kind === 'corpus');
    return { ok: false, code: isMissing ? '1003' : '1004', issues: corpus.issues, hint: corpus.hint };
  }
  const updatedAt = now().slice(0, 10);
  bookFile.book.updatedAt = updatedAt;
  const recheck = bookFileSchema.safeParse(bookFile);
  if (!recheck.success) {
    return {
      ok: false,
      code: '1004',
      issues: recheck.error.issues.map((issue) => ({
        path: formatPath(issue.path.filter((segment): segment is string | number => typeof segment === 'string' || typeof segment === 'number')),
        message: issue.message,
      })),
    };
  }
  return { ok: true, bookFile: recheck.data, updatedAt };
};
