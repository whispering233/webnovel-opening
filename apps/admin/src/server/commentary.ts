import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { bookFileSchema, dimensionsFileSchema } from '@webnovel/schema';

const MIN_QUOTE = 40;
const QUOTE_PAIRS: readonly [string, string][] = [
  ['"', '"'],
  ['“', '”'],
  ['「', '」'],
  ['『', '』'],
];
const REFERENCE_TOKEN = /^\{\{[ \t]*(obs|book|dim)[ \t]*:[ \t]*([A-Za-z0-9-]{1,40})[ \t]*\}\}$/u;

type TextRange = { start: number; end: number };

type ReferenceTargets = {
  books: Set<string>;
  observations: Set<string>;
  dimensions: Set<string>;
};

export type CommentaryValidation = { ok: true } | { ok: false; message: string };

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

const lineAt = (text: string, offset: number): number => text.slice(0, offset).split('\n').length;

const quoteViolation = (markdown: string): string | null => {
  for (const [open, close] of QUOTE_PAIRS) {
    const pattern = new RegExp(`${escapeRegExp(open)}([^${escapeRegExp(close)}]*)${escapeRegExp(close)}`, 'gu');
    for (const match of markdown.matchAll(pattern)) {
      const quoted = [...(match[1] ?? '')];
      if (quoted.length >= MIN_QUOTE) {
        return `第 ${lineAt(markdown, match.index ?? 0)} 行出现 ${quoted.length} 字的引号内正文文本，超过 40 字上限；引文只能通过 {{obs:...}} 引用`;
      }
    }
  }
  return null;
};

const fencedRanges = (markdown: string): TextRange[] => {
  const ranges: TextRange[] = [];
  let fence: { char: string; length: number } | null = null;
  let fenceStart = 0;
  let position = 0;
  for (;;) {
    const newline = markdown.indexOf('\n', position);
    const lineEnd = newline === -1 ? markdown.length : newline;
    const line = markdown.slice(position, lineEnd);
    if (fence === null) {
      const open = /^\s*(`{3,}|~{3,})/u.exec(line);
      if (open?.[1]) {
        fence = { char: open[1][0] ?? '`', length: open[1].length };
        fenceStart = position;
      }
    } else {
      const closePattern = new RegExp(`^\\s*${fence.char === '`' ? '`' : '~'}{${fence.length},}\\s*$`, 'u');
      if (closePattern.test(line)) {
        ranges.push({ start: fenceStart, end: lineEnd });
        fence = null;
      }
    }
    if (newline === -1) break;
    position = newline + 1;
  }
  if (fence !== null) ranges.push({ start: fenceStart, end: markdown.length });
  return ranges;
};

const inlineCodeRanges = (markdown: string, fenced: TextRange[]): TextRange[] => {
  const ranges: TextRange[] = [];
  let lineStart = 0;
  for (const line of markdown.split('\n')) {
    const lineEnd = lineStart + line.length;
    const inFence = fenced.some((range) => lineStart >= range.start && lineStart < range.end);
    if (!inFence) {
      let index = 0;
      while (index < line.length) {
        if (line[index] !== '`') {
          index += 1;
          continue;
        }
        let run = 1;
        while (line[index + run] === '`') run += 1;
        let search = index + run;
        let found = -1;
        while (search < line.length) {
          if (line[search] !== '`') {
            search += 1;
            continue;
          }
          let closeRun = 1;
          while (line[search + closeRun] === '`') closeRun += 1;
          if (closeRun === run) {
            found = search;
            break;
          }
          search += closeRun;
        }
        if (found === -1) {
          index += run;
          continue;
        }
        const end = lineStart + found + run;
        ranges.push({ start: lineStart + index, end });
        index = found + run;
      }
    }
    lineStart = lineEnd + 1;
  }
  return ranges;
};

const codeRanges = (markdown: string): TextRange[] => {
  const fenced = fencedRanges(markdown);
  return [...fenced, ...inlineCodeRanges(markdown, fenced)];
};

const insideRange = (start: number, end: number, ranges: TextRange[]): boolean =>
  ranges.some((range) => start < range.end && end > range.start);

