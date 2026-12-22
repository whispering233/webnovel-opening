import type { BookFile, RankRecord, SplitPolicy } from '@webnovel/schema';

export type SampleStatus = 'qualified' | 'unqualified' | 'missing';

export type SampleStage = 'qualified' | 'pending_split' | 'split_failed' | 'failed' | 'missing' | 'invalid';

export type BookSummary = {
  id: string;
  title: string;
  platformId: string;
  platformCategory: string[];
  status: string;
  importanceTier: string;
  includedReason: string[];
  observationCount: number;
  evidenceCount: number;
  assessedDimensionCount: number;
  updatedAt: string;
  sourceUrl: string | null;
  sampleStatus: SampleStatus;
  sampleReason: string;
  sampleStage: SampleStage;
};

export type Attempt = {
  at: string;
  action: string;
  source: string;
  outcome: string;
  status: string;
  reason: string;
};

export type RawCleanReport = {
  ruleVersion: string;
  profileId: string;
  encoding: string;
  detectedBy: string;
  counts: { droppedLines: number; inlineRemovedChars: number; headingNormalized: number };
  ruleHits: Array<{ id: string; hits: number }>;
};

export type DownloadProgress = {
  active: boolean;
  phase: 'idle' | 'preparing' | 'book-page' | 'downloading' | 'cleaning' | 'writing' | 'done' | 'failed';
  message: string;
  startedAt: string | null;
  updatedAt: string | null;
};

export type AcquisitionMeta = {
  bookId: string;
  source: string;
  sourceUrl: string | null;
  fetchedAt: string;
  sourceFileName: string | null;
  sourceSha256: string | null;
  rawFileName: string | null;
  rawSha256: string | null;
  clean: RawCleanReport | null;
  status: 'qualified' | 'unqualified';
  reason: string;
  attempts: Attempt[];
};

export type DownloadSearchCandidate = {
  key: string;
  sourceLabel: string;
  bookId: string;
  bookUrl: string;
  title: string;
  author: string;
  category: string;
  latestChapter: string;
  updatedAt: string;
  titleMatch: boolean;
  authorMatch: boolean;
};

export type DownloadSearchResult = {
  query: string;
  target: { title: string; authors: string[] };
  candidates: DownloadSearchCandidate[];
  cooldownSeconds: number;
  partial: boolean;
};

export type SplitCandidate = {
  lineNo: number;
  raw: string;
  normalized: string;
  confidence: number;
  reasonCode: string;
  accepted: boolean;
};

export type SplitJudgment = {
  id: string;
  label: string;
  status: string;
  value: string;
  threshold: string;
};

export type SplitReportData = {
  candidates: SplitCandidate[];
  metrics: {
    ruleVersion?: string;
    counts?: Record<string, number>;
    chars?: Record<string, number>;
    chapterStats?: Record<string, unknown>;
    sample?: Record<string, unknown>;
    sampleQualified?: boolean;
    judgments?: SplitJudgment[];
    policy?: SplitPolicy;
    warnings?: string[];
  };
  failures: string[];
  ruleVersion: string;
  sampleQualified: boolean;
  policy?: SplitPolicy;
  warnings?: string[];
  meta?: AcquisitionMeta | null;
};

export type DraftEvidenceItem = {
  quoteText: string;
  locatorChapter: number;
  locatorCharStart: number;
  locatorCharEnd: number;
  chapterSha256: string;
  sourceRef: string;
  quoteKind: string;
  notes: string | null;
};

export type DraftObservationItem = {
  dimensionId: string;
  state: 'assessed' | 'absent' | 'na';
  value: string | number | boolean | null;
  fromChapter: number | null;
  fromChar: number | null;
  fromCumulativeChar: number | null;
  toChapter: number | null;
  toChar: number | null;
  toCumulativeChar: number | null;
  note: string | null;
  confidence: 'high' | 'medium' | 'low';
  annotatedAt: string;
  evidences: DraftEvidenceItem[];
};

export type DraftSummary = {
  draftId: string;
  fileName: string;
  createdAt: string;
  producer: string;
  status: string;
  itemCount: number;
  warnings: string[];
  observations?: DraftObservationItem[];
};

export type DraftImportResult = {
  draftId: string;
  status: string;
  itemCount: number;
  warnings: string[];
};

