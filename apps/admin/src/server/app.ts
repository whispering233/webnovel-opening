import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { authorsFileSchema, bookFileSchema, platformsFileSchema } from '@webnovel/schema';
import { parseAcquisitionMeta } from '../../../../scripts/acquisition-meta.ts';
import { fetchBytesViaBrowser, fetchDom, resolveBrowser, searchFormViaBrowser } from '../../../../scripts/collect/browser.ts';
import {
  runManualBytesImport,
  runWebDownload,
  type DownloadFileDeps,
  type DownloadOutcome,
} from '../../../../scripts/download/book.ts';
import { DOWNLOAD } from '../../../../scripts/download/config.ts';
import {
  DOWNLOAD_SOURCE_ADAPTERS,
  assertDownloadAdapters,
  hasSearchableDownloadSource,
  listSearchableDownloadSources,
  resolveDownloadSourceByUrl,
} from '../../../../scripts/download/sources.ts';
import {
  DownloadAdapterError,
  type DownloadNetwork,
  type DownloadSearchCandidate,
  type DownloadSearchFormInput,
  type DownloadSourceAdapter,
} from '../../../../scripts/download/types.ts';
import { runImport } from '../../../../scripts/annotate/store.ts';
import { validateBookForApi } from './book-validation.ts';
import { validateCommentaryMarkdown } from './commentary.ts';
import {
  adapterSearchCooldownSeconds,
  annotateSearchCandidates,
  beginAdapterSearch,
  createDownloadSearchState,
  endAdapterSearch,
  isAdapterSearchInFlight,
} from './download-search.ts';
import { sanitizeUserFacingReason } from './download-reason.ts';
import { ApiError } from './api-error.ts';
import { BOOK_ID_RE, deleteBook } from './book-delete.ts';
import { buildCheckData } from './check-service.ts';
import {
  fail,
  ok,
  readBytesIfExists,
  readTextIfExists,
  sha256Text,
  writeFileAtomic,
} from './io.ts';
import { bindRankFiles, bindingOfBook, loadBookBindings, loadRankDocuments } from '../../../../scripts/collect/rank-binding.ts';
import { readSplitReportFile, runSplitService, saveSplitExclusions } from './split-service.ts';
import { collectRankPeriod, generateBooksFromRank, getRankHistoryView, getRanksView, saveManualRankPeriod } from './rank-service.ts';
import { runAdminEnrich, runAdminSourcesSync, type SourceAdminOverrides } from './source-service.ts';

export type AdminAppDeps = {
  root?: string;
  now?: () => string;
  fetchPage?: (url: string) => Promise<string>;
  fetchBytes?: (input: { url: string; pageUrl?: string }) => Promise<{ bytes: Uint8Array; fileName: string | null }>;
  searchForm?: (input: DownloadSearchFormInput) => Promise<string>;
  downloadAdapters?: DownloadSourceAdapter[];
  sleep?: (ms: number) => Promise<void>;
  browserPath?: string | null;
  writeFile?: (path: string, content: string) => void;
} & SourceAdminOverrides;

const defaultRoot = (): string => resolve(fileURLToPath(new URL('../../../../', import.meta.url)));

const parseExpectedMtime = (request: Request): number | null | 'invalid' => {
  const url = new URL(request.url);
  const query = url.searchParams.get('expectedMtime') ?? url.searchParams.get('mtime');
  const header =
    request.headers.get('x-expected-mtime') ??
    request.headers.get('if-match')?.replace(/^W\//u, '').replace(/^"|"$/gu, '') ??
    null;
  const value = query ?? header;
  if (value === null || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 'invalid';
};

const readJsonBody = async (request: Request): Promise<unknown> => {
  const text = await request.text();
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new ApiError('1001', `请求体不是合法 JSON：${(error as Error).message}`);
  }
};

const commentaryPathFor = (root: string, id: string): string => join(root, 'data', 'library', 'books', `${id}.md`);

const makeDownloadNetwork = (deps: AdminAppDeps): DownloadNetwork => ({
  fetchPage:
    deps.fetchPage ??
    ((target: string) => fetchDom(target, { browserPath: deps.browserPath ?? resolveBrowser(), timeoutMs: 45_000 })),
  fetchBytes:
    deps.fetchBytes ??
    ((target: { url: string; pageUrl?: string }) =>
      fetchBytesViaBrowser({ ...target, browserPath: deps.browserPath ?? resolveBrowser() })),
  searchForm:
    deps.searchForm ??
    ((input: DownloadSearchFormInput) =>
      searchFormViaBrowser({ ...input, browserPath: deps.browserPath ?? resolveBrowser() })),
});

const listBookFiles = (root: string): string[] => {
  const dir = join(root, 'data', 'library', 'books');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(dir, name));
};

const listRankFiles = (root: string): string[] => {
  const dir = join(root, 'data', 'library', 'ranks');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(dir, name));
};

const loadAuthorNames = (root: string): Map<string, string> => {
  const authorsPath = join(root, 'data', 'library', 'authors.json');
  if (!existsSync(authorsPath)) return new Map();
  try {
    const parsed = authorsFileSchema.safeParse(JSON.parse(readFileSync(authorsPath, 'utf8')));
    if (!parsed.success) return new Map();
    return new Map(parsed.data.map((author) => [author.id, author.name]));
  } catch {
    return new Map();
  }
};

type SampleStage = 'qualified' | 'pending_split' | 'split_failed' | 'failed' | 'missing' | 'invalid';

const PENDING_SPLIT_REASONS = new Set([
  '已下载并清洗，待切章',
  '已获取并清洗，待切章',
  '已上传，待切章',
  '已导入，待切章',
  '已重新清洗，待切章',
]);

const SPLIT_FAILED_PREFIXES = ['切章判据未通过：', '写回事实源校验失败：'];

