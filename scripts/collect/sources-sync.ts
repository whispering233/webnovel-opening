import { join } from 'node:path';
import { platformsFileSchema, type Platform } from '../../packages/schema/src/index.ts';
import { COLLECT } from './config.ts';
import {
  createDaoSearchClient,
  type DaoSearchConfig,
  type DaoSearchSourceData,
  type HttpGet,
} from './daosearch.ts';

type PlatformsFile = ReturnType<typeof platformsFileSchema.parse>;

export type SourcesCache = {
  fetchedAt: string;
  etag: string | null;
  sources: DaoSearchSourceData[];
};

export type SourcesSyncDeps = {
  libraryRoot: string;
  cachePath: string;
  config: DaoSearchConfig;
  readFile: (path: string) => string | null;
  writeFile: (path: string, content: string) => void;
  httpGet?: HttpGet;
  now: () => string;
  log: (message: string) => void;
};

export type SourcesSyncResult = {
  platformCount: number;
  written: boolean;
  fromCache: boolean;
};

const defaultChargeModel = (platformId: string): Platform['chargeModel'] => {
  if (platformId === 'qidian') return 'paid';
  if (platformId === 'fanqie') return 'free';
  return 'unknown';
};

const metricKeysOf = (source: DaoSearchSourceData): string[] => {
  const keys = new Set<string>();
  for (const metric of source.metrics ?? []) {
    if (typeof metric.key === 'string' && metric.key.trim() !== '') keys.add(metric.key.trim());
  }
  return [...keys];
};

export const parseSourcesCache = (raw: string | null): SourcesCache | null => {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Record<string, unknown>;
    if (typeof record.fetchedAt !== 'string' || !Array.isArray(record.sources)) return null;
    if (record.etag !== null && typeof record.etag !== 'string') return null;
    return { fetchedAt: record.fetchedAt, etag: record.etag, sources: record.sources as DaoSearchSourceData[] };
  } catch {
    return null;
  }
};

export const mergePlatformsFromSources = (input: {
  existing: PlatformsFile;
  sources: DaoSearchSourceData[];
  syncedAt: string;
}): PlatformsFile => {
  const sourceById = new Map<string, DaoSearchSourceData>();
  for (const source of input.sources) {
    if (typeof source.source !== 'string' || source.source.trim() === '') {
      throw new Error('DaoSearch /sources 条目缺少 source');
    }
    sourceById.set(source.source, source);
  }

  const nextPlatforms: Platform[] = input.existing.platforms.map((platform) => {
    const source = sourceById.get(platform.id);
    if (!source) return platform;
    const name = (source.name_zh ?? source.label ?? platform.name).trim();
    return {
      ...platform,
      name: name === '' ? platform.name : name,
      metricKeys: metricKeysOf(source),
      syncedAt: input.syncedAt,
    };
  });

  const existingIds = new Set(input.existing.platforms.map((platform) => platform.id));
  for (const source of input.sources) {
    if (existingIds.has(source.source)) continue;
    const name = (source.name_zh ?? source.label ?? source.source).trim();
    nextPlatforms.push({
      id: source.source,
      name: name === '' ? source.source : name,
      chargeModel: defaultChargeModel(source.source),
      metricKeys: metricKeysOf(source),
      syncedAt: input.syncedAt,
      notes: null,
    });
  }

  return platformsFileSchema.parse({ ...input.existing, platforms: nextPlatforms });
};

const cacheFresh = (cache: SourcesCache, nowIso: string): boolean => {
  const now = Date.parse(nowIso);
  const fetched = Date.parse(cache.fetchedAt);
  if (!Number.isFinite(now) || !Number.isFinite(fetched)) return false;
  return now - fetched < COLLECT.sourcesCacheTtlHours * 60 * 60 * 1000;
};

export const runSourcesSync = async (deps: SourcesSyncDeps): Promise<SourcesSyncResult> => {
  const platformsPath = join(deps.libraryRoot, 'platforms.json');
  const rawPlatforms = deps.readFile(platformsPath);
  if (rawPlatforms === null) throw new Error(`缺少 ${platformsPath}`);
  const existing = platformsFileSchema.parse(JSON.parse(rawPlatforms) as unknown);

  const now = deps.now();
  const cache = parseSourcesCache(deps.readFile(deps.cachePath));
  let sources: DaoSearchSourceData[];
  let fetchedAt: string;
  let fromCache = false;

  if (cache && cacheFresh(cache, now)) {
    sources = cache.sources;
    fetchedAt = cache.fetchedAt;
    fromCache = true;
    deps.log(`使用本地 /sources 缓存（${cache.fetchedAt}，TTL ${COLLECT.sourcesCacheTtlHours}h）`);
  } else {
    const client = createDaoSearchClient(deps.config, deps.httpGet ? { httpGet: deps.httpGet } : {});
    const response = await client.getSources(cache?.etag ? { ifNoneMatch: cache.etag } : {});
    let etag: string | null;
    if (response.status === 304 && cache) {
      sources = cache.sources;
      fetchedAt = now;
      etag = response.etag ?? cache.etag;
      deps.log('DaoSearch /sources 返回 304，沿用缓存内容');
    } else if (response.data !== null) {
      sources = response.data;
      fetchedAt = now;
      etag = response.etag;
      deps.log(`DaoSearch /sources：${sources.length} 个平台`);
    } else {
      throw new Error('DaoSearch /sources 没有返回数据');
    }
    const nextCache: SourcesCache = { fetchedAt, etag, sources };
    deps.writeFile(deps.cachePath, `${JSON.stringify(nextCache, null, 2)}\n`);
  }
  const merged = mergePlatformsFromSources({ existing, sources, syncedAt: fetchedAt });
  const serialized = `${JSON.stringify(merged, null, 2)}\n`;
  const written = JSON.stringify(merged) !== JSON.stringify(existing) && serialized !== rawPlatforms;
  if (written) {
    deps.writeFile(platformsPath, serialized);
    deps.log(`已更新 ${platformsPath}（${merged.platforms.length} 个平台）`);
  } else {
    deps.log('platforms.json 无变化');
  }
  return { platformCount: merged.platforms.length, written, fromCache };
};