export type AiReviewSummary = {
  available: boolean;
  unreadable: boolean;
  createdAt: string | null;
  itemCount: number;
  dimensionCount: number;
  hasReport: boolean;
};

export type CheckItem = { severity: string; path: string; message: string };
export type CheckSection = { ok: boolean; items: CheckItem[] };
export type CheckData = {
  schema: CheckSection;
  references: CheckSection;
  quotes: CheckSection;
  fingerprints: CheckSection;
  coordinates: CheckSection;
  sampleStatus: CheckSection;
  corpus: CheckSection;
};

export type RankRecordView = RankRecord & { snapshotDate: string | null };

export type RankBoard = {
  id: string;
  platformId: string;
  name: string;
  periodType: string;
  notes: string | null;
  collectible: boolean;
};

export type PlatformStatus = {
  id: string;
  name: string;
  syncedAt: string | null;
};

export type RankSnapshotBook = {
  id: string;
  title: string;
  sourceUrl: string | null;
};

export type RanksData = {
  boards: RankBoard[];
  platforms: PlatformStatus[];
  boardId: string;
  periodKey: string | null;
  snapshotDate: string | null;
  periods: string[];
  records: RankRecordView[];
  books: RankSnapshotBook[];
};

export type RankHistoryBookView = {
  platformId: string;
  platformBookId: string;
  bookId: string | null;
  platformTitle: string | null;
  platformAuthorName: string | null;
  sourceUrl: string | null;
  records: RankRecordView[];
};

export type RankHistoryBoard = {
  id: string;
  platformId: string;
  platformName: string;
  name: string;
  periodType: string;
  periods: string[];
};

export type RankHistoryData = {
  matchedBooks: number;
  truncated: boolean;
  boards: RankHistoryBoard[];
  books: RankHistoryBookView[];
};

export type RankCollectOutcome = {
  boardId: string;
  periodKey: string | null;
  snapshotDate: string | null;
  status: 'written' | 'unchanged';
  recordCount: number;
};

export type RankManualRecordInput = {
  rank: number | null;
  rankBucket: 'top10' | 'top100' | null;
  platformBookId: string;
  platformTitle?: string | null;
  platformAuthorId?: string | null;
  platformAuthorName?: string | null;
  platformCategory?: string[];
  platformStatus: 'serializing' | 'completed' | 'unknown';
};

export type RankManualResult = {
  boardId: string;
  periodKey: string | null;
  snapshotDate: string | null;
  manualRecordCount: number;
  boundCount: number;
};

export type BookDraftItemResult = {
  platformBookId: string;
  platformId: string;
  slug: string;
  status: 'created' | 'linked' | 'skipped' | 'failed';
  code?: string;
  reason?: string;
  periodKey?: string;
  authorId?: string;
};

export type BookDraftBatchResult = { results: BookDraftItemResult[] };

export type PlatformSyncResult = {
  platformCount: number;
  written: boolean;
  fromCache: boolean;
  platforms: PlatformStatus[];
};

export type BookEnrichResult = {
  bookId: string;
  authorId: string;
  changed: boolean;
  warnings: string[];
};

export type ErrorData = {
  hint?: string;
  issues?: Array<{ path?: string; message?: string }>;
  path?: string;
  expected?: string;
  message?: string;
  reason?: string;
  retryAfterSeconds?: number;
  kind?: string;
  reasons?: string[];
  boardId?: string;
  periodKey?: string;
  references?: Array<{ path: string; line: number; reference: string }>;
};

export class ApiError extends Error {
  code: string;
  data: ErrorData | undefined;

  constructor(code: string, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = typeof data === 'object' && data !== null ? (data as ErrorData) : undefined;
  }
}

const parseEnvelope = async <T>(response: Response): Promise<T> => {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError('client', `接口返回非 JSON（HTTP ${response.status}）`);
  }
  if (typeof payload !== 'object' || payload === null) throw new ApiError('client', '接口响应格式异常');
  const body = payload as { code?: unknown; msg?: unknown; data?: unknown };
  if (body.code !== '0') {
    throw new ApiError(
      typeof body.code === 'string' ? body.code : 'client',
      typeof body.msg === 'string' ? body.msg : '请求失败',
      body.data,
    );
  }
  return body.data as T;
};

