import { ApiError, type AiReviewSummary, type DraftImportResult, type DraftSummary, type ErrorData } from './api.ts';

export type AiReviewViewState = 'available' | 'unreadable' | 'empty';

export const aiReviewViewState = (summary: AiReviewSummary | null): AiReviewViewState => {
  if (summary?.available === true) return 'available';
  if (summary?.unreadable === true) return 'unreadable';
  return 'empty';
};

const IMPORT_ERROR_BASES: Record<string, string> = {
  '1001': '输入有误',
  '1002': '未找到可导入的草稿或书目',
  '1003': '该书切章样本缺失或与当前数据不一致，请先完成切章。',
  '1004': '草稿内容未通过检查，请根据提示修改后重试。',
};

const UNSAFE_REASON =
  /(?:\\|\b(?:JSON|CLI|pnpm)\b|事实源|校验|--book|\.(?:json|md|txt|ts|tsx)\b|[A-Za-z]:[\\/]|(?:^|[\s：:（(])\/)/iu;

type ErrorLike = { code: string; message: string; data: ErrorData | undefined };

const asErrorLike = (error: unknown): ErrorLike | null => {
  if (error instanceof ApiError) return { code: error.code, message: error.message, data: error.data };
  if (typeof error !== 'object' || error === null) return null;
  const record = error as { code?: unknown; message?: unknown; data?: unknown };
  if (typeof record.code !== 'string') return null;
  return {
    code: record.code,
    message: typeof record.message === 'string' ? record.message : '',
    data: typeof record.data === 'object' && record.data !== null ? (record.data as ErrorData) : undefined,
  };
};

const cleanReasonText = (raw: string): string => {
  const text = raw
    .trim()
    .replace(/[A-Za-z]:[\\/][^\s；;，,。：:）)]*/gu, '')
    .replace(/(?:[A-Za-z]:)?[\\/][^\s；;，,。：:）)]*/gu, '')
    .replace(/(?:data|\.data|apps|packages|scripts)[\\/][^\s；;，,。：:）)]*/gu, '')
    .replace(/[^\s；;，,。：:）)]*\\[^\s；;，,。：:）)]*/gu, '')
    .replaceAll('--book', '当前书目')
    .replaceAll('事实源', '当前数据')
    .replaceAll('校验', '检查')
    .replace(/\bJSON\b/giu, '草稿内容')
    .replace(/\bCLI\b/giu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  if (text === '' || UNSAFE_REASON.test(text)) return '';
  return text;
};

const GENERIC_PATHS = new Set(['draft', 'book', 'corpus', 'library']);

const sanitizedReasons = (data: ErrorData | undefined): string[] => {
  if (!data) return [];
  const reasons: string[] = [];
  for (const issue of data.issues ?? []) {
    const path = issue.path ? cleanReasonText(issue.path) : '';
    const message = issue.message ? cleanReasonText(issue.message) : '';
    if (message === '') continue;
    reasons.push(path !== '' && !GENERIC_PATHS.has(path) ? `${path}：${message}` : message);
  }
  if (data.message) reasons.push(...[cleanReasonText(data.message)].filter((reason) => reason !== ''));
  if (data.reason) reasons.push(...[cleanReasonText(data.reason)].filter((reason) => reason !== ''));
  if (data.reasons) reasons.push(...data.reasons.map(cleanReasonText).filter((reason) => reason !== ''));
  return [...new Set(reasons)];
};

export const aiReviewImportErrorText = (error: unknown): string[] => {
  if (error === null || error === undefined) return [];
  const failure = asErrorLike(error);
  if (!failure) return ['导入失败，请稍后重试。'];
  const base = IMPORT_ERROR_BASES[failure.code] ?? '导入失败，请稍后重试。';
  if (failure.code !== '1004') return [base];
  const reasons = sanitizedReasons(failure.data).filter(
    (reason) => reason !== base && reason !== failure.message && !UNSAFE_REASON.test(reason),
  );
  return [base, ...reasons];
};

export type DraftsWorkflowDeps = {
  getDrafts: (id: string) => Promise<DraftSummary[]>;
  getAiReview: (id: string) => Promise<AiReviewSummary>;
  importAiReview: (id: string) => Promise<DraftImportResult>;
};

export type DraftsLoadOutcome = {
  drafts: DraftSummary[];
  draftsError: unknown;
  aiReview: AiReviewSummary | null;
  aiReviewError: unknown;
};

export type DraftsImportOutcome = {
  result: DraftImportResult;
  drafts: DraftSummary[];
  aiReview: AiReviewSummary;
};

export const createDraftsWorkflow = (deps: DraftsWorkflowDeps) => ({
  async load(id: string): Promise<DraftsLoadOutcome> {
    const [draftsResult, aiReviewResult] = await Promise.allSettled([deps.getDrafts(id), deps.getAiReview(id)]);
    return {
      drafts: draftsResult.status === 'fulfilled' ? draftsResult.value : [],
      draftsError: draftsResult.status === 'rejected' ? draftsResult.reason : null,
      aiReview: aiReviewResult.status === 'fulfilled' ? aiReviewResult.value : null,
      aiReviewError: aiReviewResult.status === 'rejected' ? aiReviewResult.reason : null,
    };
  },
  loadDrafts(id: string): Promise<DraftSummary[]> {
    return deps.getDrafts(id);
  },
  scan(id: string): Promise<AiReviewSummary> {
    return deps.getAiReview(id);
  },
  async importDraft(id: string): Promise<DraftsImportOutcome> {
    const result = await deps.importAiReview(id);
    const [drafts, aiReview] = await Promise.all([deps.getDrafts(id), deps.getAiReview(id)]);
    return { result, drafts, aiReview };
  },
});
