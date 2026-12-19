import { join } from 'node:path';
import {
  authorsFileSchema,
  bookFileSchema,
  platformsFileSchema,
  rankFileSchema,
  type RankRecord,
} from '../../packages/schema/src/index.ts';
import { matchAuthor } from './author-match.ts';
import { bindRankFiles, loadBookBindings, loadRankDocuments, type BookBinding, type RankBindingWrite } from './rank-binding.ts';

export type BookDraftDeps = {
  listRankFiles: () => string[];
  listBookFiles: () => string[];
  readFile: (path: string) => string | null;
  writeFile: (path: string, content: string) => void;
  today: () => string;
  log: (message: string) => void;
};

export type BookDraftOptions = {
  title?: string;
  platformId?: string;
  platformBookId?: string;
  slug: string;
  libraryRoot: string;
};

export type BookDraftResult = {
  status: 'created' | 'linked';
  bookId: string;
  authorId: string | null;
  authorCreated: boolean;
  platformBookId: string;
  periodKey: string | null;
  snapshotDate: string | null;
  backfilledRankFiles: string[];
};

export type BookDraftErrorCode = 'not-found' | 'exists' | 'invalid' | 'conflict';

export class BookDraftError extends Error {
  code: BookDraftErrorCode;

  constructor(code: BookDraftErrorCode, message: string) {
    super(message);
    this.name = 'BookDraftError';
    this.code = code;
  }
}

const SOURCE_PRIORITY: Record<string, number> = { api: 0, crawl: 1, manual: 2 };

const decode = <T>(raw: string, label: string, parse: (value: unknown) => T): T => {
  try {
    return parse(JSON.parse(raw));
  } catch (error) {
    throw new BookDraftError('invalid', `${label} 解析失败：${(error as Error).message}`);
  }
};

type RankMatch = { record: RankRecord; periodKey: string | null; snapshotDate: string | null };

const matchSnapshotKey = (match: RankMatch): string => match.periodKey ?? match.snapshotDate ?? '';

const pickRecord = (matches: RankMatch[], label: string): RankMatch => {
  const byPlatformBook = new Map<string, RankMatch[]>();
  for (const match of matches) {
    const bucket = byPlatformBook.get(match.record.platformBookId);
    if (bucket) bucket.push(match);
    else byPlatformBook.set(match.record.platformBookId, [match]);
  }

  if (byPlatformBook.size === 0) throw new BookDraftError('not-found', `榜单快照里没有${label}`);
  if (byPlatformBook.size > 1) {
    throw new BookDraftError(
      'invalid',
      `${label}命中了 ${byPlatformBook.size} 本书（平台书籍 id：${[...byPlatformBook.keys()].join('、')}），请先把快照收敛到一本`,
    );
  }

  const candidates = [...byPlatformBook.values()][0] ?? [];
  const bestBySnapshot = new Map<string, RankMatch>();
  for (const candidate of candidates) {
    const key = matchSnapshotKey(candidate);
    const previous = bestBySnapshot.get(key);
    const better =
      previous === undefined || (SOURCE_PRIORITY[candidate.record.sourceKind] ?? 9) < (SOURCE_PRIORITY[previous.record.sourceKind] ?? 9);
    if (better) bestBySnapshot.set(key, candidate);
  }

  const latestSnapshot = [...bestBySnapshot.keys()].sort().at(-1);
  if (latestSnapshot === undefined) throw new BookDraftError('not-found', `${label}没有可用的期号`);
  const chosen = bestBySnapshot.get(latestSnapshot);
  if (chosen === undefined) throw new BookDraftError('not-found', `${label}在 ${latestSnapshot} 没有记录`);
  return chosen;
};

const findExistingBookOwner = (platformId: string, platformBookId: string, deps: BookDraftDeps): string | null => {
  for (const file of deps.listBookFiles()) {
    const raw = deps.readFile(file);
    if (raw === null) continue;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      continue;
    }
    const parsed = bookFileSchema.safeParse(json);
    if (!parsed.success) continue;
    if (parsed.data.book.platformId === platformId && parsed.data.book.platformBookId === platformBookId) {
      return parsed.data.book.id;
    }
  }
  return null;
};

