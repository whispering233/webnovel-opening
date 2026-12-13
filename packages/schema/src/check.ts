import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { observationSchema } from './analysis.ts';
import { bookFileSchema } from './bookFile.ts';
import {
  dimensionsFileSchema,
  motifsFileSchema,
  paradigmsFileSchema,
  platformsFileSchema,
  type Dimension,
} from './dictionaries.ts';
import { authorsFileSchema } from './library.ts';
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

const checkObservation = (
  file: string,
  index: number,
  obs: z.infer<typeof observationSchema>,
  dims: DimIndex,
  chapterLengths: Map<number, number>,
  out: Issue[],
): void => {
  const at = (field: string) => `${file}#observations[${index}].${field}`;
  const dim = dims.get(obs.dimensionId);
  if (!dim) {
    out.push({ severity: 'error', path: at('dimensionId'), message: `悬空维度：${obs.dimensionId}` });
    return;
  }

  const hasFrom = obs.fromChapter !== null;
  const hasTo = obs.toChapter !== null;

  if (obs.state !== 'assessed') {
    if (obs.value !== null) {
      out.push({ severity: 'error', path: at('value'), message: `state=${obs.state} 时 value 必须为 null` });
    }
    if (hasFrom || hasTo || obs.fromChar !== null || obs.toChar !== null) {
      out.push({ severity: 'error', path: at('fromChapter'), message: `state=${obs.state} 时四个位置字段必须全空` });
    }
    return;
  }

  if (dim.valueType === 'position') {
    if (!hasFrom) {
      out.push({ severity: 'error', path: at('fromChapter'), message: 'position 型维度在 assessed 状态下必须给出起始章' });
    }
    if (obs.value !== null) {
      out.push({ severity: 'error', path: at('value'), message: 'position 型维度的 value 必须为 null' });
    }
  } else if (obs.value === null) {
    out.push({ severity: 'error', path: at('value'), message: `valueType=${dim.valueType} 在 assessed 状态下必须给出 value` });
  }

  if (hasFrom && obs.fromChar !== null) {
    const limit = chapterLengths.get(obs.fromChapter as number);
    if (limit !== undefined && obs.fromChar > limit) {
      out.push({ severity: 'error', path: at('fromChar'), message: `偏移 ${obs.fromChar} 超出第 ${obs.fromChapter} 章的 charLength ${limit}` });
    }
  }
  if (hasTo && obs.toChar !== null) {
    const limit = chapterLengths.get(obs.toChapter as number);
    if (limit !== undefined && obs.toChar > limit) {
      out.push({ severity: 'error', path: at('toChar'), message: `偏移 ${obs.toChar} 超出第 ${obs.toChapter} 章的 charLength ${limit}` });
    }
  }
  if (hasFrom && hasTo) {
    const from = obs.fromChapter as number;
    const to = obs.toChapter as number;
    if (to < from) {
      out.push({ severity: 'error', path: at('toChapter'), message: `结束章 ${to} 早于起始章 ${from}` });
    } else if (to === from && obs.fromChar !== null && obs.toChar !== null && obs.toChar < obs.fromChar) {
      out.push({ severity: 'error', path: at('toChar'), message: '同一章内结束偏移早于起始偏移' });
    }
  }
  if (hasFrom && obs.fromChapter !== null && !chapterLengths.has(obs.fromChapter)) {
    out.push({ severity: 'error', path: at('fromChapter'), message: `第 ${obs.fromChapter} 章不存在` });
  }

  if (obs.value === null) return;
  if (dim.valueType === 'enum') {
    if (!dim.options || !dim.options.includes(String(obs.value))) {
      out.push({ severity: 'error', path: at('value'), message: `取值 "${String(obs.value)}" 不在 options 内` });
    }
  } else if (dim.valueType === 'ref') {
    if (typeof obs.value !== 'string') {
      out.push({ severity: 'error', path: at('value'), message: 'ref 型维度的 value 必须是字符串 id' });
    }
  } else if (dim.valueType === 'boolean') {
    if (typeof obs.value !== 'boolean') {
      out.push({ severity: 'error', path: at('value'), message: 'boolean 型维度的 value 必须是布尔值' });
    }
  } else if (typeof obs.value !== 'number') {
    out.push({ severity: 'error', path: at('value'), message: `${dim.valueType} 型维度的 value 必须是数字` });
  } else if (dim.valueType === 'ratio' && (obs.value < 0 || obs.value > 1)) {
    out.push({ severity: 'error', path: at('value'), message: 'ratio 必须在 0–1 之间' });
  } else if (dim.valueType === 'scale' && dim.range) {
    if (obs.value < dim.range.min || obs.value > dim.range.max) {
      out.push({ severity: 'error', path: at('value'), message: `scale 超出 range ${dim.range.min}–${dim.range.max}` });
    }
  }
};