export type MarkdownReference = { kind: string; id: string; line: number; token: string };

export const findMarkdownReferences = (markdown: string): MarkdownReference[] => {
  const ranges = codeRanges(markdown);
  const references: MarkdownReference[] = [];
  let cursor = 0;
  while (cursor < markdown.length) {
    const start = markdown.indexOf('{{', cursor);
    if (start === -1) break;
    const close = markdown.indexOf('}}', start + 2);
    if (close === -1) break;
    const end = close + 2;
    if (!insideRange(start, end, ranges)) {
      const token = markdown.slice(start, end);
      const match = REFERENCE_TOKEN.exec(token);
      if (match) {
        references.push({ kind: match[1] ?? '', id: match[2] ?? '', line: lineAt(markdown, start), token });
      }
    }
    cursor = end;
  }
  return references;
};

const readBookFile = (path: string): ReturnType<typeof bookFileSchema.parse> | null => {
  if (!existsSync(path)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return null;
  }
  const parsed = bookFileSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

const readDimensionsFile = (path: string): ReturnType<typeof dimensionsFileSchema.parse> | null => {
  if (!existsSync(path)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return null;
  }
  const parsed = dimensionsFileSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

const collectBooks = (booksDir: string, targets: ReferenceTargets): void => {
  if (!existsSync(booksDir)) return;
  for (const name of readdirSync(booksDir).filter((entry) => entry.endsWith('.json'))) {
    const book = readBookFile(join(booksDir, name));
    if (book === null) continue;
    targets.books.add(book.book.id);
    for (const observation of book.observations) targets.observations.add(observation.id);
  }
};

const collectDimensions = (root: string, targets: ReferenceTargets): void => {
  const dimensions = readDimensionsFile(join(root, 'data', 'library', 'dimensions.json'));
  if (dimensions === null) return;
  for (const dimension of dimensions) targets.dimensions.add(dimension.id);
};

const loadReferenceTargets = (root: string): ReferenceTargets => {
  const targets: ReferenceTargets = { books: new Set(), observations: new Set(), dimensions: new Set() };
  collectBooks(join(root, 'data', 'library', 'books'), targets);
  collectDimensions(root, targets);
  return targets;
};

const missingReferenceMessage = (targets: ReferenceTargets, kind: string, id: string): string | null => {
  if (kind === 'book' && !targets.books.has(id)) return `引用 {{book:${id}}} 指向不存在的书目`;
  if (kind === 'dim' && !targets.dimensions.has(id)) return `引用 {{dim:${id}}} 指向不存在的维度`;
  if (kind === 'obs' && !targets.observations.has(id)) return `引用 {{obs:${id}}} 指向不存在的观测`;
  return null;
};

export const validateCommentaryMarkdown = (input: { root: string; markdown: string }): CommentaryValidation => {
  const quote = quoteViolation(input.markdown);
  if (quote) return { ok: false, message: quote };
  const ranges = codeRanges(input.markdown);
  const references: Array<{ kind: string; id: string }> = [];
  let cursor = 0;
  while (cursor < input.markdown.length) {
    const start = input.markdown.indexOf('{{', cursor);
    if (start === -1) break;
    const close = input.markdown.indexOf('}}', start + 2);
    if (close === -1) return { ok: false, message: `第 ${lineAt(input.markdown, start)} 行存在未闭合的引用语法 {{` };
    const end = close + 2;
    if (insideRange(start, end, ranges)) {
      return { ok: false, message: `第 ${lineAt(input.markdown, start)} 行的引用语法不能写在代码块或行内代码中` };
    }
    const token = input.markdown.slice(start, end);
    const match = REFERENCE_TOKEN.exec(token);
    if (!match) return { ok: false, message: `第 ${lineAt(input.markdown, start)} 行无法解析引用语法：${token.slice(0, 60)}` };
    references.push({ kind: match[1] ?? '', id: match[2] ?? '' });
    cursor = end;
  }
  if (references.length === 0) return { ok: true };
  const targets = loadReferenceTargets(input.root);
  for (const reference of references) {
    const message = missingReferenceMessage(targets, reference.kind, reference.id);
    if (message) return { ok: false, message };
  }
  return { ok: true };
};
