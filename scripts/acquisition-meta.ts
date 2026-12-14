export type DownloadSource = 'qidian' | 'qishuxia' | 'manual';
export type AcquisitionStatus = 'qualified' | 'unqualified';
export type AttemptAction = 'download' | 'import' | 'split';
export type AttemptOutcome = 'success' | 'failed';

export type AcquisitionAttempt = {
  at: string;
  action: AttemptAction;
  source: DownloadSource;
  outcome: AttemptOutcome;
  status: AcquisitionStatus;
  reason: string;
};

export type AcquisitionRange = {
  freeVolume: string | null;
  startedAt: string | null;
  stoppedAt: string | null;
  downloadedChapters: number;
  downloadedCharCount: number;
  excludedNotices: string[];
  skippedChapters: string[];
};

export type AcquisitionMeta = {
  bookId: string;
  source: DownloadSource;
  sourceUrl: string | null;
  fetchedAt: string;
  rawSha256: string | null;
  rawFileName: string | null;
  range: AcquisitionRange;
  status: AcquisitionStatus;
  reason: string;
  attempts: AcquisitionAttempt[];
};

export const SOURCES: DownloadSource[] = ['qidian', 'qishuxia', 'manual'];
export const STATUSES: AcquisitionStatus[] = ['qualified', 'unqualified'];
export const ACTIONS: AttemptAction[] = ['download', 'import', 'split'];
export const OUTCOMES: AttemptOutcome[] = ['success', 'failed'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const assertString = (value: unknown, field: string): string => {
  if (typeof value !== 'string') throw new Error(`meta.${field} 必须是字符串`);
  return value;
};

const assertNullableString = (value: unknown, field: string): string | null => {
  if (value === null) return null;
  return assertString(value, field);
};

const assertNonNegativeInt = (value: unknown, field: string): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`meta.${field} 必须是非负整数`);
  }
  return value;
};

export const emptyRange = (): AcquisitionRange => ({
  freeVolume: null,
  startedAt: null,
  stoppedAt: null,
  downloadedChapters: 0,
  downloadedCharCount: 0,
  excludedNotices: [],
  skippedChapters: [],
});

export const emptyMeta = (input: {
  bookId: string;
  source: DownloadSource;
  sourceUrl: string | null;
  fetchedAt: string;
  reason: string;
}): AcquisitionMeta => ({
  bookId: input.bookId,
  source: input.source,
  sourceUrl: input.sourceUrl,
  fetchedAt: input.fetchedAt,
  rawSha256: null,
  rawFileName: null,
  range: emptyRange(),
  status: 'unqualified',
  reason: input.reason,
  attempts: [],
});

export const parseAcquisitionMeta = (raw: string): AcquisitionMeta => {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    throw new Error(`meta JSON 解析失败：${(error as Error).message}`);
  }
  if (!isRecord(value)) throw new Error('meta 必须是对象');
  const bookId = assertString(value.bookId, 'bookId');
  const source = assertString(value.source, 'source');
  if (!SOURCES.includes(source as DownloadSource)) throw new Error(`meta.source 非法：${source}`);
  const sourceUrl = assertNullableString(value.sourceUrl, 'sourceUrl');
  const fetchedAt = assertString(value.fetchedAt, 'fetchedAt');
  const rawSha256 = assertNullableString(value.rawSha256, 'rawSha256');
  const rawFileName = assertNullableString(value.rawFileName, 'rawFileName');
  const status = assertString(value.status, 'status');
  if (!STATUSES.includes(status as AcquisitionStatus)) throw new Error(`meta.status 非法：${status}`);
  const reason = assertString(value.reason, 'reason');
  if (!isRecord(value.range)) throw new Error('meta.range 必须是对象');
  const rangeRaw = value.range;
  if (!isStringArray(rangeRaw.excludedNotices)) throw new Error('meta.range.excludedNotices 必须是字符串数组');
  if (!isStringArray(rangeRaw.skippedChapters)) throw new Error('meta.range.skippedChapters 必须是字符串数组');
  const range: AcquisitionRange = {
    freeVolume: assertNullableString(rangeRaw.freeVolume, 'range.freeVolume'),
    startedAt: assertNullableString(rangeRaw.startedAt, 'range.startedAt'),
    stoppedAt: assertNullableString(rangeRaw.stoppedAt, 'range.stoppedAt'),
    downloadedChapters: assertNonNegativeInt(rangeRaw.downloadedChapters, 'range.downloadedChapters'),
    downloadedCharCount: assertNonNegativeInt(rangeRaw.downloadedCharCount, 'range.downloadedCharCount'),
    excludedNotices: rangeRaw.excludedNotices,
    skippedChapters: rangeRaw.skippedChapters,
  };
  if (!Array.isArray(value.attempts)) throw new Error('meta.attempts 必须是数组');
  const attempts: AcquisitionAttempt[] = value.attempts.map((item, index) => {
    if (!isRecord(item)) throw new Error(`meta.attempts[${index}] 必须是对象`);
    const at = assertString(item.at, `attempts[${index}].at`);
    const action = assertString(item.action, `attempts[${index}].action`);
    if (!ACTIONS.includes(action as AttemptAction)) throw new Error(`meta.attempts[${index}].action 非法：${action}`);
    const attemptSource = assertString(item.source, `attempts[${index}].source`);
    if (!SOURCES.includes(attemptSource as DownloadSource)) throw new Error(`meta.attempts[${index}].source 非法：${attemptSource}`);
    const outcome = assertString(item.outcome, `attempts[${index}].outcome`);
    if (!OUTCOMES.includes(outcome as AttemptOutcome)) throw new Error(`meta.attempts[${index}].outcome 非法：${outcome}`);
    const attemptStatus = assertString(item.status, `attempts[${index}].status`);
    if (!STATUSES.includes(attemptStatus as AcquisitionStatus)) throw new Error(`meta.attempts[${index}].status 非法：${attemptStatus}`);
    return {
      at,
      action: action as AttemptAction,
      source: attemptSource as DownloadSource,
      outcome: outcome as AttemptOutcome,
      status: attemptStatus as AcquisitionStatus,
      reason: assertString(item.reason, `attempts[${index}].reason`),
    };
  });
  return {
    bookId,
    source: source as DownloadSource,
    sourceUrl,
    fetchedAt,
    rawSha256,
    rawFileName,
    range,
    status: status as AcquisitionStatus,
    reason,
    attempts,
  };
};

export const readAcquisitionMeta = (
  file: string,
  readFile: (path: string) => string | null,
): AcquisitionMeta | null => {
  const raw = readFile(file);
  if (raw === null) return null;
  return parseAcquisitionMeta(raw);
};

export const writeAcquisitionMeta = (
  file: string,
  meta: AcquisitionMeta,
  writeFile: (path: string, content: string) => void,
): void => {
  const checked = parseAcquisitionMeta(JSON.stringify(meta));
  writeFile(file, `${JSON.stringify(checked, null, 2)}\n`);
};

export const appendAttempt = (meta: AcquisitionMeta, attempt: AcquisitionAttempt): AcquisitionMeta => ({
  ...meta,
  attempts: [...meta.attempts, attempt],
});