const prepareRankBackfills = (input: {
  platforms: ReturnType<typeof platformsFileSchema.parse>;
  deps: BookDraftDeps;
  extraBooks: BookBinding[];
}): RankBindingWrite[] => {
  const books = loadBookBindings({ listBookFiles: input.deps.listBookFiles, readFile: input.deps.readFile });
  const rankDocs = loadRankDocuments({ listRankFiles: input.deps.listRankFiles, readFile: input.deps.readFile });
  if (!rankDocs.ok) throw new BookDraftError('invalid', `${rankDocs.path}：${rankDocs.error}`);
  const boardPlatformById = new Map(input.platforms.boards.map((board) => [board.id, board.platformId]));
  const plan = bindRankFiles({
    files: rankDocs.files,
    books: [...books, ...input.extraBooks],
    boardPlatformById,
  });
  if (!plan.ok) throw new BookDraftError('invalid', `${plan.path}：${plan.error}`);
  return plan.writes;
};

const linkExistingBook = (input: {
  bookId: string;
  platformId: string;
  platformBookId: string;
  periodKey: string | null;
  snapshotDate: string | null;
  platforms: ReturnType<typeof platformsFileSchema.parse>;
  deps: BookDraftDeps;
}): BookDraftResult => {
  const backfilled = prepareRankBackfills({
    platforms: input.platforms,
    deps: input.deps,
    extraBooks: [{ id: input.bookId, platformId: input.platformId, platformBookId: input.platformBookId }],
  });
  for (const pending of backfilled) {
    input.deps.writeFile(pending.path, pending.content);
  }
  input.deps.log(`已绑定已有书目 ${input.bookId}（回填榜单 bookId：${backfilled.length} 个文件）`);
  return {
    status: 'linked',
    bookId: input.bookId,
    authorId: null,
    authorCreated: false,
    platformBookId: input.platformBookId,
    periodKey: input.periodKey,
    snapshotDate: input.snapshotDate,
    backfilledRankFiles: backfilled.map((entry) => entry.path),
  };
};

