import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type DaoSearchText = { en?: string | null; zh?: string | null };

export type DaoSearchMetricRaw = {
  key: string;
  label?: string;
  zh?: string | null;
  value?: number | null;
  period?: string | null;
};

export type DaoSearchOtherName =
  | string
  | {
      name?: string | null;
      name_translated?: string | null;
      kind?: string | null;
      last_seen_at?: string | null;
    };

export type DaoSearchFacetRaw = {
  key: string;
  value?: string | null;
  value_label?: string | null;
};

export type DaoSearchReleasedRaw = {
  date?: string | null;
  precision?: string | null;
  estimated?: boolean | null;
};

export type DaoSearchBookData = {
  source: string;
  source_book_id: string;
  url: string;
  source_url?: string | null;
  title?: DaoSearchText | null;
  author?: DaoSearchText | null;
  synopsis_zh?: string | null;
  genre?: DaoSearchText | null;
  subgenre?: DaoSearchText | null;
  tags?: DaoSearchText[] | null;
  facets?: DaoSearchFacetRaw[] | null;
  status?: string | null;
  word_count?: number | null;
  chapter_count?: number | null;
  latest_chapter?: string | null;
  updated_at?: string | null;
  refreshed_at: string;
  released?: DaoSearchReleasedRaw | null;
  metrics?: DaoSearchMetricRaw[] | null;
  other_names?: DaoSearchOtherName[] | null;
};

export type DaoSearchSourceMetric = {
  key: string;
  label?: string;
  zh?: string | null;
  period?: string | null;
  on_book?: boolean;
};

export type DaoSearchSourceData = {
  source: string;
  label?: string;
  name_zh?: string | null;
  metrics?: DaoSearchSourceMetric[] | null;
};

export type DaoSearchPageInfo = {
  number?: number;
  size?: number;
  count?: number;
  total?: number;
  total_capped?: boolean;
  last?: number;
  next_url?: string | null;
};

export type DaoSearchRankingEntry = {
  position?: unknown;
  previous_position?: unknown;
  movement?: unknown;
  change?: unknown;
  book?: {
    source?: unknown;
    source_book_id?: unknown;
    url?: unknown;
    title?: DaoSearchText | null;
    author?: DaoSearchText | null;
    genre?: DaoSearchText | null;
    status?: unknown;
    word_count?: unknown;
    metrics?: DaoSearchMetricRaw[] | null;
    updated_at?: unknown;
  } | null;
};

export type DaoSearchRankingsData = {
  source?: unknown;
  board?: unknown;
  label?: unknown;
  zh?: unknown;
  channel?: unknown;
  ranked_by?: unknown;
  refreshed_at?: unknown;
  url?: unknown;
  entries?: unknown;
};

export type DaoSearchConfig = {
  baseUrl: string;
  apiKey: string;
  userAgent: string;
};

export type HttpResponse = {
  status: number;
  headers: { get: (name: string) => string | null };
  text: () => Promise<string>;
};

export type HttpGet = (url: string, headers: Record<string, string>) => Promise<HttpResponse>;

export const nodeHttpGet: HttpGet = async (url, headers) => {
  const response = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(20_000) });
  return {
    status: response.status,
    headers: response.headers,
    text: () => response.text(),
  };
};

export class DaoSearchError extends Error {
  status: number;
  retryAfterSeconds: number | null;

  constructor(message: string, status: number, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = 'DaoSearchError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export const parseDotEnv = (content: string): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const index = withoutExport.indexOf('=');
    if (index <= 0) continue;
    const key = withoutExport.slice(0, index).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = withoutExport.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
};

export const loadDotEnv = (cwd: string = process.cwd()): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const name of ['.env', '.env.local']) {
    try {
      Object.assign(result, parseDotEnv(readFileSync(join(cwd, name), 'utf8')));
    } catch {
      continue;
    }
  }
  return result;
};

