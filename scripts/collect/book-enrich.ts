import { join } from 'node:path';
import {
  authorsFileSchema,
  bookFileSchema,
  type Author,
  type BookFile,
  type Metric,
} from '../../packages/schema/src/index.ts';
import { matchAuthor } from './author-match.ts';
import {
  mapDaoSearchPeriod,
  mapDaoSearchStatus,
  textZh,
  type DaoSearchBookData,
  type DaoSearchMetricRaw,
  type DaoSearchOtherName,
} from './daosearch.ts';
import { parseOfficialBookMeta, type OfficialBookMeta } from './official-page.ts';

export type EnrichBookInput = {
  bookFile: BookFile;
  authors: Author[];
  apiBook: DaoSearchBookData;
  official: OfficialBookMeta | null;
  today: string;
};

export type EnrichBookResult = {
  bookFile: BookFile;
  authors: Author[];
  bookChanged: boolean;
  authorsChanged: boolean;
  warnings: string[];
};

const trimmedText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const uniqueStrings = (values: Array<string | null | undefined>): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = trimmedText(value);
    if (trimmed === '' || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
};

const truncate = (value: string | null | undefined, max: number): string | null => {
  const trimmed = trimmedText(value);
  return trimmed === '' ? null : trimmed.slice(0, max);
};

const otherNameOf = (value: DaoSearchOtherName): string | null => {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return null;
  if (typeof value.name === 'string' && value.name.trim() !== '') return value.name;
  if (typeof value.name_translated === 'string' && value.name_translated.trim() !== '') return value.name_translated;
  return null;
};

const metricFromApi = (metric: DaoSearchMetricRaw, book: DaoSearchBookData): Metric => {
  if (typeof metric.key !== 'string' || metric.key.trim() === '') {
    throw new Error('DaoSearch metric 缺少 key');
  }
  if (typeof metric.value !== 'number' || !Number.isFinite(metric.value)) {
    throw new Error(`DaoSearch metric ${metric.key} 的 value 不是数字`);
  }
  return {
    metricKey: metric.key.trim(),
    value: metric.value,
    unit: null,
    period: mapDaoSearchPeriod(metric.period),
    observedAt: book.refreshed_at,
    sourceKind: 'api',
    sourceUrl: book.url,
  };
};

const authorNameOf = (apiBook: DaoSearchBookData, official: OfficialBookMeta | null): string => {
  const officialName = official?.authorName?.trim() ?? '';
  const apiName = textZh(apiBook.author) ?? '';
  if (officialName !== '' && apiName !== '' && officialName !== apiName) {
    throw new Error(`作者名冲突：官方页「${officialName}」与 DaoSearch「${apiName}」不一致，请人工确认`);
  }
  const name = officialName || apiName;
  if (name === '') throw new Error('来源没有提供作者名，无法核对作者归属');
  return name;
};

export const enrichBook = (input: EnrichBookInput): EnrichBookResult => {
  const { bookFile, apiBook, official, today } = input;
  const book = structuredClone(bookFile.book);
  const nextAuthors = structuredClone(input.authors);
  const warnings: string[] = [];

  if (apiBook.source !== book.platformId || apiBook.source_book_id !== book.platformBookId) {
    throw new Error(
      `DaoSearch 返回 ${apiBook.source}/${apiBook.source_book_id}，与书目 ${book.id}（${book.platformId}/${book.platformBookId}）不一致`,
    );
  }
  if (typeof apiBook.url !== 'string' || apiBook.url.trim() === '') {
    throw new Error('DaoSearch 书目缺少 url，无法保存归因链接');
  }
  if (typeof apiBook.refreshed_at !== 'string' || apiBook.refreshed_at.trim() === '') {
    throw new Error('DaoSearch 书目缺少 refreshed_at');
  }

  const apiTitle = textZh(apiBook.title);
  const officialTitle = official?.title?.trim() || null;
  if (apiTitle && officialTitle && apiTitle !== officialTitle) {
    warnings.push(`标题不一致：官方页「${officialTitle}」，DaoSearch「${apiTitle}」；保留已有 book.title`);
  }
  const otherNames = (apiBook.other_names ?? []).map(otherNameOf);
  const aliasCandidates = uniqueStrings([
    ...otherNames,
    officialTitle,
    apiTitle,
  ]).filter((title) => title !== book.title);
  book.altTitles = uniqueStrings([...book.altTitles, ...aliasCandidates]);

  const mappedStatus = mapDaoSearchStatus(apiBook.status);
  const nextStatus = mappedStatus ?? official?.status ?? book.status;
  if (mappedStatus !== null && official?.status && mappedStatus !== official.status) {
    warnings.push(`状态不一致：官方页 ${official.status}，DaoSearch ${mappedStatus}`);
  }
  book.status = nextStatus;

  const categories = uniqueStrings([
    textZh(apiBook.genre),
    textZh(apiBook.subgenre),
  ]);
  if (categories.length > 0) book.platformCategory = categories;
  else if (official && official.category.length > 0) book.platformCategory = uniqueStrings(official.category);

  const tags = uniqueStrings((apiBook.tags ?? []).map((tag) => textZh(tag)));
  if (tags.length > 0) book.platformTags = tags;

  const audience = (apiBook.facets ?? []).find((facet) => facet.key === 'audience')?.value;
  if (audience === 'male' || audience === 'female') book.genderChannel = audience;

  if (typeof apiBook.word_count === 'number' && Number.isInteger(apiBook.word_count) && apiBook.word_count >= 0) {
    book.wordCount = apiBook.word_count;
  } else if (official?.wordCount != null) {
    book.wordCount = official.wordCount;
  }

  const releasedMatch = typeof apiBook.released?.date === 'string' ? /^(\d{4})-/u.exec(apiBook.released.date) : null;
  const apiYear = releasedMatch ? Number(releasedMatch[1]) : null;
  if (apiYear !== null && apiYear >= 1900 && apiYear <= 2100) book.publishStartYear = apiYear;
  else if (official?.publishStartYear != null) book.publishStartYear = official.publishStartYear;

  const synopsis = truncate(apiBook.synopsis_zh, 200) ?? truncate(official?.synopsis, 200);
  if (synopsis !== null) book.synopsis = synopsis;

  book.sourceKind = 'api';
  book.sourceUrl = apiBook.url.trim();

  const existingMetrics = (bookFile.metrics ?? []).filter((metric) => metric.sourceKind !== 'api');
  const apiMetrics = (apiBook.metrics ?? []).map((metric) => metricFromApi(metric, apiBook));
  const nextMetrics = [...existingMetrics, ...apiMetrics];

  const authorName = authorNameOf(apiBook, official);
  const platformAuthorId = official?.authorPlatformId ?? null;
  const matched = matchAuthor({
    authors: nextAuthors,
    platformId: book.platformId,
    platformAuthorId,
    name: authorName,
  });
  const hasAuthorRef = bookFile.authors.some((entry) => entry.authorId === matched.author.id);
  if (bookFile.authors.length > 0 && !hasAuthorRef) {
    const current = bookFile.authors.map((entry) => entry.authorId).join('、');
    throw new Error(`书目已有作者（${current}），与来源作者「${authorName}」（${matched.author.id}）不一致，请人工确认`);
  }
  const nextBookAuthors = bookFile.authors.length > 0
    ? structuredClone(bookFile.authors)
    : [{ authorId: matched.author.id, role: 'author' as const, order: 1 }];

  const bookDraft = {
    ...bookFile,
    book,
    authors: nextBookAuthors,
    metrics: nextMetrics,
  };

  let authorsChanged = false;
  const authorsVerified = authorsFileSchema.parse(nextAuthors);
  authorsChanged = JSON.stringify(authorsVerified) !== JSON.stringify(input.authors);

  const beforeBook = JSON.stringify(bookFile);
  const candidateBook = bookFileSchema.parse(bookDraft);
  const bookChanged = JSON.stringify(candidateBook) !== beforeBook;
  if (bookChanged) {
    book.updatedAt = today;
  }
  const finalBook = bookFileSchema.parse({
    ...bookDraft,
    book,
  });
  const finalBookChanged = JSON.stringify(finalBook) !== beforeBook;

  return {
    bookFile: finalBook,
    authors: authorsVerified,
    bookChanged: finalBookChanged,
    authorsChanged,
    warnings,
  };
};

