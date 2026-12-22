import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  authorsFileSchema,
  platformsFileSchema,
  type Author,
  type BookFile,
  type Dimension,
  type Platform,
} from '../../../../packages/schema/src/index.ts';

export type ReviewIssue = { path: string; message: string; code?: 'missing-corpus' | 'stale-corpus' };

export type ReviewBook = {
  id: string;
  title: string;
  authors: string[];
  platform: { id: string; name: string };
  category: string[];
};

export type ReviewBookMetadata = { authors: Author[]; platforms: Platform[] };

export type BookCandidate = { id: string; title: string };

export type BookQueryResult =
  | { ok: true; bookId: string }
  | { ok: false; reason: 'not-found' | 'ambiguous' | 'read-failed'; message: string; candidates: BookCandidate[] };

export type MetadataResult =
  | { ok: true; metadata: ReviewBookMetadata }
  | { ok: false; issues: ReviewIssue[]; exitCode: number };

export type ReviewBookResult =
  | { ok: true; book: ReviewBook }
  | { ok: false; issues: ReviewIssue[]; exitCode: number };

const scriptDir = dirname(fileURLToPath(import.meta.url));
const defaultSkillDir = resolve(scriptDir, '..');
const scriptRepoRoot = resolve(defaultSkillDir, '..', '..', '..');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const findUpForLibraryRoot = (start: string): string | null => {
  let current = resolve(start);
  for (;;) {
    if (existsSync(join(current, 'data', 'library'))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
};

export const resolveRepoRoot = (cwd: string = process.cwd()): string =>
  findUpForLibraryRoot(cwd) ?? findUpForLibraryRoot(scriptRepoRoot) ?? scriptRepoRoot;

export const isEntry = (metaUrl: string): boolean => {
  const invoked = process.argv[1];
  return invoked !== undefined && resolve(invoked) === resolve(fileURLToPath(metaUrl));
};

const readFrontmatter = (text: string): string | null => {
  const lines = text.split(/\r?\n/u);
  if (lines[0]?.trim() !== '---') return null;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index]?.trim() === '---') return lines.slice(1, index).join('\n');
  }
  return null;
};

const parseMetadataVersion = (frontmatter: string): string | null => {
  const lines = frontmatter.split(/\r?\n/u);
  let inMetadata = false;
  for (const line of lines) {
    const inline = /^metadata:\s*\{[^}]*\bversion:\s*["']?([^"',}\s]+)["']?/u.exec(line);
    if (inline?.[1]) return inline[1];
    if (/^metadata:\s*$/u.test(line)) {
      inMetadata = true;
      continue;
    }
    if (inMetadata && /^\S/u.test(line)) {
      inMetadata = false;
    }
    if (!inMetadata) continue;
    const version = /^\s+version:\s*["']?([^"'\s]+)["']?\s*$/u.exec(line);
    if (version?.[1]) return version[1];
  }
  return null;
};

export const readSkillVersion = (skillDir: string = defaultSkillDir): string => {
  const skillPath = join(skillDir, 'SKILL.md');
  if (!existsSync(skillPath)) throw new Error(`缺少 Skill 说明文件：${skillPath}`);
  const frontmatter = readFrontmatter(readFileSync(skillPath, 'utf8'));
  if (frontmatter === null) throw new Error('SKILL.md 缺少 frontmatter');
  const version = parseMetadataVersion(frontmatter);
  if (version === null) throw new Error('SKILL.md frontmatter 缺少 metadata.version');
  return version;
};

export const expectedProducer = (version: string): string => `webnovel-opening-review/${version}`;

export const findMissingReviewGuides = (dimensions: Dimension[]): ReviewIssue[] =>
  dimensions
    .filter((dim) => {
      const guide = dim.reviewGuide;
      return !guide || guide.criterion.trim().length === 0 || guide.evidence.trim().length === 0;
    })
    .map((dim) => ({
      path: `dimensions.${dim.id}.reviewGuide`,
      message: `维度 ${dim.id}（${dim.label}）缺少 reviewGuide（criterion/evidence），请先补齐维度字典`,
    }));

const firstSchemaMessage = (error: { issues: Array<{ path: PropertyKey[]; message: string }> }): string => {
  const issue = error.issues[0];
  if (!issue) return 'schema 校验失败';
  const path = issue.path
    .filter((segment): segment is string | number => typeof segment === 'string' || typeof segment === 'number')
    .join('.');
  return `${path ? `${path}: ` : ''}${issue.message}`;
};