export const resolveDaoSearchConfig = (
  input: { env?: NodeJS.ProcessEnv; fileEnv?: Record<string, string> } = {},
): DaoSearchConfig => {
  const merged: Record<string, string | undefined> = { ...(input.fileEnv ?? {}), ...(input.env ?? process.env) };
  const apiKey = (merged.DAO_SEARCH_API_KEY ?? '').trim();
  if (apiKey === '') throw new Error('缺少 DAO_SEARCH_API_KEY（请放在 .env.local 或环境变量中）');
  const baseUrl = (merged.DAO_SEARCH_BASE_URL || 'https://daosearch.io/api/v1').replace(/\/+$/u, '');
  const userAgent = (merged.DAO_SEARCH_USER_AGENT || 'webnovel-opening-research/0.1').trim();
  if (userAgent === '') throw new Error('DAO_SEARCH_USER_AGENT 不能为空');
  return { baseUrl, apiKey, userAgent };
};

export type JsonResponse<T> = {
  status: number;
  etag: string | null;
  data: T;
};

export type JsonMaybeResponse<T> = {
  status: number;
  etag: string | null;
  data: T | null;
  page?: DaoSearchPageInfo | null;
};

export type DaoSearchRankingResponse = {
  status: number;
  etag: string | null;
  data: DaoSearchRankingsData | null;
  page: DaoSearchPageInfo | null;
};

export type DaoSearchRankingPageOptions = {
  board: string;
  channel?: string;
  page?: number;
  nextUrl?: string;
  ifNoneMatch?: string;
};

export type DaoSearchClient = {
  getSources: (options?: { ifNoneMatch?: string }) => Promise<JsonMaybeResponse<DaoSearchSourceData[]>>;
  getBook: (source: string, id: string) => Promise<JsonResponse<DaoSearchBookData>>;
  getBooksBatch: (ids: Array<{ source: string; id: string }>) => Promise<Map<string, DaoSearchBookData>>;
  getRankingPage: (source: string, options: DaoSearchRankingPageOptions) => Promise<DaoSearchRankingResponse>;
};

const parseRetryAfter = (value: string | null): number | null => {
  if (!value) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
};

const request = async <T>(
  config: DaoSearchConfig,
  path: string,
  httpGet: HttpGet,
  ifNoneMatch?: string,
): Promise<JsonMaybeResponse<T>> => {
  const url = `${config.baseUrl}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.apiKey}`,
    'User-Agent': config.userAgent,
    Accept: 'application/json',
  };
  if (ifNoneMatch) headers['If-None-Match'] = ifNoneMatch;

  let response: HttpResponse;
  try {
    response = await httpGet(url, headers);
  } catch (error) {
    throw new DaoSearchError(`DaoSearch 网络请求失败：${(error as Error).message}`, 0);
  }

  if (response.status === 304) {
    return { status: 304, etag: response.headers.get('etag') ?? ifNoneMatch ?? null, data: null, page: null };
  }
  if (response.status < 200 || response.status >= 300) {
    const body = (await response.text()).trim().slice(0, 300);
    const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
    throw new DaoSearchError(`DaoSearch HTTP ${response.status}：${body}`, response.status, retryAfter);
  }
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new DaoSearchError(`DaoSearch 返回非 JSON：${(error as Error).message}`, response.status);
  }
  if (typeof parsed !== 'object' || parsed === null || !('data' in parsed)) {
    throw new DaoSearchError('DaoSearch 响应缺少 data 字段', response.status);
  }
  const rawPage = (parsed as { page?: unknown }).page;
  const page = typeof rawPage === 'object' && rawPage !== null ? (rawPage as DaoSearchPageInfo) : null;
  return {
    status: response.status,
    etag: response.headers.get('etag'),
    data: (parsed as { data: T }).data,
    page,
  };
};

const sameOriginRankingPath = (config: DaoSearchConfig, target: string): string => {
  const base = new URL(config.baseUrl.endsWith('/') ? config.baseUrl : `${config.baseUrl}/`);
  let resolved: URL;
  try {
    resolved = new URL(target, base);
  } catch {
    throw new DaoSearchError('DaoSearch 榜单翻页地址不合法', 0);
  }
  if (resolved.origin !== base.origin) {
    throw new DaoSearchError('DaoSearch 榜单翻页地址跨源，已拒绝', 0);
  }
  const basePath = base.pathname.replace(/\/+$/u, '');
  if (resolved.pathname !== basePath && !resolved.pathname.startsWith(`${basePath}/`)) {
    throw new DaoSearchError('DaoSearch 榜单翻页地址越界，已拒绝', 0);
  }
  const relative = resolved.pathname.slice(basePath.length) || '/';
  return `${relative}${resolved.search}`;
};

