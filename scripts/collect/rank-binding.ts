import {
  bookFileSchema,
  rankFileSchema,
  type BookFile,
  type RankFile,
} from '../../packages/schema/src/index.ts';

export type BookBinding = {
  id: string;
  platformId: string;
  platformBookId: string;
};

export type RankFileDocument = {
  path: string;
  data: RankFile;
};

export type RankBindingClear = {
  bookId: string;
  oldKeys: Array<{ platformId: string; platformBookId: string }>;
};

export type RankBindingWrite = {
  path: string;
  content: string;
  data: RankFile;
};

export type OwnerIndex = {
  owners: Map<string, string>;
  conflicts: string[];
};

export type RankBindingFileResult =
  | { ok: true; file: RankFileDocument; changed: boolean; boundCount: number; unboundCount: number }
  | { ok: false; error: string; path: string };

export type RankBindingResult =
  | {
      ok: true;
      writes: RankBindingWrite[];
      changedFiles: string[];
      boundCount: number;
      unboundCount: number;
      conflicts: string[];
    }
  | { ok: false; error: string; path: string };

export const bindingOfBook = (book: BookFile['book']): BookBinding => ({
  id: book.id,
  platformId: book.platformId,
  platformBookId: book.platformBookId,
});

export const buildOwnerIndex = (books: BookBinding[]): OwnerIndex => {
  const idsByKey = new Map<string, Set<string>>();
  for (const book of books) {
    if (book.platformBookId === '') continue;
    const key = `${book.platformId}:${book.platformBookId}`;
    const ids = idsByKey.get(key) ?? new Set<string>();
    ids.add(book.id);
    idsByKey.set(key, ids);
  }
  const owners = new Map<string, string>();
  const conflicts: string[] = [];
  for (const [key, ids] of idsByKey.entries()) {
    if (ids.size === 1) owners.set(key, [...ids][0] as string);
    else conflicts.push(`平台书号重复：${key} 同时属于 ${[...ids].sort((left, right) => left.localeCompare(right)).join('、')}`);
  }
  return { owners, conflicts };
};

export const bindRankFile = (input: {
  file: RankFileDocument;
  ownerIndex: OwnerIndex;
  boardPlatformById: Map<string, string>;
  clear?: RankBindingClear;
}): RankBindingFileResult => {
  const oldKeySet = new Set((input.clear?.oldKeys ?? []).map((key) => `${key.platformId}:${key.platformBookId}`));
  let boundCount = 0;
  let unboundCount = 0;
  let changed = false;
  const records = input.file.data.records.map((record) => {
    let next = record;
    if (input.clear !== undefined && next.bookId === input.clear.bookId) {
      const boardPlatform = input.boardPlatformById.get(next.boardId);
      if (boardPlatform !== undefined && oldKeySet.has(`${boardPlatform}:${next.platformBookId}`)) {
        next = { ...next, bookId: null };
        unboundCount += 1;
        changed = true;
      }
    }
    if (next.bookId === null) {
      const boardPlatform = input.boardPlatformById.get(next.boardId);
      if (boardPlatform !== undefined) {
        const owner = input.ownerIndex.owners.get(`${boardPlatform}:${next.platformBookId}`);
        if (owner !== undefined) {
          next = { ...next, bookId: owner };
          boundCount += 1;
          changed = true;
        }
      }
    }
    return next;
  });
  if (!changed) {
    return { ok: true, file: input.file, changed: false, boundCount: 0, unboundCount: 0 };
  }
  const verified = rankFileSchema.safeParse({ ...input.file.data, records });
  if (!verified.success) {
    const issue = verified.error.issues[0];
    return {
      ok: false,
      path: input.file.path,
      error: `榜单快照写入后不符合 schema：${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim(),
    };
  }
  return {
    ok: true,
    file: { path: input.file.path, data: verified.data },
    changed: true,
    boundCount,
    unboundCount,
  };
};

export const bindRankFiles = (input: {
  files: RankFileDocument[];
  books: BookBinding[];
  boardPlatformById: Map<string, string>;
  clear?: RankBindingClear;
}): RankBindingResult => {
  const ownerIndex = buildOwnerIndex(input.books);
  const writes: RankBindingWrite[] = [];
  const changedFiles: string[] = [];
  let boundCount = 0;
  let unboundCount = 0;
  for (const file of input.files) {
    const result = bindRankFile({
      file,
      ownerIndex,
      boardPlatformById: input.boardPlatformById,
      ...(input.clear === undefined ? {} : { clear: input.clear }),
    });
    if (!result.ok) return result;
    boundCount += result.boundCount;
    unboundCount += result.unboundCount;
    if (!result.changed) continue;
    changedFiles.push(result.file.path);
    writes.push({
      path: result.file.path,
      content: `${JSON.stringify(result.file.data, null, 2)}\n`,
      data: result.file.data,
    });
  }
  return {
    ok: true,
    writes,
    changedFiles,
    boundCount,
    unboundCount,
    conflicts: ownerIndex.conflicts,
  };
};

export const loadBookBindings = (input: {
  listBookFiles: () => string[];
  readFile: (path: string) => string | null;
}): BookBinding[] => {
  const books: BookBinding[] = [];
  for (const file of input.listBookFiles()) {
    const raw = input.readFile(file);
    if (raw === null) continue;
    let json: unknown;
    try {
      json = JSON.parse(raw) as unknown;
    } catch {
      continue;
    }
    const parsed = bookFileSchema.safeParse(json);
    if (!parsed.success) continue;
    books.push(bindingOfBook(parsed.data.book));
  }
  return books;
};

export const loadRankDocuments = (input: {
  listRankFiles: () => string[];
  readFile: (path: string) => string | null;
}): { ok: true; files: RankFileDocument[] } | { ok: false; error: string; path: string } => {
  const files: RankFileDocument[] = [];
  for (const path of input.listRankFiles()) {
    const raw = input.readFile(path);
    if (raw === null) continue;
    let json: unknown;
    try {
      json = JSON.parse(raw) as unknown;
    } catch (error) {
      return { ok: false, path, error: `榜单文件解析失败：${(error as Error).message}` };
    }
    const parsed = rankFileSchema.safeParse(json);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return {
        ok: false,
        path,
        error: `榜单文件不符合 schema：${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim(),
      };
    }
    files.push({ path, data: parsed.data });
  }
  return { ok: true, files };
};
