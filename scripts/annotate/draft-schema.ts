export type DraftIssue = { path: string; message: string };

export type DraftEvidenceInput = {
  quoteText: string;
  locatorChapter: number;
  locatorCharStart: number;
  locatorCharEnd: number;
  chapterSha256: string;
  sourceRef: string;
  quoteKind?: 'evidence' | 'counter' | 'illustration';
  notes?: string | null;
};

export type DraftObservationInput = {
  dimensionId: string;
  state: 'assessed' | 'absent' | 'na';
  value?: string | number | boolean | null;
  fromChapter?: number | null;
  fromChar?: number | null;
  fromCumulativeChar?: number | null;
  toChapter?: number | null;
  toChar?: number | null;
  toCumulativeChar?: number | null;
  note?: string | null;
  confidence: 'high' | 'medium' | 'low';
  annotatedAt?: string;
  evidences?: DraftEvidenceInput[];
};

export type AnnotationDraftInput = {
  bookId: string;
  producer: string;
  createdAt?: string;
  observations: DraftObservationInput[];
};

export type DraftParseResult =
  | { ok: true; draft: AnnotationDraftInput }
  | { ok: false; issues: DraftIssue[] };

const FILE_ID_PATTERN = /^[a-z0-9-]{1,40}$/;
const ID_PATTERN = /^[A-Za-z0-9-]{1,40}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const pushUnknownKeys = (value: Record<string, unknown>, allowed: readonly string[], path: string, issues: DraftIssue[]): void => {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issues.push({ path: path ? `${path}.${key}` : key, message: `未知字段：${key}` });
    }
  }
};

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;
const isNonNegativeInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

const parseOptionalNullable = (
  input: { value: unknown; path: string; check: (value: unknown) => boolean; label: string },
  issues: DraftIssue[],
): void => {
  if (input.value === undefined || input.value === null) return;
  if (!input.check(input.value)) issues.push({ path: input.path, message: `${input.label} 类型或取值不合法` });
};

const parseEvidence = (raw: unknown, path: string, issues: DraftIssue[]): DraftEvidenceInput | null => {
  if (!isRecord(raw)) {
    issues.push({ path, message: '引文必须是对象' });
    return null;
  }
  const allowed = ['quoteText', 'locatorChapter', 'locatorCharStart', 'locatorCharEnd', 'chapterSha256', 'sourceRef', 'quoteKind', 'notes'];
  pushUnknownKeys(raw, allowed, path, issues);
  if (typeof raw.quoteText !== 'string' || raw.quoteText.length === 0 || raw.quoteText.length > 100) {
    issues.push({ path: `${path}.quoteText`, message: 'quoteText 必须为 1–100 字字符串' });
  }
  if (!isPositiveInt(raw.locatorChapter)) {
    issues.push({ path: `${path}.locatorChapter`, message: 'locatorChapter 必须为正整数' });
  }
  if (!isNonNegativeInt(raw.locatorCharStart)) {
    issues.push({ path: `${path}.locatorCharStart`, message: 'locatorCharStart 必须为非负整数' });
  }
  if (!isNonNegativeInt(raw.locatorCharEnd)) {
    issues.push({ path: `${path}.locatorCharEnd`, message: 'locatorCharEnd 必须为非负整数' });
  }
  if (typeof raw.chapterSha256 !== 'string' || !SHA256_PATTERN.test(raw.chapterSha256)) {
    issues.push({ path: `${path}.chapterSha256`, message: 'chapterSha256 必须为 64 位小写 hex' });
  }
  if (typeof raw.sourceRef !== 'string' || raw.sourceRef.length === 0 || raw.sourceRef.length > 200) {
    issues.push({ path: `${path}.sourceRef`, message: 'sourceRef 必须为 1–200 字字符串' });
  }
  if (raw.quoteKind !== undefined && !['evidence', 'counter', 'illustration'].includes(String(raw.quoteKind))) {
    issues.push({ path: `${path}.quoteKind`, message: 'quoteKind 必须为 evidence/counter/illustration' });
  }
  if (raw.notes !== undefined && raw.notes !== null && (typeof raw.notes !== 'string' || raw.notes.length > 200)) {
    issues.push({ path: `${path}.notes`, message: 'notes 必须为 ≤200 字字符串或 null' });
  }
  return {
    quoteText: typeof raw.quoteText === 'string' ? raw.quoteText : '',
    locatorChapter: isPositiveInt(raw.locatorChapter) ? raw.locatorChapter : 0,
    locatorCharStart: isNonNegativeInt(raw.locatorCharStart) ? raw.locatorCharStart : 0,
    locatorCharEnd: isNonNegativeInt(raw.locatorCharEnd) ? raw.locatorCharEnd : 0,
    chapterSha256: typeof raw.chapterSha256 === 'string' ? raw.chapterSha256 : '',
    sourceRef: typeof raw.sourceRef === 'string' ? raw.sourceRef : '',
    quoteKind: raw.quoteKind as DraftEvidenceInput['quoteKind'],
    notes: (raw.notes as string | null | undefined) ?? null,
  };
};