export const createBookFromRank = (options: BookDraftOptions, deps: BookDraftDeps): BookDraftResult => {
  const { libraryRoot, slug } = options;
  if (!/^[a-z0-9-]{1,40}$/u.test(slug)) {
    throw new BookDraftError('invalid', `slug 只能用小写字母、数字与连字符（1–40）：${slug}`);
  }
  const byPlatform = options.platformId !== undefined || options.platformBookId !== undefined;
  if (byPlatform) {
    if (!options.platformId || !options.platformBookId) {
      throw new BookDraftError('invalid', 'platformId 与 platformBookId 必须同时提供');
    }
  } else if (!options.title || options.title.trim() === '') {
    throw new BookDraftError('invalid', '缺少 --from-rank 书名或平台书籍标识');
  }

  const platformsRaw = deps.readFile(join(libraryRoot, 'platforms.json'));
  if (platformsRaw === null) throw new BookDraftError('invalid', '缺少 platforms.json');
  const platforms = decode(platformsRaw, 'platforms.json', (value) => platformsFileSchema.parse(value));
  const boardPlatform = new Map(platforms.boards.map((board) => [board.id, board.platformId]));

  const matches: RankMatch[] = [];
  for (const file of deps.listRankFiles()) {
    const raw = deps.readFile(file);
    if (raw === null) continue;
    const parsed = decode(raw, file, (value) => rankFileSchema.parse(value));
    for (const record of parsed.records) {
      if (byPlatform) {
        if (boardPlatform.get(parsed.boardId) !== options.platformId) continue;
        if (record.platformBookId !== options.platformBookId) continue;
      } else if (record.platformTitle !== options.title) {
        continue;
      }
      matches.push({ record, periodKey: parsed.periodKey, snapshotDate: parsed.snapshotDate });
    }
  }

  const label = byPlatform ? `平台书籍 ${options.platformId}/${options.platformBookId}` : `书名「${options.title}」`;
  const selected = pickRecord(matches, label);
  const record = selected.record;

  const board = platforms.boards.find((candidate) => candidate.id === record.boardId);
  if (!board) throw new BookDraftError('invalid', `榜单 ${record.boardId} 不在 platforms.json 里`);
  const platformId = board.platformId;

  const bookPath = join(libraryRoot, 'books', `${slug}.json`);
  const existingRaw = deps.readFile(bookPath);
  if (existingRaw !== null) {
    let existingId: string | null = null;
    try {
      const parsedExisting = bookFileSchema.safeParse(JSON.parse(existingRaw));
      if (
        parsedExisting.success &&
        parsedExisting.data.book.id === slug &&
        parsedExisting.data.book.platformId === platformId &&
        parsedExisting.data.book.platformBookId === record.platformBookId
      ) {
        existingId = slug;
      }
    } catch {
      existingId = null;
    }
    if (existingId === null) {
      throw new BookDraftError('exists', `书目文件 ${slug} 已存在但平台书号不一致或无法解析，无法绑定`);
    }
    return linkExistingBook({
      bookId: existingId,
      platformId,
      platformBookId: record.platformBookId,
      periodKey: selected.periodKey,
      snapshotDate: selected.snapshotDate,
      platforms,
      deps,
    });
  }
  const owner = findExistingBookOwner(platformId, record.platformBookId, deps);
  if (owner !== null) {
    return linkExistingBook({
      bookId: owner,
      platformId,
      platformBookId: record.platformBookId,
      periodKey: selected.periodKey,
      snapshotDate: selected.snapshotDate,
      platforms,
      deps,
    });
  }

  const authorsPath = join(libraryRoot, 'authors.json');
  const authorsRaw = deps.readFile(authorsPath);
  const authors = authorsRaw === null ? [] : decode(authorsRaw, 'authors.json', (value) => authorsFileSchema.parse(value));

  const authorName = record.platformAuthorName?.trim() ?? '';
  const title = record.platformTitle ?? options.title ?? '';
  if (title.trim() === '') throw new BookDraftError('invalid', `榜单记录里缺少书名，无法建书目：${label}`);

  let matched: ReturnType<typeof matchAuthor> | null = null;
  let authorPending = false;
  if (authorName === '' && record.platformAuthorId === null) {
    authorPending = true;
  } else if (authorName === '') {
    throw new BookDraftError('invalid', `榜单记录里缺少作者名，无法建书目：${label}`);
  } else {
    try {
      matched = matchAuthor({ authors, platformId, platformAuthorId: record.platformAuthorId, name: authorName });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (record.platformAuthorId === null && /缺少平台作者 id/u.test(message)) {
        authorPending = true;
      } else {
        throw new BookDraftError('conflict', message);
      }
    }
  }

  const today = deps.today();
  const notes = authorPending ? '由榜单快照生成，待人工确认；作者待补' : '由榜单快照生成，待人工确认';
  const bookFile = {
    book: {
      id: slug,
      title,
      altTitles: [],
      platformId,
      platformBookId: record.platformBookId,
      platformCategory: record.platformCategory,
      platformTags: [],
      status: record.platformStatus,
      genderChannel: 'unknown',
      wordCount: null,
      publishStartYear: null,
      synopsis: null,
      importanceTier: 'untiered',
      includedReason: ['由榜单快照生成，待确认'],
      sourceKind: record.sourceKind,
      sourceUrl: null,
      createdAt: today,
      updatedAt: today,
      notes,
    },
    authors: matched === null ? [] : [{ authorId: matched.author.id, role: 'author', order: 1 }],
    novelSource: null,
    chapters: [],
    observations: [],
    evidences: [],
    metrics: [],
  };

  const verifiedBook = bookFileSchema.safeParse(bookFile);
  if (!verifiedBook.success) {
    throw new BookDraftError(
      'invalid',
      `生成的科目不符合 schema：${verifiedBook.error.issues[0]?.path.join('.') ?? ''} ${verifiedBook.error.issues[0]?.message ?? ''}`,
    );
  }
  const verifiedAuthors = authorsFileSchema.safeParse(authors);
  if (!verifiedAuthors.success) {
    throw new BookDraftError('invalid', `写回 authors.json 后不符合 schema：${verifiedAuthors.error.issues[0]?.message ?? ''}`);
  }

  const rankBackfills = prepareRankBackfills({
    platforms,
    deps,
    extraBooks: [{ id: slug, platformId, platformBookId: record.platformBookId }],
  });

  if (matched !== null && (matched.created || matched.changed)) {
    deps.writeFile(authorsPath, `${JSON.stringify(verifiedAuthors.data, null, 2)}\n`);
    deps.log(`${matched.created ? '新建' : '回填'}作者 ${matched.author.id}（${matched.author.name}）`);
  }
  deps.writeFile(bookPath, `${JSON.stringify(verifiedBook.data, null, 2)}\n`);
  deps.log(`写入书目 ${slug}：平台 ${platformId} / id ${record.platformBookId}`);
  for (const pending of rankBackfills) {
    deps.writeFile(pending.path, pending.content);
  }
  if (rankBackfills.length > 0) {
    deps.log(`回填榜单 bookId：${rankBackfills.length} 个文件`);
  }

  return {
    status: 'created',
    bookId: slug,
    authorId: matched?.author.id ?? null,
    authorCreated: matched?.created ?? false,
    platformBookId: record.platformBookId,
    periodKey: selected.periodKey,
    snapshotDate: selected.snapshotDate,
    backfilledRankFiles: rankBackfills.map((entry) => entry.path),
  };
};