const apiFetch = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`/api${path}`, init);
  return parseEnvelope<T>(response);
};

const jsonInit = (method: string, body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

export const errorSummary = (error: unknown): { message: string; code: string; hint: string | null; details: string[] } => {
  if (error instanceof ApiError) {
    const details: string[] = [];
    if (error.data?.issues) {
      for (const issue of error.data.issues) {
        details.push(`${issue.path ?? ''}${issue.path ? '：' : ''}${issue.message ?? ''}`);
      }
    }
    if (error.data?.reason) details.push(error.data.reason);
    if (error.data?.reasons) details.push(...error.data.reasons);
    if (error.data?.message) details.push(error.data.message);
    return { message: error.message, code: error.code, hint: error.data?.hint ?? null, details };
  }
  return { message: error instanceof Error ? error.message : String(error), code: 'client', hint: null, details: [] };
};

export type DeleteBookResult = { bookId: string; unboundRankRecords: number; commentaryRemoved: boolean };

export const deleteBook = (id: string): Promise<DeleteBookResult> =>
  apiFetch<DeleteBookResult>(`/books/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const listBooks = (filters: { platform?: string; tier?: string; q?: string }): Promise<BookSummary[]> => {
  const params = new URLSearchParams();
  if (filters.platform) params.set('platform', filters.platform);
  if (filters.tier) params.set('tier', filters.tier);
  if (filters.q) params.set('q', filters.q);
  const query = params.toString();
  return apiFetch<BookSummary[]>(`/books${query ? `?${query}` : ''}`);
};

export const getBook = async (id: string): Promise<{ book: BookFile; mtimeMs: string | null }> => {
  const response = await fetch(`/api/books/${encodeURIComponent(id)}`);
  const book = await parseEnvelope<BookFile>(response);
  return { book, mtimeMs: response.headers.get('x-file-mtime') };
};

export const saveBook = (id: string, book: BookFile, mtimeMs: string | null): Promise<{ path: string; updatedAt: string; mtimeMs: number }> => {
  const match = mtimeMs === null ? null : /^"?[^"]+"?$/u.test(mtimeMs) ? mtimeMs : `"${mtimeMs}"`;
  return apiFetch(`/books/${encodeURIComponent(id)}`, jsonInit('PUT', book, match ? { 'If-Match': match } : {}));
};

export const getCommentary = async (
  id: string,
): Promise<{ bookId: string; markdown: string; mtimeMs: string | null }> => {
  const response = await fetch(`/api/books/${encodeURIComponent(id)}/commentary`);
  const data = await parseEnvelope<{ bookId: string; markdown: string }>(response);
  return { ...data, mtimeMs: response.headers.get('x-file-mtime') };
};

export const saveCommentary = (
  id: string,
  markdown: string,
  mtimeMs: string | null,
): Promise<{ path: string; updatedAt: string; mtimeMs: number | null }> => {
  const headers: Record<string, string> =
    mtimeMs === null
      ? { 'If-None-Match': '*' }
      : { 'If-Match': /^"?[^"]+"?$/u.test(mtimeMs) ? mtimeMs : `"${mtimeMs}"` };
  return apiFetch(`/books/${encodeURIComponent(id)}/commentary`, jsonInit('PUT', { markdown }, headers));
};

export const getAcquisition = (id: string): Promise<AcquisitionMeta> =>
  apiFetch<AcquisitionMeta>(`/novels/${encodeURIComponent(id)}/acquisition`);

export const getDownloadCapabilities = (): Promise<{ searchable: boolean }> =>
  apiFetch<{ searchable: boolean }>('/download-capabilities');

export const getSplitReport = (id: string): Promise<SplitReportData> =>
  apiFetch<SplitReportData>(`/novels/${encodeURIComponent(id)}/split/report`);

export const uploadRaw = (id: string, file: File, overwrite: boolean): Promise<unknown> => {
  const form = new FormData();
  form.set('file', file);
  if (overwrite) form.set('overwrite', 'true');
  return apiFetch(`/novels/${encodeURIComponent(id)}/raw${overwrite ? '?overwrite=true' : ''}`, {
    method: 'POST',
    body: form,
  });
};

export const downloadNovel = (id: string, payload: { url: string }): Promise<AcquisitionMeta> =>
  apiFetch(`/novels/${encodeURIComponent(id)}/download`, jsonInit('POST', payload));

export const searchDownloadVersions = (
  id: string,
  payload: { query: string },
): Promise<DownloadSearchResult> =>
  apiFetch<DownloadSearchResult>(`/novels/${encodeURIComponent(id)}/download/search`, jsonInit('POST', payload));

export const getDownloadProgress = (id: string): Promise<DownloadProgress> =>
  apiFetch<DownloadProgress>(`/novels/${encodeURIComponent(id)}/download/progress`);

export const splitNovel = (id: string, payload: { dropLeadingLines?: number }): Promise<SplitReportData> =>
  apiFetch(`/novels/${encodeURIComponent(id)}/split`, jsonInit('POST', payload));

export const saveExclusions = (id: string, payload: { excludedLines: number[]; manualBoundaries: Array<{ index: number; startLine: number; endLine: number }> }): Promise<{ path: string; policy: SplitPolicy }> =>
  apiFetch(`/novels/${encodeURIComponent(id)}/split/exclusions`, jsonInit('PUT', payload));

export const getDrafts = (id: string): Promise<DraftSummary[]> =>
  apiFetch<DraftSummary[]>(`/novels/${encodeURIComponent(id)}/annotation-drafts?detail=true`);

export const importAnnotationDraft = (id: string, file: File): Promise<DraftImportResult> => {
  const form = new FormData();
  form.set('file', file);
  return apiFetch(`/novels/${encodeURIComponent(id)}/annotation-drafts`, { method: 'POST', body: form });
};

export const getAiReview = (id: string): Promise<AiReviewSummary> =>
  apiFetch<AiReviewSummary>(`/novels/${encodeURIComponent(id)}/ai-review`);

export const importAiReview = (id: string): Promise<DraftImportResult> =>
  apiFetch<DraftImportResult>(`/novels/${encodeURIComponent(id)}/ai-review/import`, { method: 'POST' });

export const getChapter = async (id: string, no: number): Promise<{ text: string; sha256: string }> => {
  const response = await fetch(`/api/novels/${encodeURIComponent(id)}/chapter/${no}`);
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    await parseEnvelope<never>(response);
  }
  return { text: await response.text(), sha256: response.headers.get('x-chapter-sha256') ?? '' };
};

export const getCheck = (): Promise<CheckData> => apiFetch<CheckData>('/check');

export const getRanks = (params: { board?: string; period?: string; q?: string }): Promise<RanksData> => {
  const search = new URLSearchParams();
  if (params.board) search.set('board', params.board);
  if (params.period) search.set('period', params.period);
  if (params.q) search.set('q', params.q);
  const query = search.toString();
  return apiFetch<RanksData>(`/ranks${query ? `?${query}` : ''}`);
};

export const getRankHistory = (q: string, board?: string): Promise<RankHistoryData> => {
  const search = new URLSearchParams({ q });
  if (board) search.set('board', board);
  return apiFetch<RankHistoryData>(`/ranks/history?${search.toString()}`);
};

export const collectRank = (payload: { boardId: string; period?: string; confirmShrink?: boolean }): Promise<RankCollectOutcome> =>
  apiFetch<RankCollectOutcome>('/ranks/collect', jsonInit('POST', payload));

export const saveManualRank = (payload: {
  boardId: string;
  period?: string;
  records: RankManualRecordInput[];
}): Promise<RankManualResult> =>
  apiFetch<RankManualResult>('/ranks/manual', jsonInit('PUT', payload));

export const createBookDraftsFromRank = (
  items: Array<{ platformId: string; platformBookId: string; slug?: string }>,
): Promise<BookDraftBatchResult> => apiFetch<BookDraftBatchResult>('/books/from-rank', jsonInit('POST', { items }));

export const syncDaoSources = (): Promise<PlatformSyncResult> =>
  apiFetch<PlatformSyncResult>('/sources/sync', jsonInit('POST', {}));

export const enrichBookMeta = (id: string): Promise<BookEnrichResult> =>
  apiFetch<BookEnrichResult>(`/books/${encodeURIComponent(id)}/enrich`, jsonInit('POST', {}));
