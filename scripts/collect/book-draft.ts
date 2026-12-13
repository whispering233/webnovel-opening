import { join } from 'node:path';
import {
  authorsFileSchema,
  bookFileSchema,
  platformsFileSchema,
  rankFileSchema,
  type Author,
  type RankRecord,
} from '../../packages/schema/src/index.ts';

export type BookDraftDeps = {
  listRankFiles: () => string[];
  readFile: (path: string) => string | null;
  writeFile: (path: string, content: string) => void;
  today: () => string;
  log: (message: string) => void;
};

export type BookDraftOptions = {
  title: string;
  slug: string;
  libraryRoot: string;
};

export type BookDraftResult = {
  bookId: string;
  authorId: string;
  authorCreated: boolean;
  platformBookId: string;
  periodKey: string;
};

const SOURCE_PRIORITY: Record<string, number> = { api: 0, crawl: 1, manual: 2 };

const decode = <T>(raw: string, label: string, parse: (value: unknown) => T): T => {
  try {
    return parse(JSON.parse(raw));
  } catch (error) {
    throw new Error(`${label} 解析失败：${(error as Error).message}`);
  }
};

const pickRecord = (matches: Array<{ record: RankRecord; periodKey: string }>, title: string): RankRecord => {
  const byPlatformBook = new Map<string, Array<{ record: RankRecord; periodKey: string }>>();
  for (const match of matches) {
    const bucket = byPlatformBook.get(match.record.platformBookId);
    if (bucket) bucket.push(match);
    else byPlatformBook.set(match.record.platformBookId, [match]);
  }

  if (byPlatformBook.size === 0) throw new Error(`榜单快照里没有书名「${title}」`);
  if (byPlatformBook.size > 1) {
    throw new Error(`「${title}」命中了 ${byPlatformBook.size} 本书（平台书籍 id：${[...byPlatformBook.keys()].join('、')}），请先把快照收敛到一本`);
  }

  const candidates = [...byPlatformBook.values()][0] ?? [];
  const bestByPeriod = new Map<string, RankRecord>();
  for (const candidate of candidates) {
    const previous = bestByPeriod.get(candidate.periodKey);
    const better =
      previous === undefined || (SOURCE_PRIORITY[candidate.record.sourceKind] ?? 9) < (SOURCE_PRIORITY[previous.sourceKind] ?? 9);
    if (better) bestByPeriod.set(candidate.periodKey, candidate.record);
  }

  const latestPeriod = [...bestByPeriod.keys()].sort().at(-1);
  if (latestPeriod === undefined) throw new Error(`「${title}」没有可用的期号`);
  const chosen = bestByPeriod.get(latestPeriod);
  if (chosen === undefined) throw new Error(`「${title}」在 ${latestPeriod} 没有记录`);
  return chosen;
};

const matchAuthor = (input: {
  authors: Author[];
  platformId: string;
  platformAuthorId: string | null;
  name: string;
}): { author: Author; created: boolean; changed: boolean } => {
  const { authors, platformId, platformAuthorId, name } = input;

  if (platformAuthorId !== null) {
    const byPlatformId = authors.find((author) => author.platformAuthorIds[platformId] === platformAuthorId);
    if (byPlatformId) {
      if (byPlatformId.name !== name) {
        throw new Error(`平台作者 id ${platformAuthorId} 已属于「${byPlatformId.name}」，与页面上的「${name}」不一致`);
      }
      return { author: byPlatformId, created: false, changed: false };
    }
  }

  const byName = authors.find((author) => author.name === name);
  if (byName) {
    if (platformAuthorId === null) return { author: byName, created: false, changed: false };
    const existing = byName.platformAuthorIds[platformId];
    if (existing !== undefined && existing !== platformAuthorId) {
      throw new Error(`作者「${name}」在 ${platformId} 已登记平台作者 id ${existing}，与页面的 ${platformAuthorId} 不一致`);
    }
    byName.platformAuthorIds[platformId] = platformAuthorId;
    return { author: byName, created: false, changed: existing === undefined };
  }

  if (platformAuthorId === null) {
    throw new Error(`作者「${name}」缺少平台作者 id，无法生成稳定的 author id，请手工录入`);
  }

  const author: Author = {
    id: `${platformId}-a${platformAuthorId}`,
    name,
    aliases: [],
    platformAuthorIds: { [platformId]: platformAuthorId },
    notes: null,
  };
  authors.push(author);
  return { author, created: true, changed: false };
};

