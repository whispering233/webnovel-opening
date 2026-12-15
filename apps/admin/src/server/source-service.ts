import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { platformsFileSchema } from '@webnovel/schema';
import { runEnrich, type EnrichOutcome } from '../../../../scripts/collect/book-enrich.ts';
import { fetchDomWithRetry, resolveBrowser } from '../../../../scripts/collect/browser.ts';
import {
  createDaoSearchClient,
  DaoSearchError,
  loadDotEnv,
  resolveDaoSearchConfig,
  type DaoSearchBookData,
  type HttpGet,
} from '../../../../scripts/collect/daosearch.ts';
import { officialBookUrl } from '../../../../scripts/collect/official-page.ts';
import { runSourcesSync, type SourcesSyncDeps } from '../../../../scripts/collect/sources-sync.ts';
import { ApiError } from './api-error.ts';
import { readTextIfExists, writeFileAtomic } from './io.ts';

export type SourceAdminOverrides = {
  env?: Record<string, string | undefined>;
  httpGet?: HttpGet;
  fetchBook?: (source: string, id: string) => Promise<DaoSearchBookData>;
  fetchOfficial?: (platformId: string, platformBookId: string) => Promise<string | null>;
};

export type SourcesSyncResponse = {
  platformCount: number;
  written: boolean;
  fromCache: boolean;
  platforms: Array<{ id: string; name: string; syncedAt: string | null }>;
};

const mapExternalError = (error: unknown): ApiError => {
  if (error instanceof DaoSearchError) {
    if (error.status === 429) {
      const data: Record<string, unknown> = { reason: error.message };
      if (error.retryAfterSeconds !== null) data.retryAfterSeconds = error.retryAfterSeconds;
      return new ApiError('1008', '额度或速率受限', data);
    }
    return new ApiError('1007', '外部数据源不可用', { reason: error.message });
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/429|too many|rate limit|限流|速率|额度|quota/i.test(message)) {
    return new ApiError('1008', '额度或速率受限', { retryAfterSeconds: 60, reason: message });
  }
  if (/不符合 schema|解析失败/.test(message)) {
    return new ApiError('1004', '校验失败', { reason: message });
  }
  return new ApiError('1007', '外部数据源不可用', { reason: message });
};

const readPlatformStatuses = (root: string): Array<{ id: string; name: string; syncedAt: string | null }> => {
  const path = join(root, 'data', 'library', 'platforms.json');
  if (!existsSync(path)) throw new ApiError('1002', '榜单配置不存在', { path });
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (error) {
    throw new ApiError('1004', 'platforms.json 解析失败', { path, message: (error as Error).message });
  }
  const parsed = platformsFileSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError('1004', 'platforms.json 不符合 schema', { path });
  return parsed.data.platforms.map((platform) => ({ id: platform.id, name: platform.name, syncedAt: platform.syncedAt }));
};

export const runAdminSourcesSync = async (input: {
  root: string;
  now: () => string;
  env?: Record<string, string | undefined>;
  httpGet?: HttpGet;
}): Promise<SourcesSyncResponse> => {
  let config: ReturnType<typeof resolveDaoSearchConfig>;
  try {
    config = resolveDaoSearchConfig({ fileEnv: loadDotEnv(input.root), env: (input.env ?? process.env) as NodeJS.ProcessEnv });
  } catch (error) {
    throw new ApiError('1007', '外部数据源不可用', { reason: error instanceof Error ? error.message : String(error) });
  }
  const deps: SourcesSyncDeps = {
    libraryRoot: join(input.root, 'data', 'library'),
    cachePath: join(input.root, '.data', 'daosearch', 'sources.json'),
    config,
    readFile: readTextIfExists,
    writeFile: writeFileAtomic,
    ...(input.httpGet === undefined ? {} : { httpGet: input.httpGet }),
    now: input.now,
    log: () => {},
  };
  let result: Awaited<ReturnType<typeof runSourcesSync>>;
  try {
    result = await runSourcesSync(deps);
  } catch (error) {
    throw mapExternalError(error);
  }
  return {
    platformCount: result.platformCount,
    written: result.written,
    fromCache: result.fromCache,
    platforms: readPlatformStatuses(input.root),
  };
};

const makeOfficialFetcher = (browserPath?: string | null): ((platformId: string, platformBookId: string) => Promise<string | null>) => {
  let resolved: string;
  try {
    resolved = browserPath ?? resolveBrowser();
  } catch {
    return async () => null;
  }
  return async (platformId, platformBookId) => {
    const url = officialBookUrl(platformId, platformBookId);
    if (url === null) return null;
    try {
      return await fetchDomWithRetry(url, { browserPath: resolved });
    } catch {
      return null;
    }
  };
};

export const runAdminEnrich = async (input: {
  root: string;
  now: () => string;
  bookId: string;
  browserPath?: string | null;
  env?: Record<string, string | undefined>;
  fetchBook?: (source: string, id: string) => Promise<DaoSearchBookData>;
  fetchOfficial?: (platformId: string, platformBookId: string) => Promise<string | null>;
}): Promise<EnrichOutcome> => {
  if (!/^[a-z0-9-]{1,40}$/u.test(input.bookId)) throw new ApiError('1001', '书目 id 不合法', { path: 'id' });
  const bookPath = join(input.root, 'data', 'library', 'books', `${input.bookId}.json`);
  if (!existsSync(bookPath)) throw new ApiError('1002', '书目不存在', { path: bookPath });

  let config: ReturnType<typeof resolveDaoSearchConfig>;
  try {
    config = resolveDaoSearchConfig({ fileEnv: loadDotEnv(input.root), env: (input.env ?? process.env) as NodeJS.ProcessEnv });
  } catch (error) {
    throw new ApiError('1007', '外部数据源不可用', { reason: error instanceof Error ? error.message : String(error) });
  }
  const client = input.fetchBook === undefined ? createDaoSearchClient(config) : null;
  const fetchBook = input.fetchBook ?? ((source: string, id: string) => client!.getBook(source, id).then((response) => response.data));
  const fetchOfficial = input.fetchOfficial ?? makeOfficialFetcher(input.browserPath);

  try {
    return await runEnrich({
      libraryRoot: join(input.root, 'data', 'library'),
      slug: input.bookId,
      readFile: readTextIfExists,
      writeFile: writeFileAtomic,
      fetchBook,
      fetchOfficial,
      today: () => input.now().slice(0, 10),
      log: () => {},
    });
  } catch (error) {
    if (error instanceof DaoSearchError) throw mapExternalError(error);
    const message = error instanceof Error ? error.message : String(error);
    if (/不符合 schema|解析失败/.test(message)) throw new ApiError('1004', '校验失败', { reason: message });
    if (/书目文件不存在/.test(message)) throw new ApiError('1002', '书目不存在', { path: bookPath });
    throw mapExternalError(error);
  }
};
