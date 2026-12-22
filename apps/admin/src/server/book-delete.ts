import { existsSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import { bookFileSchema, rankFileSchema } from '@webnovel/schema';
import { ApiError } from './api-error.ts';
import { findMarkdownReferences } from './commentary.ts';
import { writeFileAtomic } from './io.ts';

export const BOOK_ID_RE = /^[a-z0-9-]{1,40}$/u;

export type DeleteBookReference = { path: string; line: number; reference: string };

export type DeleteBookResult = {
  bookId: string;
  unboundRankRecords: number;
  commentaryRemoved: boolean;
};

const listFilesBySuffix = (dir: string, suffix: string): string[] => {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    let stats: ReturnType<typeof statSync>;
    try {
      stats = statSync(path);
    } catch {
      continue;
    }
    if (stats.isDirectory()) files.push(...listFilesBySuffix(path, suffix));
    else if (entry.endsWith(suffix)) files.push(path);
  }
  return files.sort();
};

const findBlockingReferences = (input: {
  root: string;
  bookId: string;
  observationIds: Set<string>;
}): DeleteBookReference[] => {
  const libraryRoot = join(input.root, 'data', 'library');
  const ownCommentary = join(libraryRoot, 'books', `${input.bookId}.md`);
  const blocking: DeleteBookReference[] = [];
  for (const file of listFilesBySuffix(libraryRoot, '.md')) {
    if (file === ownCommentary) continue;
    let markdown: string;
    try {
      markdown = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const reference of findMarkdownReferences(markdown)) {
      const hit =
        (reference.kind === 'book' && reference.id === input.bookId) ||
        (reference.kind === 'obs' && input.observationIds.has(reference.id));
      if (!hit) continue;
      blocking.push({
        path: relative(input.root, file).replaceAll('\\', '/'),
        line: reference.line,
        reference: reference.token,
      });
    }
  }
  return blocking;
};

const prepareRankUnbind = (input: { root: string; bookId: string }): { writes: Array<{ path: string; content: string }>; records: number } => {
  const ranksDir = join(input.root, 'data', 'library', 'ranks');
  const writes: Array<{ path: string; content: string }> = [];
  let records = 0;
  for (const file of listFilesBySuffix(ranksDir, '.json')) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    } catch (error) {
      throw new ApiError('1004', '榜单文件解析失败', { path: file, message: (error as Error).message });
    }
    const parsed = rankFileSchema.safeParse(raw);
    if (!parsed.success) throw new ApiError('1004', '榜单文件不符合 schema', { path: file });
    let changed = false;
    const nextRecords = parsed.data.records.map((record) => {
      if (record.bookId !== input.bookId) return record;
      changed = true;
      records += 1;
      return { ...record, bookId: null };
    });
    if (!changed) continue;
    const verified = rankFileSchema.safeParse({ ...parsed.data, records: nextRecords });
    if (!verified.success) throw new ApiError('1004', '榜单解绑后不符合 schema', { path: file });
    writes.push({ path: file, content: `${JSON.stringify(verified.data, null, 2)}\n` });
  }
  return { writes, records };
};

const findBookDrafts = (root: string, bookId: string): string[] => {
  const dir = join(root, '.data', 'annotation-drafts');
  if (!existsSync(dir)) return [];
  const drafts: string[] = [];
  for (const name of readdirSync(dir).filter((entry) => entry.endsWith('.json')).sort()) {
    const path = join(dir, name);
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue;
      if ((parsed as Record<string, unknown>).bookId !== bookId) continue;
      drafts.push(path);
    } catch {
      continue;
    }
  }
  return drafts;
};

const removePath = (path: string): void => {
  if (!existsSync(path)) return;
  try {
    rmSync(path, { recursive: true, force: true });
  } catch (error) {
    throw new ApiError('1006', '删除失败', { path, message: (error as Error).message });
  }
};

export const deleteBook = (input: { root: string; bookId: string }): DeleteBookResult => {
  const { root, bookId } = input;
  if (!BOOK_ID_RE.test(bookId)) throw new ApiError('1001', 'bookId 非法', { path: 'id' });
  const bookPath = join(root, 'data', 'library', 'books', `${bookId}.json`);
  if (!existsSync(bookPath)) throw new ApiError('1002', '书目不存在', { path: bookPath });
  let book: ReturnType<typeof bookFileSchema.parse>;
  try {
    book = bookFileSchema.parse(JSON.parse(readFileSync(bookPath, 'utf8')) as unknown);
  } catch (error) {
    throw new ApiError('1004', '书目不符合 schema', { path: bookPath, message: (error as Error).message });
  }

  const references = findBlockingReferences({
    root,
    bookId,
    observationIds: new Set(book.observations.map((observation) => observation.id)),
  });
  if (references.length > 0) throw new ApiError('1005', '引用被占用，无法删除', { references });

  const rankPlan = prepareRankUnbind({ root, bookId });
  const commentaryPath = join(root, 'data', 'library', 'books', `${bookId}.md`);
  const localPaths = [
    join(root, 'data', 'raw-novel', `${bookId}.source`),
    join(root, 'data', 'raw-novel', `${bookId}.txt`),
    join(root, 'data', 'raw-novel', `${bookId}.meta.json`),
    join(root, 'data', 'preprocess-novel', bookId),
    join(root, '.data', 'split-policies', `${bookId}.json`),
    join(root, '.data', 'ai-review', bookId),
    ...findBookDrafts(root, bookId),
  ];

  for (const path of localPaths) removePath(path);
  for (const pending of rankPlan.writes) {
    try {
      writeFileAtomic(pending.path, pending.content);
    } catch (error) {
      throw new ApiError('1006', '写入冲突', { path: pending.path, message: (error as Error).message });
    }
  }
  const commentaryRemoved = existsSync(commentaryPath);
  if (commentaryRemoved) {
    try {
      unlinkSync(commentaryPath);
    } catch (error) {
      throw new ApiError('1006', '删除失败', { path: commentaryPath, message: (error as Error).message });
    }
  }
  try {
    unlinkSync(bookPath);
  } catch (error) {
    throw new ApiError('1006', '删除失败', { path: bookPath, message: (error as Error).message });
  }
  return { bookId, unboundRankRecords: rankPlan.records, commentaryRemoved };
};
