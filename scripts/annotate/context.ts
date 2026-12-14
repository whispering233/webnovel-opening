import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  bookFileSchema,
  dimensionsFileSchema,
  motifsFileSchema,
  paradigmsFileSchema,
  type BookFile,
  type Dimension,
  type Motif,
  type Paradigm,
} from '../../packages/schema/src/index.ts';
import { countNonWhitespace } from '../split/text.ts';
import type { ValidationContext, ValidationIssue } from './validate.ts';

export type ContextLoadFailure = { ok: false; issues: ValidationIssue[]; exitCode: number };
export type ContextLoadResult = { ok: true; context: ValidationContext } | ContextLoadFailure;

const sha256Text = (text: string): string =>
  createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

const failure = (issues: ValidationIssue[], exitCode: number): ContextLoadFailure => ({ ok: false, issues, exitCode });

const firstSchemaMessage = (error: { issues: Array<{ path: PropertyKey[]; message: string }> }): string => {
  const issue = error.issues[0];
  if (!issue) return 'schema 校验失败';
  const path = issue.path.filter((segment): segment is string | number => typeof segment === 'string' || typeof segment === 'number').join('.');
  return `${path ? `${path}: ` : ''}${issue.message}`;
};

export const loadValidationContext = (input: {
  root: string;
  bookId: string;
  now?: string;
}): ContextLoadResult => {
  const root = resolve(input.root);
  const libraryRoot = join(root, 'data', 'library');
  const bookPath = join(libraryRoot, 'books', `${input.bookId}.json`);
  if (!existsSync(bookPath)) {
    return failure(
      [{ path: bookPath, message: `书目文件不存在：${bookPath}；请先运行 pnpm data:books 或确认 --book 正确` }],
      2,
    );
  }
  let bookRaw: unknown;
  try {
    bookRaw = JSON.parse(readFileSync(bookPath, 'utf8'));
  } catch (error) {
    return failure([{ path: bookPath, message: `读取书目文件失败：${(error as Error).message}` }], 2);
  }
  const bookParsed = bookFileSchema.safeParse(bookRaw);
  if (!bookParsed.success) {
    return failure([{ path: bookPath, message: `书目 schema 校验失败：${firstSchemaMessage(bookParsed.error)}` }], 2);
  }
  const bookFile: BookFile = bookParsed.data;

  const libraryIssues: ValidationIssue[] = [];
  const readLibrary = (name: string): unknown | null => {
    const path = join(libraryRoot, name);
    if (!existsSync(path)) {
      libraryIssues.push({ path, message: `缺少字典文件：${path}` });
      return null;
    }
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch (error) {
      libraryIssues.push({ path, message: `读取 ${name} 失败：${(error as Error).message}` });
      return null;
    }
  };
  const dimensionsRaw = readLibrary('dimensions.json');
  const paradigmsRaw = readLibrary('paradigms.json');
  const motifsRaw = readLibrary('motifs.json');
  if (libraryIssues.length > 0 || dimensionsRaw === null || paradigmsRaw === null || motifsRaw === null) {
    return failure(libraryIssues, 2);
  }
  const dimensionsParsed = dimensionsFileSchema.safeParse(dimensionsRaw);
  if (!dimensionsParsed.success) {
    return failure([{ path: join(libraryRoot, 'dimensions.json'), message: `schema 校验失败：${firstSchemaMessage(dimensionsParsed.error)}` }], 2);
  }
  const paradigmsParsed = paradigmsFileSchema.safeParse(paradigmsRaw);
  if (!paradigmsParsed.success) {
    return failure([{ path: join(libraryRoot, 'paradigms.json'), message: `schema 校验失败：${firstSchemaMessage(paradigmsParsed.error)}` }], 2);
  }
  const motifsParsed = motifsFileSchema.safeParse(motifsRaw);
  if (!motifsParsed.success) {
    return failure([{ path: join(libraryRoot, 'motifs.json'), message: `schema 校验失败：${firstSchemaMessage(motifsParsed.error)}` }], 2);
  }
  const dimensions: Dimension[] = dimensionsParsed.data;
  const paradigms: Paradigm[] = paradigmsParsed.data;
  const motifs: Motif[] = motifsParsed.data;

  if (!bookFile.novelSource || bookFile.chapters.length === 0) {
    return failure(
      [
        {
          path: bookPath,
          message: `该书尚无切章事实（novelSource/chapters）；先运行 pnpm data:split --book ${input.bookId}`,
          code: 'missing-corpus',
        },
      ],
      3,
    );
  }

  const corpusDir = join(root, 'data', 'preprocess-novel', input.bookId);
  if (!existsSync(corpusDir)) {
    return failure(
      [
        {
          path: corpusDir,
          message: `本机缺少切章样本目录：${corpusDir}；先运行 pnpm data:split --book ${input.bookId}`,
          code: 'missing-corpus',
        },
      ],
      3,
    );
  }

  const chapterTexts = new Map<number, string>();
  for (const chapter of bookFile.chapters) {
    const chapterPath = join(corpusDir, chapter.fileName);
    if (!existsSync(chapterPath)) {
      return failure(
        [
          {
            path: chapterPath,
            message: `缺少本机切章样本 ${chapter.fileName}（第 ${chapter.index} 章）；先运行 pnpm data:split --book ${input.bookId}`,
            code: 'missing-corpus',
          },
        ],
        3,
      );
    }
    let text: string;
    try {
      text = readFileSync(chapterPath, 'utf8');
    } catch (error) {
      return failure([{ path: chapterPath, message: `读取切章样本失败：${(error as Error).message}` }], 2);
    }
    if (
      sha256Text(text) !== chapter.sha256 ||
      text.length !== chapter.charLength ||
      countNonWhitespace(text) !== chapter.charCount
    ) {
      return failure(
        [
          {
            path: chapterPath,
            message: `第 ${chapter.index} 章本机切章样本与事实源不一致；请重跑 pnpm data:split --book ${input.bookId}`,
            code: 'stale-corpus',
          },
        ],
        3,
      );
    }
    chapterTexts.set(chapter.index, text);
  }

  return {
    ok: true,
    context: {
      bookId: input.bookId,
      bookFile,
      dimensions,
      paradigms,
      motifs,
      chapterTexts,
      now: input.now,
    },
  };
};