export const loadLibraryMetadata = (root: string): MetadataResult => {
  const libraryRoot = join(resolve(root), 'data', 'library');
  const authorsPath = join(libraryRoot, 'authors.json');
  const platformsPath = join(libraryRoot, 'platforms.json');
  const issues: ReviewIssue[] = [];
  const readJson = (path: string, name: string): unknown | null => {
    if (!existsSync(path)) {
      issues.push({ path, message: `缺少字典文件：${name}` });
      return null;
    }
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch (error) {
      issues.push({ path, message: `读取 ${name} 失败：${(error as Error).message}` });
      return null;
    }
  };
  const authorsRaw = readJson(authorsPath, 'authors.json');
  const platformsRaw = readJson(platformsPath, 'platforms.json');
  if (issues.length > 0 || authorsRaw === null || platformsRaw === null) {
    return { ok: false, issues, exitCode: 2 };
  }
  const authorsParsed = authorsFileSchema.safeParse(authorsRaw);
  if (!authorsParsed.success) {
    return {
      ok: false,
      issues: [{ path: authorsPath, message: `schema 校验失败：${firstSchemaMessage(authorsParsed.error)}` }],
      exitCode: 2,
    };
  }
  const platformsParsed = platformsFileSchema.safeParse(platformsRaw);
  if (!platformsParsed.success) {
    return {
      ok: false,
      issues: [{ path: platformsPath, message: `schema 校验失败：${firstSchemaMessage(platformsParsed.error)}` }],
      exitCode: 2,
    };
  }
  return { ok: true, metadata: { authors: authorsParsed.data, platforms: platformsParsed.data.platforms } };
};

export const resolveReviewBook = (input: {
  bookFile: BookFile;
  authors: Author[];
  platforms: Platform[];
}): ReviewBookResult => {
  const { bookFile, authors, platforms } = input;
  const platform = platforms.find((entry) => entry.id === bookFile.book.platformId);
  const issues: ReviewIssue[] = [];
  if (!platform) {
    issues.push({
      path: 'book.platformId',
      message: `平台字典中找不到平台：${bookFile.book.platformId}`,
    });
  }
  const authorById = new Map(authors.map((entry) => [entry.id, entry]));
  const orderedAuthors = [...bookFile.authors].sort((left, right) => left.order - right.order);
  const nonEditorAuthors = orderedAuthors.filter((ref) => ref.role !== 'editor');
  const effectiveAuthors = nonEditorAuthors.length > 0 ? nonEditorAuthors : orderedAuthors;
  const names: string[] = [];
  for (const ref of effectiveAuthors) {
    const author = authorById.get(ref.authorId);
    if (!author) {
      issues.push({ path: 'book.authors', message: `作者字典中找不到作者：${ref.authorId}` });
      continue;
    }
    names.push(author.name);
  }
  if (!platform || issues.length > 0) return { ok: false, issues, exitCode: 2 };
  return {
    ok: true,
    book: {
      id: bookFile.book.id,
      title: bookFile.book.title,
      authors: names,
      platform: { id: platform.id, name: platform.name },
      category: [...bookFile.book.platformCategory],
    },
  };
};

const extractBookIdentity = (raw: unknown): BookCandidate | null => {
  if (!isRecord(raw) || !isRecord(raw.book)) return null;
  const id = raw.book.id;
  const title = raw.book.title;
  if (typeof id !== 'string' || typeof title !== 'string') return null;
  return { id, title };
};

const describeCandidates = (candidates: BookCandidate[]): string =>
  candidates.length > 0 ? candidates.map((entry) => `${entry.id}《${entry.title}》`).join('、') : '无';

export const resolveBookQuery = (root: string, query: string): BookQueryResult => {
  const booksDir = join(resolve(root), 'data', 'library', 'books');
  if (!existsSync(booksDir)) {
    return { ok: false, reason: 'read-failed', message: `缺少书目目录：${booksDir}`, candidates: [] };
  }
  if (/^[a-z0-9-]{1,40}$/u.test(query) && existsSync(join(booksDir, `${query}.json`))) {
    return { ok: true, bookId: query };
  }
  const fileNames = readdirSync(booksDir)
    .filter((name) => name.endsWith('.json'))
    .sort();
  const all: BookCandidate[] = [];
  const matches: BookCandidate[] = [];
  for (const fileName of fileNames) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(join(booksDir, fileName), 'utf8')) as unknown;
    } catch {
      continue;
    }
    const identity = extractBookIdentity(raw);
    if (!identity || !isRecord(raw) || !isRecord(raw.book)) continue;
    all.push(identity);
    const altTitles = Array.isArray(raw.book.altTitles)
      ? raw.book.altTitles.filter((entry): entry is string => typeof entry === 'string')
      : [];
    if (identity.title === query || altTitles.includes(query)) matches.push(identity);
  }
  if (matches.length === 1) return { ok: true, bookId: matches[0]!.id };
  if (matches.length > 1) {
    return {
      ok: false,
      reason: 'ambiguous',
      message: `书名或别名「${query}」匹配到多本书：${describeCandidates(matches)}；请改用精确 bookId`,
      candidates: matches,
    };
  }
  return {
    ok: false,
    reason: 'not-found',
    message: `未找到精确书名、别名或 bookId：${query}；当前候选：${describeCandidates(all)}`,
    candidates: all,
  };
};