export const createBookFromRank = (options: BookDraftOptions, deps: BookDraftDeps): BookDraftResult => {
  const { libraryRoot, title, slug } = options;

  const platformsRaw = deps.readFile(join(libraryRoot, 'platforms.json'));
  if (platformsRaw === null) throw new Error('缺少 platforms.json');
  const platforms = decode(platformsRaw, 'platforms.json', (value) => platformsFileSchema.parse(value));

  const matches: Array<{ record: RankRecord; periodKey: string }> = [];
  for (const file of deps.listRankFiles()) {
    const raw = deps.readFile(file);
    if (raw === null) continue;
    const parsed = decode(raw, file, (value) => rankFileSchema.parse(value));
    for (const record of parsed.records) {
      if (record.platformTitle === title) matches.push({ record, periodKey: parsed.periodKey });
    }
  }

  const record = pickRecord(matches, title);

  const board = platforms.boards.find((candidate) => candidate.id === record.boardId);
  if (!board) throw new Error(`榜单 ${record.boardId} 不在 platforms.json 里`);
  const platformId = board.platformId;

  const bookPath = join(libraryRoot, 'books', `${slug}.json`);
  if (deps.readFile(bookPath) !== null) throw new Error(`书目文件已存在：${slug}（不覆盖人工录入的书目）`);

  const authorsPath = join(libraryRoot, 'authors.json');
  const authorsRaw = deps.readFile(authorsPath);
  const authors = authorsRaw === null ? [] : decode(authorsRaw, 'authors.json', (value) => authorsFileSchema.parse(value));

  const authorName = record.platformAuthorName ?? '';
  if (authorName === '') throw new Error(`榜单记录里缺少作者名，无法建书目：${title}`);

  const matched = matchAuthor({ authors, platformId, platformAuthorId: record.platformAuthorId, name: authorName });

  const today = deps.today();
  const bookFile = {
    book: {
      id: slug,
      title: record.platformTitle ?? title,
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
      sourceKind: 'crawl',
      createdAt: today,
      updatedAt: today,
      notes: '由榜单快照生成，待人工确认',
    },
    authors: [{ authorId: matched.author.id, role: 'author', order: 1 }],
    novelSource: null,
    chapters: [],
    observations: [],
    evidences: [],
    metrics: [],
  };

  const verifiedBook = bookFileSchema.safeParse(bookFile);
  if (!verifiedBook.success) {
    throw new Error(`生成的科目不符合 schema：${verifiedBook.error.issues[0]?.path.join('.') ?? ''} ${verifiedBook.error.issues[0]?.message ?? ''}`);
  }
  const verifiedAuthors = authorsFileSchema.safeParse(authors);
  if (!verifiedAuthors.success) {
    throw new Error(`写回 authors.json 后不符合 schema：${verifiedAuthors.error.issues[0]?.message ?? ''}`);
  }

  if (matched.created || matched.changed) {
    deps.writeFile(authorsPath, `${JSON.stringify(verifiedAuthors.data, null, 2)}\n`);
    deps.log(`${matched.created ? '新建' : '回填'}作者 ${matched.author.id}（${matched.author.name}）`);
  }
  deps.writeFile(bookPath, `${JSON.stringify(verifiedBook.data, null, 2)}\n`);
  deps.log(`写入书目 ${slug}：平台 ${platformId} / id ${record.platformBookId}`);

  return {
    bookId: slug,
    authorId: matched.author.id,
    authorCreated: matched.created,
    platformBookId: record.platformBookId,
    periodKey: record.periodKey ?? '',
  };
};
