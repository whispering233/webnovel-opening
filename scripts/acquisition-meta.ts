import type { RawCleanReport } from './raw/pipeline.ts';

export type DownloadSource = string;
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

export type AcquisitionMeta = {
  bookId: string;
  source: DownloadSource;
  sourceUrl: string | null;
  fetchedAt: string;
  sourceFileName: string | null;
  sourceSha256: string | null;
  rawFileName: string | null;
  rawSha256: string | null;
  clean: RawCleanReport | null;
  status: AcquisitionStatus;
  reason: string;
  attempts: AcquisitionAttempt[];
};

export const STATUSES: AcquisitionStatus[] = ['qualified', 'unqualified'];
export const ACTIONS: AttemptAction[] = ['download', 'import', 'split'];
export const OUTCOMES: AttemptOutcome[] = ['success', 'failed'];
const ENCODINGS = ['utf-8', 'gb18030', 'utf-16le'];
const DETECTED_BYS = ['bom', 'utf8-fatal-probe', 'gb18030-fallback', 'cli-override'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const assertString = (value: unknown, field: string): string => {
  if (typeof value !== 'string') throw new Error(`meta.${field} 必须是字符串`);
  return value;
};

const assertNonEmptyString = (value: unknown, field: string): string => {
  const text = assertString(value, field);
  if (text.trim() === '') throw new Error(`meta.${field} 必须是非空字符串`);
  return text;
};

const assertNullableString = (value: unknown, field: string): string | null => {
  if (value === null || value === undefined) return null;
  return assertString(value, field);
};

const assertNonNegativeInt = (value: unknown, field: string): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new Error(`meta.${field} 必须是非负整数`);
  return value;
};

const parseCleanReport = (value: unknown): RawCleanReport | null => {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) throw new Error('meta.clean 必须是对象或 null');
  const ruleVersion = assertNonEmptyString(value.ruleVersion, 'clean.ruleVersion');
  const profileId = assertNonEmptyString(value.profileId, 'clean.profileId');
  const encoding = assertString(value.encoding, 'clean.encoding');
  if (!ENCODINGS.includes(encoding)) throw new Error(`meta.clean.encoding 非法：${encoding}`);
  const detectedBy = assertString(value.detectedBy, 'clean.detectedBy');
  if (!DETECTED_BYS.includes(detectedBy)) throw new Error(`meta.clean.detectedBy 非法：${detectedBy}`);
  if (!isRecord(value.counts)) throw new Error('meta.clean.counts 必须是对象');
  const counts = {
    droppedLines: assertNonNegativeInt(value.counts.droppedLines, 'clean.counts.droppedLines'),
    inlineRemovedChars: assertNonNegativeInt(value.counts.inlineRemovedChars, 'clean.counts.inlineRemovedChars'),
    headingNormalized: assertNonNegativeInt(value.counts.headingNormalized, 'clean.counts.headingNormalized'),
  };
  if (!Array.isArray(value.ruleHits)) throw new Error('meta.clean.ruleHits 必须是数组');
  const ruleHits = value.ruleHits.map((item, index) => {
    if (!isRecord(item)) throw new Error(`meta.clean.ruleHits[${index}] 必须是对象`);
    return {
      id: assertNonEmptyString(item.id, `clean.ruleHits[${index}].id`),
      hits: assertNonNegativeInt(item.hits, `clean.ruleHits[${index}].hits`),
    };
  });
  return {
    ruleVersion,
    profileId,
    encoding: encoding as RawCleanReport['encoding'],
    detectedBy: detectedBy as RawCleanReport['detectedBy'],
    counts,
    ruleHits,
  };
};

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
  sourceFileName: null,
  sourceSha256: null,
  rawFileName: null,
  rawSha256: null,
  clean: null,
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
  const source = assertNonEmptyString(value.source, 'source');
  const sourceUrl = assertNullableString(value.sourceUrl, 'sourceUrl');
  const fetchedAt = assertString(value.fetchedAt, 'fetchedAt');
  const sourceFileName = assertNullableString(value.sourceFileName, 'sourceFileName');
  const sourceSha256 = assertNullableString(value.sourceSha256, 'sourceSha256');
  const rawFileName = assertNullableString(value.rawFileName, 'rawFileName');
  const rawSha256 = assertNullableString(value.rawSha256, 'rawSha256');
  const clean = parseCleanReport(value.clean);
  const status = assertString(value.status, 'status');
  if (!STATUSES.includes(status as AcquisitionStatus)) throw new Error(`meta.status 非法：${status}`);
  const reason = assertString(value.reason, 'reason');
  if (!Array.isArray(value.attempts)) throw new Error('meta.attempts 必须是数组');
  const attempts: AcquisitionAttempt[] = value.attempts.map((item, index) => {
    if (!isRecord(item)) throw new Error(`meta.attempts[${index}] 必须是对象`);
    const at = assertString(item.at, `attempts[${index}].at`);
    const action = assertString(item.action, `attempts[${index}].action`);
    if (!ACTIONS.includes(action as AttemptAction)) throw new Error(`meta.attempts[${index}].action 非法：${action}`);
    const attemptSource = assertNonEmptyString(item.source, `attempts[${index}].source`);
    const outcome = assertString(item.outcome, `attempts[${index}].outcome`);
    if (!OUTCOMES.includes(outcome as AttemptOutcome)) throw new Error(`meta.attempts[${index}].outcome 非法：${outcome}`);
    const attemptStatus = assertString(item.status, `attempts[${index}].status`);
    if (!STATUSES.includes(attemptStatus as AcquisitionStatus)) throw new Error(`meta.attempts[${index}].status 非法：${attemptStatus}`);
    return {
      at,
      action: action as AttemptAction,
      source: attemptSource,
      outcome: outcome as AttemptOutcome,
      status: attemptStatus as AcquisitionStatus,
      reason: assertString(item.reason, `attempts[${index}].reason`),
    };
  });
  return {
    bookId,
    source,
    sourceUrl,
    fetchedAt,
    sourceFileName,
    sourceSha256,
    rawFileName,
    rawSha256,
    clean,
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