const sampleStageFromMeta = (status: 'qualified' | 'unqualified', reason: string): SampleStage => {
  if (status === 'qualified') return 'qualified';
  const trimmed = reason.trim();
  if (PENDING_SPLIT_REASONS.has(trimmed)) return 'pending_split';
  if (SPLIT_FAILED_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) return 'split_failed';
  return 'failed';
};

const sampleStatusOf = (
  root: string,
  bookId: string,
  adapters: DownloadSourceAdapter[] = DOWNLOAD_SOURCE_ADAPTERS,
): { sampleStatus: 'qualified' | 'unqualified' | 'missing'; sampleReason: string; sampleStage: SampleStage } => {
  const metaPath = join(root, 'data', 'raw-novel', `${bookId}.meta.json`);
  if (!existsSync(metaPath)) {
    return { sampleStatus: 'missing', sampleReason: '本地无获取状态（data/raw-novel/{id}.meta.json 缺失）', sampleStage: 'missing' };
  }
  try {
    const meta = parseAcquisitionMeta(readFileSync(metaPath, 'utf8'));
    return {
      sampleStatus: meta.status,
      sampleReason: sanitizeUserFacingReason(meta.reason, { source: meta.source, sourceUrl: meta.sourceUrl, adapters }),
      sampleStage: sampleStageFromMeta(meta.status, meta.reason),
    };
  } catch (error) {
    return {
      sampleStatus: 'unqualified',
      sampleReason: `本地获取状态解析失败：${(error as Error).message}`,
      sampleStage: 'invalid',
    };
  }
};

const makeDownloadFiles = (root: string, now: () => string): DownloadFileDeps => ({
  rawDir: join(root, 'data', 'raw-novel'),
  readText: readTextIfExists,
  readBytes: readBytesIfExists,
  writeTextAtomic: writeFileAtomic,
  writeBytesAtomic: (path, bytes) => writeFileAtomic(path, bytes),
  now,
  log: () => {},
});

const isFileLike = (value: unknown): value is { arrayBuffer: () => Promise<ArrayBuffer>; name: string } =>
  typeof value === 'object' && value !== null && 'arrayBuffer' in value && typeof (value as { arrayBuffer?: unknown }).arrayBuffer === 'function';

const failureFromWebOutcome = (
  outcome: DownloadOutcome,
  adapters: DownloadSourceAdapter[],
): { code: string; data: Record<string, unknown> } => {
  const message = sanitizeUserFacingReason(outcome.error ?? outcome.meta.reason, {
    source: outcome.meta.source,
    sourceUrl: outcome.meta.sourceUrl,
    adapters,
  });
  if (outcome.errorKind === 'rate-limit') {
    return { code: '1008', data: { retryAfterSeconds: Math.max(1, outcome.retryAfterSeconds ?? 60), reason: message } };
  }
  return { code: '1007', data: { reason: message } };
};

const failureFromManualOutcome = (message: string): { code: string; data: Record<string, unknown> } => ({
  code: '1004',
  data: { reason: message },
});

type DownloadProgressPhase = 'idle' | 'preparing' | 'book-page' | 'downloading' | 'cleaning' | 'writing' | 'done' | 'failed';

type DownloadProgressState = {
  active: boolean;
  phase: DownloadProgressPhase;
  message: string;
  startedAt: string | null;
  updatedAt: string | null;
};

const IDLE_DOWNLOAD_PROGRESS: DownloadProgressState = {
  active: false,
  phase: 'idle',
  message: '当前没有进行中的下载。',
  startedAt: null,
  updatedAt: null,
};

type AiReviewSummary = {
  available: boolean;
  unreadable: boolean;
  createdAt: string | null;
  itemCount: number;
  dimensionCount: number;
  hasReport: boolean;
};

const unavailableAiReviewSummary = (unreadable: boolean): AiReviewSummary => ({
  available: false,
  unreadable,
  createdAt: null,
  itemCount: 0,
  dimensionCount: 0,
  hasReport: false,
});

const readAiReviewSummary = (root: string, id: string): AiReviewSummary => {
  const reviewDir = join(root, '.data', 'ai-review', id);
  const draftPath = join(reviewDir, 'draft.json');
  if (!existsSync(draftPath)) return unavailableAiReviewSummary(false);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(draftPath, 'utf8')) as unknown;
  } catch {
    return unavailableAiReviewSummary(true);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return unavailableAiReviewSummary(true);
  const record = parsed as Record<string, unknown>;
  const observations = Array.isArray(record.observations) ? record.observations : [];
  const dimensionIds = new Set<string>();
  for (const observation of observations) {
    if (typeof observation !== 'object' || observation === null || Array.isArray(observation)) continue;
    const dimensionId = (observation as Record<string, unknown>).dimensionId;
    if (typeof dimensionId === 'string') dimensionIds.add(dimensionId);
  }
  return {
    available: true,
    unreadable: false,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : null,
    itemCount: observations.length,
    dimensionCount: dimensionIds.size,
    hasReport: existsSync(join(reviewDir, 'report.md')),
  };
};

const bookFilePathFor = (root: string, id: string): string => resolve(root, 'data', 'library', 'books', `${id}.json`);

const issuePathLabel = (relativePath: string): string => {
  if (relativePath.startsWith('data/library/books/')) return 'book';
  if (relativePath.startsWith('data/preprocess-novel/')) return 'corpus';
  if (relativePath.startsWith('data/library/')) return 'library';
  return 'draft';
};