export type EnrichDeps = {
  libraryRoot: string;
  slug: string;
  readFile: (path: string) => string | null;
  writeFile: (path: string, content: string) => void;
  fetchBook: (source: string, id: string) => Promise<DaoSearchBookData>;
  fetchOfficial: (platformId: string, platformBookId: string) => Promise<string | null>;
  today: () => string;
  log: (message: string) => void;
};

export type EnrichOutcome = {
  bookId: string;
  authorId: string;
  changed: boolean;
  warnings: string[];
};

export const runEnrich = async (deps: EnrichDeps): Promise<EnrichOutcome> => {
  const bookPath = join(deps.libraryRoot, 'books', `${deps.slug}.json`);
  const rawBook = deps.readFile(bookPath);
  if (rawBook === null) throw new Error(`书目文件不存在：${bookPath}`);
  const parsedBook = bookFileSchema.safeParse(JSON.parse(rawBook) as unknown);
  if (!parsedBook.success) {
    throw new Error(`书目不符合 schema：${parsedBook.error.issues[0]?.path.join('.') ?? ''} ${parsedBook.error.issues[0]?.message ?? ''}`);
  }
  const authorsPath = join(deps.libraryRoot, 'authors.json');
  const rawAuthors = deps.readFile(authorsPath);
  const parsedAuthors = authorsFileSchema.safeParse(rawAuthors === null ? [] : JSON.parse(rawAuthors) as unknown);
  if (!parsedAuthors.success) {
    throw new Error(`authors.json 不符合 schema：${parsedAuthors.error.issues[0]?.message ?? ''}`);
  }

  const platformId = parsedBook.data.book.platformId;
  const platformBookId = parsedBook.data.book.platformBookId;
  if (platformBookId === '') throw new Error(`书目 ${deps.slug} 缺少 platformBookId`);

  const apiBook = await deps.fetchBook(platformId, platformBookId);
  let official: OfficialBookMeta | null = null;
  if (platformId === 'qidian' || platformId === 'fanqie') {
    const html = await deps.fetchOfficial(platformId, platformBookId);
    if (html !== null) official = parseOfficialBookMeta(platformId, html);
  }

  const result = enrichBook({
    bookFile: parsedBook.data,
    authors: parsedAuthors.data,
    apiBook,
    official,
    today: deps.today(),
  });

  if (result.authorsChanged) {
    deps.writeFile(authorsPath, `${JSON.stringify(result.authors, null, 2)}\n`);
    deps.log(`已更新 ${authorsPath}`);
  }
  if (result.bookChanged) {
    deps.writeFile(bookPath, `${JSON.stringify(result.bookFile, null, 2)}\n`);
    deps.log(`已更新 ${bookPath}`);
  } else {
    deps.log('书目元数据无变化');
  }
  for (const warning of result.warnings) deps.log(`[WARN] ${warning}`);

  const authorId = result.bookFile.authors[0]?.authorId ?? '';
  return {
    bookId: deps.slug,
    authorId,
    changed: result.bookChanged || result.authorsChanged,
    warnings: result.warnings,
  };
};