const parseObservation = (raw: unknown, path: string, issues: DraftIssue[]): DraftObservationInput | null => {
  if (!isRecord(raw)) {
    issues.push({ path, message: '观测必须是对象' });
    return null;
  }
  const allowed = [
    'dimensionId',
    'state',
    'value',
    'fromChapter',
    'fromChar',
    'fromCumulativeChar',
    'toChapter',
    'toChar',
    'toCumulativeChar',
    'note',
    'confidence',
    'annotatedAt',
    'evidences',
  ];
  pushUnknownKeys(raw, allowed, path, issues);
  if (typeof raw.dimensionId !== 'string' || !ID_PATTERN.test(raw.dimensionId)) {
    issues.push({ path: `${path}.dimensionId`, message: 'dimensionId 必须是合法维度 id' });
  }
  if (!['assessed', 'absent', 'na'].includes(String(raw.state))) {
    issues.push({ path: `${path}.state`, message: 'state 必须为 assessed/absent/na' });
  }
  if (
    raw.value !== undefined &&
    raw.value !== null &&
    !['string', 'number', 'boolean'].includes(typeof raw.value)
  ) {
    issues.push({ path: `${path}.value`, message: 'value 必须为字符串、数字、布尔或 null' });
  }
  parseOptionalNullable({ value: raw.fromChapter, path: `${path}.fromChapter`, check: isPositiveInt, label: 'fromChapter' }, issues);
  parseOptionalNullable({ value: raw.fromChar, path: `${path}.fromChar`, check: isNonNegativeInt, label: 'fromChar' }, issues);
  parseOptionalNullable({ value: raw.fromCumulativeChar, path: `${path}.fromCumulativeChar`, check: isNonNegativeInt, label: 'fromCumulativeChar' }, issues);
  parseOptionalNullable({ value: raw.toChapter, path: `${path}.toChapter`, check: isPositiveInt, label: 'toChapter' }, issues);
  parseOptionalNullable({ value: raw.toChar, path: `${path}.toChar`, check: isNonNegativeInt, label: 'toChar' }, issues);
  parseOptionalNullable({ value: raw.toCumulativeChar, path: `${path}.toCumulativeChar`, check: isNonNegativeInt, label: 'toCumulativeChar' }, issues);
  if (raw.note !== undefined && raw.note !== null && (typeof raw.note !== 'string' || raw.note.length > 200)) {
    issues.push({ path: `${path}.note`, message: 'note 必须为 ≤200 字字符串或 null' });
  }
  if (!['high', 'medium', 'low'].includes(String(raw.confidence))) {
    issues.push({ path: `${path}.confidence`, message: 'confidence 必须为 high/medium/low' });
  }
  if (raw.annotatedAt !== undefined && (typeof raw.annotatedAt !== 'string' || !ISO_DATE_PATTERN.test(raw.annotatedAt))) {
    issues.push({ path: `${path}.annotatedAt`, message: 'annotatedAt 必须为 YYYY-MM-DD' });
  }
  let evidences: DraftEvidenceInput[] | undefined;
  if (raw.evidences !== undefined) {
    if (!Array.isArray(raw.evidences)) {
      issues.push({ path: `${path}.evidences`, message: 'evidences 必须是数组' });
    } else {
      evidences = raw.evidences.map((entry, index) => parseEvidence(entry, `${path}.evidences[${index}]`, issues)).filter((entry): entry is DraftEvidenceInput => entry !== null);
    }
  }
  return {
    dimensionId: typeof raw.dimensionId === 'string' ? raw.dimensionId : '',
    state: raw.state as DraftObservationInput['state'],
    value: (raw.value as DraftObservationInput['value']) ?? null,
    fromChapter: (raw.fromChapter as number | null | undefined) ?? null,
    fromChar: (raw.fromChar as number | null | undefined) ?? null,
    fromCumulativeChar: (raw.fromCumulativeChar as number | null | undefined) ?? null,
    toChapter: (raw.toChapter as number | null | undefined) ?? null,
    toChar: (raw.toChar as number | null | undefined) ?? null,
    toCumulativeChar: (raw.toCumulativeChar as number | null | undefined) ?? null,
    note: (raw.note as string | null | undefined) ?? null,
    confidence: raw.confidence as DraftObservationInput['confidence'],
    annotatedAt: raw.annotatedAt as string | undefined,
    evidences,
  };
};

export const parseAnnotationDraft = (raw: unknown): DraftParseResult => {
  const issues: DraftIssue[] = [];
  if (!isRecord(raw)) {
    return { ok: false, issues: [{ path: 'draft', message: '草稿必须是 JSON 对象' }] };
  }
  pushUnknownKeys(raw, ['bookId', 'producer', 'createdAt', 'observations'], '', issues);
  if (typeof raw.bookId !== 'string' || !FILE_ID_PATTERN.test(raw.bookId)) {
    issues.push({ path: 'bookId', message: 'bookId 必须为小写字母/数字/连字符 id' });
  }
  if (typeof raw.producer !== 'string' || raw.producer.length === 0 || raw.producer.length > 120) {
    issues.push({ path: 'producer', message: 'producer 必须为 1–120 字字符串' });
  }
  if (raw.createdAt !== undefined && (typeof raw.createdAt !== 'string' || !ISO_DATETIME_PATTERN.test(raw.createdAt))) {
    issues.push({ path: 'createdAt', message: 'createdAt 必须为 ISO 8601 UTC 时刻' });
  }
  let observations: DraftObservationInput[] = [];
  if (!Array.isArray(raw.observations) || raw.observations.length === 0) {
    issues.push({ path: 'observations', message: 'observations 必须为非空数组' });
  } else {
    observations = raw.observations
      .map((entry, index) => parseObservation(entry, `observations[${index}]`, issues))
      .filter((entry): entry is DraftObservationInput => entry !== null);
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    draft: {
      bookId: raw.bookId as string,
      producer: raw.producer as string,
      createdAt: raw.createdAt as string | undefined,
      observations,
    },
  };
};