const rankingPath = (config: DaoSearchConfig, source: string, options: DaoSearchRankingPageOptions): string => {
  if (options.nextUrl !== undefined) return sameOriginRankingPath(config, options.nextUrl);
  const params = new URLSearchParams();
  if (options.channel !== undefined) params.set('channel', options.channel);
  if (options.page !== undefined && options.page > 1) params.set('page', String(options.page));
  const query = params.toString();
  return `/${encodeURIComponent(source)}/rankings/${encodeURIComponent(options.board)}${query === '' ? '' : `?${query}`}`;
};

export const createDaoSearchClient = (
  config: DaoSearchConfig,
  deps: { httpGet?: HttpGet } = {},
): DaoSearchClient => {
  const httpGet = deps.httpGet ?? nodeHttpGet;
  return {
    getSources: async (options = {}) => {
      const result = await request<DaoSearchSourceData[]>(config, '/sources', httpGet, options.ifNoneMatch);
      if (result.data !== null && !Array.isArray(result.data)) {
        throw new DaoSearchError('DaoSearch /sources 的 data 不是数组', result.status);
      }
      return result;
    },
    getBook: async (source, id) => {
      const result = await request<DaoSearchBookData>(
        config,
        `/books/${encodeURIComponent(source)}/${encodeURIComponent(id)}`,
        httpGet,
      );
      const book = result.data;
      if (book === null || typeof book !== 'object' || typeof book.source !== 'string' || typeof book.source_book_id !== 'string') {
        throw new DaoSearchError('DaoSearch 单书响应缺少 source/source_book_id', result.status);
      }
      return { status: result.status, etag: result.etag, data: book };
    },
    getRankingPage: async (source, options) => {
      const path = rankingPath(config, source, options);
      const result = await request<DaoSearchRankingsData>(config, path, httpGet, options.ifNoneMatch);
      if (result.data !== null && (typeof result.data !== 'object' || result.data === null || Array.isArray(result.data))) {
        throw new DaoSearchError('DaoSearch 榜单响应 data 不是对象', result.status);
      }
      return {
        status: result.status,
        etag: result.etag,
        data: result.data,
        page: result.page ?? null,
      };
    },
    getBooksBatch: async (ids) => {
      const query = ids.map(({ source, id }) => `${encodeURIComponent(source)}:${encodeURIComponent(id)}`).join(',');
      const result = await request<unknown>(
        config,
        `/books?ids=${query}`,
        httpGet,
      );
      if (!Array.isArray(result.data)) throw new DaoSearchError('DaoSearch 批量响应 data 不是数组', result.status);
      const books = new Map<string, DaoSearchBookData>();
      for (const entry of result.data) {
        if (typeof entry !== 'object' || entry === null) continue;
        const record = entry as { id?: string; status?: string; book?: DaoSearchBookData };
        if (record.status !== 'found' || !record.book) continue;
        const book = record.book;
        if (typeof book.source === 'string' && typeof book.source_book_id === 'string') {
          books.set(`${book.source}:${book.source_book_id}`, book);
        }
        if (typeof record.id === 'string') books.set(record.id, book);
      }
      return books;
    },
  };
};

export type BookStatus = 'serializing' | 'completed' | 'unknown';
export type MetricPeriod = 'month' | 'week' | 'current' | 'all_time' | 'point_in_time';

export const mapDaoSearchStatus = (status: string | null | undefined): BookStatus | null => {
  if (status === null || status === undefined || status === '') return null;
  if (status === 'ongoing') return 'serializing';
  if (status === 'completed') return 'completed';
  return 'unknown';
};

export const mapDaoSearchPeriod = (period: string | null | undefined): MetricPeriod => {
  if (period === null || period === undefined || period === '') return 'point_in_time';
  if (period === 'month' || period === 'week' || period === 'current' || period === 'all_time') return period;
  throw new Error(`未知 DaoSearch period：${period}`);
};

export const textZh = (value: DaoSearchText | null | undefined): string | null => {
  if (!value) return null;
  const zh = typeof value.zh === 'string' ? value.zh.trim() : '';
  return zh === '' ? null : zh;
};