const checkBookFile = (
  root: string,
  file: string,
  raw: unknown,
  dims: DimIndex,
  paradigmIds: Set<string>,
  motifIds: Set<string>,
  platformIds: Set<string>,
  out: Issue[],
  counts: CheckCounts,
): void => {
  const parsed = bookFileSchema.safeParse(raw);
  if (!parsed.success) {
    out.push(...describeZodIssues(file, parsed.error));
    return;
  }
  const data = parsed.data;
  counts.books += 1;
  counts.observations += data.observations.length;
  counts.evidences += data.evidences.length;

  if (!platformIds.has(data.book.platformId)) {
    out.push({ severity: 'error', path: `${file}#book.platformId`, message: `悬空平台：${data.book.platformId}` });
  }
  if (data.book.id !== basename(file, '.json')) {
    out.push({ severity: 'error', path: `${file}#book.id`, message: `book.id 与文件名不一致` });
  }

  const chapterLengths = new Map<number, number>();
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
    chapterLengths.set(chapter.index, chapter.charLength);
    cumulative += chapter.charCount;
    totalChars += chapter.charCount;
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
      out.push({ severity: 'error', path: `${file}#novelSource.totalCharCount`, message: '全书字数不得小于样本字数' });
    }
    if (source.sampledChapterCount > source.chapterCount) {
      out.push({ severity: 'error', path: `${file}#novelSource.chapterCount`, message: '全书章数不得小于样本章数' });
    }
  }

  const singleSeen = new Map<string, string>();
  for (const [i, obs] of data.observations.entries()) {
    checkObservation(file, i, obs, dims, chapterLengths, out);
    const dim = dims.get(obs.dimensionId);
    if (!dim) continue;
    if (dim.valueType === 'ref' && typeof obs.value === 'string') {
      const pool = dim.refTable === 'paradigm' ? paradigmIds : motifIds;
      if (!pool.has(obs.value)) {
        out.push({ severity: 'error', path: `${file}#observations[${i}].value`, message: `悬空 ${dim.refTable}：${obs.value}` });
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
    const lengthLimit = chapterLengths.get(ev.locatorChapter);
    if (lengthLimit === undefined) {
      out.push({ severity: 'error', path: `${file}#evidences[${i}].locatorChapter`, message: `章节不存在：${ev.locatorChapter}` });
    } else if (ev.locatorCharEnd > lengthLimit) {
      out.push({ severity: 'error', path: `${file}#evidences[${i}].locatorCharEnd`, message: `偏移超出 charLength ${lengthLimit}` });
    }
    if (ev.locatorCharEnd < ev.locatorCharStart) {
      out.push({ severity: 'error', path: `${file}#evidences[${i}].locatorCharEnd`, message: '结束偏移早于起始偏移' });
    }
  }
  if (quoteTotal > QUOTE_TOTAL_MAX) {
    out.push({ severity: 'error', path: `${file}#evidences`, message: `引文累计 ${quoteTotal} 字超过 ${QUOTE_TOTAL_MAX}` });
  }
  if (totalChars > 0 && quoteTotal / totalChars > QUOTE_RATIO_MAX) {
    out.push({ severity: 'error', path: `${file}#evidences`, message: `引文占正文 ${(quoteTotal / totalChars * 100).toFixed(1)}% 超过 ${QUOTE_RATIO_MAX * 100}%` });
  }

  if (!existsSync(root)) return;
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
  if (platformsRaw !== null) {
    const parsed = platformsFileSchema.safeParse(platformsRaw);
    if (!parsed.success) {
      issues.push(...describeZodIssues(join(root, 'platforms.json'), parsed.error));
    } else {
      for (const platform of parsed.data.platforms) platformIds.add(platform.id);
      for (const board of parsed.data.boards) {
        boardIds.add(board.id);
        boardPlatform.set(board.id, board.platformId);
        if (!platformIds.has(board.platformId)) {
          issues.push({ severity: 'error', path: `${join(root, 'platforms.json')}#boards`, message: `悬空平台：${board.platformId}` });
        }
      }
    }
  }

  const dims: DimIndex = new Map();
  if (dimensionsRaw !== null) {
    const parsed = dimensionsFileSchema.safeParse(dimensionsRaw);
    if (!parsed.success) {
      issues.push(...describeZodIssues(join(root, 'dimensions.json'), parsed.error));
    } else {
      for (const dim of parsed.data) {
        if (dims.has(dim.id)) {
          issues.push({ severity: 'error', path: `${join(root, 'dimensions.json')}#${dim.id}`, message: '维度 id 重复' });
        }
        dims.set(dim.id, dim);
        if (dim.valueType === 'enum' && (!dim.options || dim.options.length === 0)) {
          issues.push({ severity: 'error', path: `${join(root, 'dimensions.json')}#${dim.id}.options`, message: 'valueType=enum 时 options 必填且非空' });
        }
        if (dim.valueType === 'ref' && dim.refTable === null) {
          issues.push({ severity: 'error', path: `${join(root, 'dimensions.json')}#${dim.id}.refTable`, message: 'valueType=ref 时 refTable 必填' });
        }
        if (dim.valueType === 'scale' && dim.range === null) {
          issues.push({ severity: 'error', path: `${join(root, 'dimensions.json')}#${dim.id}.range`, message: 'valueType=scale 时 range 必填' });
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
  if (motifsRaw !== null) {
    const parsed = motifsFileSchema.safeParse(motifsRaw);
    if (!parsed.success) {
      issues.push(...describeZodIssues(join(root, 'motifs.json'), parsed.error));
    } else {
      const byId = new Map(parsed.data.map((m) => [m.id, m]));
      for (const m of parsed.data) motifIds.add(m.id);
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
    checkBookFile(root, file, raw, dims, paradigmIds, motifIds, platformIds, issues, counts);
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
    const seenRecords = new Set<string>();
    for (const [i, record] of parsed.data.records.entries()) {
      const at = (suffix: string) => `${file}#records[${i}].${suffix}`;
      const identity = `${record.platformBookId}|${record.capturedAt}|${record.sourceKind}`;
      if (seenRecords.has(identity)) {
        issues.push({ severity: 'error', path: at('platformBookId'), message: `重复记录：同一本书在同一采集时刻已出现（${identity}）` });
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