const sanitizeIssuePath = (path: string, root: string): string => {
  const normalizedRoot = root.replaceAll('\\', '/').replace(/\/+$/u, '');
  const normalizedPath = path.replaceAll('\\', '/');
  const rootPrefix = `${normalizedRoot}/`;
  if (normalizedPath === normalizedRoot || normalizedPath.startsWith(rootPrefix)) {
    return issuePathLabel(normalizedPath.slice(rootPrefix.length));
  }
  if (/^[A-Za-z]:\//u.test(normalizedPath) || normalizedPath.startsWith('/')) return 'draft';
  if (normalizedPath.startsWith('data/') || normalizedPath.startsWith('.data/')) return issuePathLabel(normalizedPath);
  if (normalizedPath.includes('/')) return 'draft';
  return path;
};

const sanitizeIssueMessage = (message: string, root: string): string => {
  let text = message;
  for (const prefix of new Set([root, root.replaceAll('\\', '/'), root.replaceAll('/', '\\')])) {
    if (prefix.length > 0) text = text.replaceAll(prefix, '');
  }
  const cleaned = text
    .replaceAll('事实源', '当前数据')
    .replaceAll('--book', '当前书目')
    .replaceAll('校验', '检查')
    .replace(/[A-Za-z]:[\\/][^\s；;，,。：:）)]*/gu, '')
    .replace(/(^|[\s：:（(])(?:[A-Za-z]:)?[\\/][^\s；;，,。：:）)]*/gu, '$1')
    .replace(/(?:data|\.data|apps|packages|scripts)[\\/][^\s；;，,。：:）)]*/gu, '')
    .replace(/[^\s；;，,。：:）)]*\\[^\s；;，,。：:）)]*/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return cleaned === '' ? '草稿内容不符合要求' : cleaned;
};

const sanitizeImportIssues = (
  issues: Array<{ path: string; message: string }>,
  root: string,
): Array<{ path: string; message: string }> =>
  issues.map((issue) => ({ path: sanitizeIssuePath(issue.path, root), message: sanitizeIssueMessage(issue.message, root) }));

const importFailurePayload = (
  result: { issues: Array<{ path: string; message: string }>; exitCode: number },
  context: { root: string; bookId: string },
): { code: '1002' | '1003' | '1004'; data: Record<string, unknown>; msg: string } => {
  if (result.exitCode === 3) {
    const message = '该书切章样本缺失或与当前数据不一致，请先完成切章。';
    return { code: '1003', data: { message }, msg: message };
  }
  const expectedBookPath = bookFilePathFor(context.root, context.bookId);
  const bookMissing =
    !existsSync(expectedBookPath) &&
    result.issues.some((issue) => {
      if (!issue.path) return false;
      try {
        return resolve(issue.path) === expectedBookPath;
      } catch {
        return false;
      }
    });
  if (result.exitCode === 2 && bookMissing) {
    const message = '未找到可导入的草稿或书目';
    return { code: '1002', data: { message }, msg: message };
  }
  const message = 'AI 评审草稿未通过检查';
  return {
    code: '1004',
    data: { message, issues: sanitizeImportIssues(result.issues, context.root) },
    msg: message,
  };
};

export const createApp = (deps: AdminAppDeps = {}): Hono => {
  const root = deps.root ?? defaultRoot();
  const now = deps.now ?? (() => new Date().toISOString());
  const writeFileForPut = deps.writeFile ?? writeFileAtomic;
  const adapters = deps.downloadAdapters ?? DOWNLOAD_SOURCE_ADAPTERS;
  assertDownloadAdapters(adapters);
  const app = new Hono();
  let collectInFlight = false;
  const downloadProgress = new Map<string, DownloadProgressState>();
  const downloadSearch = createDownloadSearchState();

  app.onError((error, c) => {
    if (error instanceof ApiError) return c.json(fail(error.code, error.data ?? { message: error.message }));
    return c.json(fail('1004', { message: error instanceof Error ? error.message : String(error) }));
  });

  app.get('/api/books', (c) => {
    const platform = c.req.query('platform') ?? null;
    const tier = c.req.query('tier') ?? null;
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const authorNames = loadAuthorNames(root);
    const books = [];
    for (const file of listBookFiles(root)) {
      let parsed: ReturnType<typeof bookFileSchema.safeParse>;
      try {
        parsed = bookFileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')) as unknown);
      } catch {
        continue;
      }
      if (!parsed.success) continue;
      const data = parsed.data;
      if (platform !== null && data.book.platformId !== platform) continue;
      if (tier !== null && data.book.importanceTier !== tier) continue;
      if (q !== '') {
        const authorText = data.authors.map((entry) => authorNames.get(entry.authorId) ?? '').join(' ').toLowerCase();
        if (!data.book.title.toLowerCase().includes(q) && !authorText.includes(q)) continue;
      }
      const local = sampleStatusOf(root, data.book.id, adapters);
      books.push({
        id: data.book.id,
        title: data.book.title,
        platformId: data.book.platformId,
        platformCategory: data.book.platformCategory,
        status: data.book.status,
        importanceTier: data.book.importanceTier,
        includedReason: data.book.includedReason,
        observationCount: data.observations.length,
        evidenceCount: data.evidences.length,
        assessedDimensionCount: new Set(data.observations.map((observation) => observation.dimensionId)).size,
        updatedAt: data.book.updatedAt,
        sourceUrl: data.book.sourceUrl,
        sampleStatus: local.sampleStatus,
        sampleReason: local.sampleReason,
        sampleStage: local.sampleStage,
      });
    }
    return c.json(ok(books));
  });

  app.get('/api/books/:id', (c) => {
    const id = c.req.param('id');
    const bookPath = join(root, 'data', 'library', 'books', `${id}.json`);
    if (!existsSync(bookPath)) return c.json(fail('1002', { path: bookPath, message: '书目不存在' }));
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(bookPath, 'utf8')) as unknown;
    } catch (error) {
      return c.json(fail('1004', { path: bookPath, message: `书目解析失败：${(error as Error).message}` }));
    }
    const parsed = bookFileSchema.safeParse(raw);
    if (!parsed.success) return c.json(fail('1004', { path: bookPath, message: '书目不符合 schema' }));
    const mtimeMs = statSync(bookPath).mtimeMs;
    c.header('X-File-Mtime', String(mtimeMs));
    c.header('ETag', `"${mtimeMs}"`);
    return c.json(ok(parsed.data));
  });

  app.put('/api/books/:id', async (c) => {
    const id = c.req.param('id');
    const bookPath = join(root, 'data', 'library', 'books', `${id}.json`);
    if (!existsSync(bookPath)) return c.json(fail('1002', { path: bookPath, message: '书目不存在' }));
    const expected = parseExpectedMtime(c.req.raw);
    if (expected === 'invalid') return c.json(fail('1001', { path: 'expectedMtime', message: 'mtime 必须是数字' }));
    if (expected !== null) {
      const currentMtime = statSync(bookPath).mtimeMs;
      if (Math.round(currentMtime) !== Math.round(expected)) {
        return c.json(fail('1006', { path: bookPath, expectedMtime: expected, currentMtime }));
      }
    }
    const raw = await readJsonBody(c.req.raw);
    if (raw === undefined) return c.json(fail('1001', { message: '缺少请求体' }));
    const result = validateBookForApi({ root, bookId: id, raw, now });
    if (!result.ok) {
      const first = result.issues[0];
      return c.json(
        fail(result.code, {
          issues: result.issues,
          ...(first ? { path: first.path, expected: first.message } : {}),
          ...(result.hint ? { hint: result.hint } : {}),
        }),
      );
    }
    let oldBook: ReturnType<typeof bookFileSchema.parse>['book'] | null = null;
    try {
      const parsedOld = bookFileSchema.safeParse(JSON.parse(readFileSync(bookPath, 'utf8')) as unknown);
      if (parsedOld.success) oldBook = parsedOld.data.book;
    } catch {
      oldBook = null;
    }
    const platformsPath = join(root, 'data', 'library', 'platforms.json');
    let platformsRaw: unknown;
    try {
      platformsRaw = JSON.parse(readFileSync(platformsPath, 'utf8')) as unknown;
    } catch (readError) {
      return c.json(fail('1004', { path: platformsPath, message: `读取榜单配置失败：${(readError as Error).message}` }));
    }
    const platformsParsed = platformsFileSchema.safeParse(platformsRaw);
    if (!platformsParsed.success) return c.json(fail('1004', { path: platformsPath, message: '榜单配置不符合 schema' }));
    const rankDocs = loadRankDocuments({ listRankFiles: () => listRankFiles(root), readFile: readTextIfExists });
    if (!rankDocs.ok) return c.json(fail('1004', { path: rankDocs.path, message: rankDocs.error }));
    const books = loadBookBindings({ listBookFiles: () => listBookFiles(root), readFile: readTextIfExists });
    const newBinding = bindingOfBook(result.bookFile.book);
    const clear =
      oldBook !== null &&
      oldBook.platformBookId !== '' &&
      (oldBook.platformId !== newBinding.platformId || oldBook.platformBookId !== newBinding.platformBookId)
        ? { bookId: id, oldKeys: [{ platformId: oldBook.platformId, platformBookId: oldBook.platformBookId }] }
        : undefined;
    const plan = bindRankFiles({
      files: rankDocs.files,
      books: [...books.filter((book) => book.id !== id), newBinding],
      boardPlatformById: new Map(platformsParsed.data.boards.map((board) => [board.id, board.platformId])),
      ...(clear === undefined ? {} : { clear }),
    });
    if (!plan.ok) return c.json(fail('1004', { path: plan.path, message: plan.error }));
    try {
      for (const write of plan.writes) writeFileForPut(write.path, write.content);
    } catch {
      return c.json(fail('1006', { message: '写入榜单绑定失败，请重试' }));
    }
    try {
      writeFileForPut(bookPath, `${JSON.stringify(result.bookFile, null, 2)}\n`);
    } catch {
      return c.json(fail('1006', { message: '写入书目失败，请重试' }));
    }
    const mtimeMs = statSync(bookPath).mtimeMs;
    return c.json(
      ok({
        path: bookPath,
        updatedAt: result.updatedAt,
        mtimeMs,
        boundRankRecords: plan.boundCount,
        unboundRankRecords: plan.unboundCount,
      }),
    );
  });

  app.delete('/api/books/:id', (c) => {
    const data = deleteBook({ root, bookId: c.req.param('id') });
    return c.json(ok(data));
  });

  app.get('/api/books/:id/commentary', (c) => {
    const id = c.req.param('id');
    const bookPath = join(root, 'data', 'library', 'books', `${id}.json`);
    if (!existsSync(bookPath)) return c.json(fail('1002', { path: bookPath, message: '书目不存在' }));
    const commentaryPath = commentaryPathFor(root, id);
    if (!existsSync(commentaryPath)) return c.json(ok({ bookId: id, markdown: '' }));
    let markdown: string;
    try {
      markdown = readFileSync(commentaryPath, 'utf8');
    } catch (error) {
      return c.json(fail('1004', { path: commentaryPath, message: `读取评述失败：${(error as Error).message}` }));
    }
    const mtimeMs = statSync(commentaryPath).mtimeMs;
    c.header('X-File-Mtime', String(mtimeMs));
    c.header('ETag', `"${mtimeMs}"`);
    return c.json(ok({ bookId: id, markdown }));
  });

  app.put('/api/books/:id/commentary', async (c) => {
    const id = c.req.param('id');
    const bookPath = join(root, 'data', 'library', 'books', `${id}.json`);
    if (!existsSync(bookPath)) return c.json(fail('1002', { path: bookPath, message: '书目不存在' }));
    const commentaryPath = commentaryPathFor(root, id);
    const expectedAbsent = c.req.header('if-none-match')?.trim() === '*';
    const expected = parseExpectedMtime(c.req.raw);
    if (expected === 'invalid') return c.json(fail('1001', { path: 'expectedMtime', message: 'mtime 必须是数字' }));
    const fileExists = existsSync(commentaryPath);
    const currentMtime = fileExists ? statSync(commentaryPath).mtimeMs : null;
    if (expectedAbsent) {
      if (fileExists) {
        return c.json(fail('1006', { path: commentaryPath, expectedMtime: null, currentMtime }));
      }
    } else if (expected !== null && (currentMtime === null || Math.round(currentMtime) !== Math.round(expected))) {
      return c.json(fail('1006', { path: commentaryPath, expectedMtime: expected, currentMtime }));
    }
    const body = await readJsonBody(c.req.raw);
    if (body === undefined) return c.json(fail('1001', { message: '缺少请求体' }));
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return c.json(fail('1001', { message: '请求体必须是对象' }));
    }
    const markdown = (body as Record<string, unknown>).markdown;
    if (typeof markdown !== 'string') {
      return c.json(fail('1001', { path: 'markdown', message: 'markdown 必须是字符串' }));
    }
    if (markdown.trim() === '') {
      if (fileExists) {
        try {
          unlinkSync(commentaryPath);
        } catch (error) {
          return c.json(fail('1004', { path: commentaryPath, message: `清除评述失败：${(error as Error).message}` }));
        }
      }
      return c.json(ok({ path: commentaryPath, updatedAt: now(), mtimeMs: null }));
    }
    const validation = validateCommentaryMarkdown({ root, markdown });
    if (!validation.ok) return c.json(fail('1004', { path: 'markdown', message: validation.message }));
    try {
      writeFileAtomic(commentaryPath, markdown);
    } catch (error) {
      return c.json(fail('1004', { path: commentaryPath, message: `写入评述失败：${(error as Error).message}` }));
    }
    const mtimeMs = statSync(commentaryPath).mtimeMs;
    return c.json(ok({ path: commentaryPath, updatedAt: now(), mtimeMs }));
  });

  app.post('/api/books/from-rank', async (c) => {
    const body = await readJsonBody(c.req.raw);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return c.json(fail('1001', { message: '请求体必须是对象' }));
    }
    const data = generateBooksFromRank({ root, now, items: (body as Record<string, unknown>).items });
    return c.json(ok(data));
  });

  app.post('/api/books/:id/enrich', async (c) => {
    const data = await runAdminEnrich({
      root,
      now,
      bookId: c.req.param('id'),
      browserPath: deps.browserPath,
      env: deps.env,
      fetchBook: deps.fetchBook,
      fetchOfficial: deps.fetchOfficial,
    });
    return c.json(ok(data));
  });

  app.post('/api/sources/sync', async (c) => {
    const data = await runAdminSourcesSync({
      root,
      now,
      env: deps.env,
      httpGet: deps.httpGet,
    });
    return c.json(ok(data));
  });

  app.get('/api/ranks', (c) => {
    const data = getRanksView({
      root,
      board: c.req.query('board'),
      period: c.req.query('period'),
      q: c.req.query('q'),
      now: now(),
    });
    return c.json(ok(data));
  });

  app.get('/api/ranks/history', (c) => {
    const data = getRankHistoryView({ root, q: c.req.query('q') ?? '', board: c.req.query('board') });
    return c.json(ok(data));
  });

  app.post('/api/ranks/collect', async (c) => {
    const body = await readJsonBody(c.req.raw);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return c.json(fail('1001', { message: '请求体必须是对象' }));
    }
    const record = body as Record<string, unknown>;
    if (typeof record.boardId !== 'string' || record.boardId.trim() === '') {
      return c.json(fail('1001', { path: 'boardId', message: 'boardId 必须是非空字符串' }));
    }
    if (record.period !== undefined && typeof record.period !== 'string') {
      return c.json(fail('1001', { path: 'period', message: 'period 必须是字符串' }));
    }
    if (record.confirmShrink !== undefined && typeof record.confirmShrink !== 'boolean') {
      return c.json(fail('1001', { path: 'confirmShrink', message: 'confirmShrink 必须是布尔值' }));
    }
    if (collectInFlight) {
      return c.json(fail('1006', { boardId: record.boardId, periodKey: record.period ?? null, kind: 'collect-busy' }));
    }
    collectInFlight = true;
    try {
      const data = await collectRankPeriod({
        root,
        now,
        fetchPage: deps.fetchPage,
        sleep: deps.sleep,
        browserPath: deps.browserPath,
        env: deps.env,
        httpGet: deps.httpGet,
        boardId: record.boardId,
        ...(typeof record.period === 'string' ? { period: record.period } : {}),
        confirmShrink: record.confirmShrink === true,
      });
      return c.json(ok(data));
    } finally {
      collectInFlight = false;
    }
  });

  app.put('/api/ranks/manual', async (c) => {
    const body = await readJsonBody(c.req.raw);
    if (body === undefined) return c.json(fail('1001', { message: '缺少请求体' }));
    const data = saveManualRankPeriod({ root, now, body });
    return c.json(ok(data));
  });

  app.get('/api/download-capabilities', (c) => c.json(ok({ searchable: hasSearchableDownloadSource(adapters) })));

  app.post('/api/novels/:id/download/search', async (c) => {
    const id = c.req.param('id');
    const bookPath = join(root, 'data', 'library', 'books', `${id}.json`);
    if (!existsSync(bookPath)) return c.json(fail('1002', { path: bookPath, message: '书目不存在' }));
    const body = await readJsonBody(c.req.raw);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return c.json(fail('1001', { message: '请求体必须是对象' }));
    }
    const record = body as Record<string, unknown>;
    if (typeof record.query !== 'string') {
      return c.json(fail('1001', { path: 'query', message: 'query 必须是非空字符串' }));
    }
    const query = record.query.trim();
    const queryLength = [...query].length;
    if (queryLength < 1 || queryLength > 100) {
      return c.json(fail('1001', { path: 'query', message: 'query 长度必须为 1–100 字' }));
    }
    let currentBook: ReturnType<typeof bookFileSchema.parse>;
    try {
      const parsed = bookFileSchema.safeParse(JSON.parse(readFileSync(bookPath, 'utf8')) as unknown);
      if (!parsed.success) return c.json(fail('1004', { path: bookPath, message: '书目不符合 schema' }));
      currentBook = parsed.data;
    } catch (error) {
      return c.json(fail('1004', { path: bookPath, message: `书目解析失败：${(error as Error).message}` }));
    }
    const searchableAdapters = listSearchableDownloadSources(adapters);
    if (searchableAdapters.length === 0) {
      return c.json(fail('1001', { path: 'query', message: '当前不支持搜索' }));
    }
    const parsedNow = new Date(now()).getTime();
    const nowMs = Number.isFinite(parsedNow) ? parsedNow : 0;
    const ready = searchableAdapters.filter(
      (adapter) =>
        !isAdapterSearchInFlight(downloadSearch, adapter.id) &&
        adapterSearchCooldownSeconds(downloadSearch, adapter.id, adapter.searchCooldownMs, nowMs) <= 0,
    );
    if (ready.length === 0) {
      const waits = searchableAdapters.map((adapter) =>
        Math.max(1, adapterSearchCooldownSeconds(downloadSearch, adapter.id, adapter.searchCooldownMs, nowMs)),
      );
      return c.json(fail('1008', { retryAfterSeconds: Math.max(1, Math.min(...waits)) }));
    }
    const network = makeDownloadNetwork(deps);
    const skipped = searchableAdapters.length - ready.length;
    const settled = await Promise.allSettled(
      ready.map(async (adapter) => {
        beginAdapterSearch(downloadSearch, adapter.id, nowMs);
        try {
          return await adapter.search({ query, network });
        } finally {
          endAdapterSearch(downloadSearch, adapter.id);
        }
      }),
    );
    const successes: Array<{ adapter: (typeof ready)[number]; candidates: DownloadSearchCandidate[] }> = [];
    const failures: Array<{ adapter: (typeof ready)[number]; error: unknown }> = [];
    for (let index = 0; index < ready.length; index += 1) {
      const adapter = ready[index];
      const result = settled[index];
      if (!adapter || !result) continue;
      if (result.status === 'fulfilled') successes.push({ adapter, candidates: result.value });
      else failures.push({ adapter, error: result.reason });
    }
    if (successes.length === 0) {
      const allRateLimited =
        failures.length > 0 &&
        failures.every(({ error }) => error instanceof DownloadAdapterError && error.kind === 'rate-limit');
      if (allRateLimited) {
        const waits = searchableAdapters.map((adapter) => {
          const slotWait = Math.max(1, adapterSearchCooldownSeconds(downloadSearch, adapter.id, adapter.searchCooldownMs, nowMs));
          const failure = failures.find((entry) => entry.adapter.id === adapter.id);
          const errorWait =
            failure?.error instanceof DownloadAdapterError && failure.error.retryAfterSeconds !== null
              ? Math.max(1, failure.error.retryAfterSeconds)
              : 0;
          return Math.max(slotWait, errorWait);
        });
        return c.json(fail('1008', { retryAfterSeconds: Math.max(1, Math.min(...waits)) }));
      }
      const firstFailure = failures[0]?.error;
      const rawMessage = firstFailure instanceof Error ? firstFailure.message : firstFailure === undefined ? '搜索暂不可用' : String(firstFailure);
      return c.json(fail('1007', { reason: sanitizeUserFacingReason(rawMessage, { adapters }) }));
    }
    const authorNames = loadAuthorNames(root);
    const targetAuthors = currentBook.authors
      .map((author) => authorNames.get(author.authorId))
      .filter((name): name is string => typeof name === 'string' && name.trim() !== '');
    const candidates = successes.flatMap(({ adapter, candidates: rawCandidates }) => {
      const seen = new Set<string>();
      const unique: Array<DownloadSearchCandidate & { key: string; sourceLabel: string }> = [];
      for (const candidate of rawCandidates) {
        if (seen.has(candidate.bookId)) continue;
        seen.add(candidate.bookId);
        unique.push({ ...candidate, key: `${adapter.id}:${candidate.bookId}`, sourceLabel: adapter.label });
      }
      return unique;
    });
    const annotated = annotateSearchCandidates({ candidates, targetTitle: currentBook.book.title, targetAuthors });
    const matchRank = (candidate: (typeof annotated)[number]): number => {
      if (candidate.titleMatch && candidate.authorMatch) return 0;
      if (candidate.titleMatch) return 1;
      if (candidate.authorMatch) return 2;
      return 3;
    };
    const sorted = [...annotated].sort((left, right) => matchRank(left) - matchRank(right));
    const cooldownSeconds = Math.min(
      ...searchableAdapters.map((adapter) => adapterSearchCooldownSeconds(downloadSearch, adapter.id, adapter.searchCooldownMs, nowMs)),
    );
    return c.json(
      ok({
        query,
        target: { title: currentBook.book.title, authors: targetAuthors },
        candidates: sorted,
        cooldownSeconds: Number.isFinite(cooldownSeconds) ? Math.max(0, cooldownSeconds) : 0,
        partial: skipped > 0 || failures.length > 0,
      }),
    );
  });

  app.get('/api/novels/:id/acquisition', (c) => {
    const id = c.req.param('id');
    const metaPath = join(root, 'data', 'raw-novel', `${id}.meta.json`);
    if (!existsSync(metaPath)) {
      return c.json(
        fail('1003', {
          hint: '先下载或上传正文并完成切章。',
        }),
      );
    }
    try {
      const meta = parseAcquisitionMeta(readFileSync(metaPath, 'utf8'));
      const sanitized = {
        ...meta,
        reason: sanitizeUserFacingReason(meta.reason, { source: meta.source, sourceUrl: meta.sourceUrl, adapters }),
        attempts: meta.attempts.map((attempt) => ({
          ...attempt,
          reason: sanitizeUserFacingReason(attempt.reason, { source: attempt.source, adapters }),
        })),
      };
      return c.json(ok(sanitized));
    } catch (error) {
      return c.json(fail('1004', { path: metaPath, message: `读取本地状态失败：${(error as Error).message}` }));
    }
  });

  app.get('/api/novels/:id/download/progress', (c) => {
    const state = downloadProgress.get(c.req.param('id')) ?? IDLE_DOWNLOAD_PROGRESS;
    return c.json(ok(state));
  });

  app.post('/api/novels/:id/download', async (c) => {
    const id = c.req.param('id');
    const body = await readJsonBody(c.req.raw);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return c.json(fail('1001', { message: '请求体必须是对象' }));
    }
    const record = body as Record<string, unknown>;
    if (typeof record.url !== 'string' || record.url.trim() === '') {
      return c.json(fail('1001', { path: 'url', message: '缺少书籍页 url' }));
    }
    const resolvedUrl = record.url.trim();
    const adapter = resolveDownloadSourceByUrl(resolvedUrl, adapters);
    if (adapter === null) return c.json(fail('1001', { path: 'url', message: '该链接不受支持' }));
    const files = makeDownloadFiles(root, now);
    const network = makeDownloadNetwork(deps);
    const startedAt = now();
    const reportProgress = (patch: Partial<DownloadProgressState>): void => {
      const previous = downloadProgress.get(id) ?? IDLE_DOWNLOAD_PROGRESS;
      downloadProgress.set(id, {
        ...previous,
        active: true,
        startedAt,
        updatedAt: now(),
        ...patch,
      });
    };
    reportProgress({ phase: 'preparing', message: '正在准备下载…' });
    let outcome: DownloadOutcome;
    try {
      outcome = await runWebDownload({
        bookId: id,
        source: adapter.id,
        sourceUrl: resolvedUrl,
        files,
        network,
        downloadAdapters: adapters,
        onProgress: (event) => reportProgress({ phase: event.phase, message: event.message }),
      });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : String(error);
      reportProgress({
        active: false,
        phase: 'failed',
        message: `下载失败：${sanitizeUserFacingReason(rawMessage, { adapters })}`,
      });
      throw error;
    }
    const previous = downloadProgress.get(id) ?? IDLE_DOWNLOAD_PROGRESS;
    const failureMessage = sanitizeUserFacingReason(outcome.error ?? outcome.meta.reason, {
      source: outcome.meta.source,
      sourceUrl: outcome.meta.sourceUrl,
      adapters,
    });
    downloadProgress.set(id, {
      ...previous,
      active: false,
      phase: outcome.ok ? 'done' : 'failed',
      message: outcome.ok ? '下载并清洗完成' : `下载失败：${failureMessage}`,
      updatedAt: now(),
    });
    if (!outcome.ok) {
      const mapped = failureFromWebOutcome(outcome, adapters);
      return c.json(fail(mapped.code, { ...mapped.data, meta: outcome.meta }));
    }
    return c.json(ok(outcome.meta));
  });

  app.post('/api/novels/:id/raw', async (c) => {
    const id = c.req.param('id');
    const contentType = c.req.header('content-type') ?? '';
    let bytes: Uint8Array;
    let fileName: string | null = null;
    let overwrite = c.req.query('overwrite') === 'true' || c.req.header('x-overwrite') === 'true';
    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData();
      const file = form.get('file');
      if (!isFileLike(file)) return c.json(fail('1001', { path: 'file', message: 'multipart 需要 file 字段' }));
      fileName = basename(file.name);
      overwrite = overwrite || form.get('overwrite') === 'true';
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      bytes = new Uint8Array(await c.req.arrayBuffer());
    }
    if (bytes.length === 0) return c.json(fail('1004', { path: 'file', message: '上传文件为空' }));
    if (bytes.length > DOWNLOAD.maxBytes) return c.json(fail('1004', { path: 'file', message: '上传文件超过 50 MB' }));
    const rawPath = join(root, 'data', 'raw-novel', `${id}.txt`);
    const sourcePath = join(root, 'data', 'raw-novel', `${id}.source`);
    if ((existsSync(rawPath) || existsSync(sourcePath)) && !overwrite) {
      return c.json(fail('1006', { path: rawPath, message: '目标文件已存在，需 overwrite=true 才覆盖' }));
    }
    const files = makeDownloadFiles(root, now);
    const outcome = runManualBytesImport({ bookId: id, fileName, bytes, origin: 'upload', files });
    if (!outcome.ok) {
      const mapped = failureFromManualOutcome(outcome.error ?? outcome.meta.reason);
      return c.json(fail(mapped.code, { ...mapped.data, meta: outcome.meta }));
    }
    const clean = outcome.meta.clean;
    return c.json(
      ok({
        path: outcome.rawPath,
        sourcePath: outcome.sourcePath,
        byteLength: bytes.length,
        encoding: clean?.encoding ?? null,
        detectedBy: clean?.detectedBy ?? null,
        clean: clean
          ? {
              ruleVersion: clean.ruleVersion,
              profileId: clean.profileId,
              counts: clean.counts,
              ruleHits: clean.ruleHits,
            }
          : null,
      }),
    );
  });

  app.get('/api/novels/:id/chapter/:no', (c) => {
    const id = c.req.param('id');
    const noRaw = c.req.param('no');
    if (!/^\d+$/u.test(noRaw)) return c.json(fail('1001', { path: 'no', message: '章号必须是 1–30 的整数' }));
    const chapterNo = Number(noRaw);
    if (!Number.isInteger(chapterNo) || chapterNo < 1 || chapterNo > 30) {
      return c.json(fail('1001', { path: 'no', message: '章号必须是 1–30 的整数' }));
    }
    const chapterPath = join(root, 'data', 'preprocess-novel', id, `${String(chapterNo).padStart(2, '0')}.txt`);
    if (!existsSync(chapterPath)) {
      return c.json(fail('1003', { hint: `先上传原文并完成切章（缺少 ${chapterPath}）` }));
    }
    const text = readFileSync(chapterPath, 'utf8');
    return new Response(text, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Chapter-Sha256': sha256Text(text),
      },
    });
  });

  app.get('/api/novels/:id/split/report', (c) => {
    const id = c.req.param('id');
    const result = readSplitReportFile(root, id);
    if (!result.ok) {
      return c.json(fail(result.code, { issues: result.issues, ...(result.hint ? { hint: result.hint } : {}) }));
    }
    return c.json(ok(result.data));
  });

  app.post('/api/novels/:id/split', async (c) => {
    const id = c.req.param('id');
    const body = await readJsonBody(c.req.raw);
    const result = runSplitService({ root, bookId: id, body, now });
    if (!result.ok) {
      return c.json(fail(result.code, { issues: result.issues ?? [], ...(result.hint ? { hint: result.hint } : {}) }));
    }
    return c.json(ok(result.data));
  });

  app.put('/api/novels/:id/split/exclusions', async (c) => {
    const id = c.req.param('id');
    const body = await readJsonBody(c.req.raw);
    if (body === undefined) return c.json(fail('1001', { message: '缺少请求体' }));
    const result = saveSplitExclusions({ root, bookId: id, body });
    if (!result.ok) return c.json(fail(result.code, { issues: result.issues }));
    return c.json(ok(result.data));
  });

  app.get('/api/novels/:id/annotation-drafts', (c) => {
    const id = c.req.param('id');
    const detail = c.req.query('detail') === 'true';
    const draftsDir = join(root, '.data', 'annotation-drafts');
    if (!existsSync(draftsDir)) return c.json(ok([]));
    const summaries = [];
    for (const name of readdirSync(draftsDir).filter((entry) => entry.endsWith('.json')).sort()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(join(draftsDir, name), 'utf8')) as unknown;
      } catch {
        continue;
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue;
      const record = parsed as Record<string, unknown>;
      if (record.bookId !== id) continue;
      summaries.push({
        draftId: typeof record.draftId === 'string' ? record.draftId : basename(name, '.json'),
        fileName: name,
        createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
        producer: typeof record.producer === 'string' ? record.producer : '',
        status: typeof record.status === 'string' ? record.status : 'pending',
        itemCount: Array.isArray(record.observations) ? record.observations.length : 0,
        warnings: Array.isArray(record.warnings) ? record.warnings : [],
        ...(detail ? { observations: Array.isArray(record.observations) ? record.observations : [] } : {}),
      });
    }
    return c.json(ok(summaries));
  });

  app.post('/api/novels/:id/annotation-drafts', async (c) => {
    const id = c.req.param('id');
    const contentType = c.req.header('content-type') ?? '';
    let raw: unknown;
    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData();
      const file = form.get('file');
      const text = isFileLike(file) ? await file.arrayBuffer().then((buffer) => new TextDecoder().decode(buffer)) : form.get('json');
      if (typeof text !== 'string') return c.json(fail('1001', { path: 'file', message: 'multipart 需要 JSON 文件' }));
      try {
        raw = JSON.parse(text) as unknown;
      } catch (error) {
        return c.json(fail('1001', { message: `草稿 JSON 解析失败：${(error as Error).message}` }));
      }
    } else {
      raw = await readJsonBody(c.req.raw);
      if (raw === undefined) return c.json(fail('1001', { message: '缺少请求体' }));
    }
    const result = runImport({ root, bookId: id, raw, now: now() });
    if (!result.ok) {
      const failure = importFailurePayload(result, { root, bookId: id });
      return c.json(fail(failure.code, failure.data, failure.msg));
    }
    return c.json(
      ok({
        draftId: result.draft.draftId,
        status: 'pending',
        itemCount: result.draft.observations.length,
        warnings: result.draft.warnings,
      }),
    );
  });

  app.get('/api/novels/:id/ai-review', (c) => {
    const id = c.req.param('id');
    if (!BOOK_ID_RE.test(id)) return c.json(fail('1001', { path: 'id', message: 'bookId 非法' }));
    return c.json(ok(readAiReviewSummary(root, id)));
  });

  app.post('/api/novels/:id/ai-review/import', (c) => {
    const id = c.req.param('id');
    if (!BOOK_ID_RE.test(id)) return c.json(fail('1001', { path: 'id', message: 'bookId 非法' }));
    const draftPath = join(root, '.data', 'ai-review', id, 'draft.json');
    if (!existsSync(draftPath)) {
      const message = '未找到可导入的草稿或书目';
      return c.json(fail('1002', { message }, message));
    }
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(draftPath, 'utf8')) as unknown;
    } catch {
      const message = 'AI 评审草稿未通过检查';
      return c.json(
        fail('1004', { message, issues: [{ path: 'draft', message: 'AI 评审草稿无法读取，请重新生成后再导入。' }] }, message),
      );
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      const message = 'AI 评审草稿未通过检查';
      return c.json(
        fail('1004', { message, issues: [{ path: 'draft', message: 'AI 评审草稿内容无法识别，请重新生成后再导入。' }] }, message),
      );
    }
    const result = runImport({ root, bookId: id, raw, now: now() });
    if (!result.ok) {
      const failure = importFailurePayload(result, { root, bookId: id });
      return c.json(fail(failure.code, failure.data, failure.msg));
    }
    return c.json(
      ok({
        draftId: result.draft.draftId,
        status: 'pending',
        itemCount: result.draft.observations.length,
        warnings: result.draft.warnings,
      }),
    );
  });

  app.get('/api/check', (c) => {
    const mode = c.req.query('mode') === 'ci' ? 'ci' : 'strict';
    const data = buildCheckData({ root, mode });
    return c.json(ok(data));
  });

  return app;
};
