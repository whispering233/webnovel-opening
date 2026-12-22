import type { BookFile, Dimension, Evidence, Observation } from '@webnovel/schema';
import type { DraftObservationItem } from '../api.ts';
import { computeCumulative } from './coords.ts';

export type FormState = 'unset' | 'assessed' | 'absent' | 'na';
export type Confidence = 'high' | 'medium' | 'low';

export type DraftEvidence = {
  existingId: string | null;
  ownerValue: string | null;
  quoteText: string;
  locatorChapter: number;
  locatorCharStart: number;
  locatorCharEnd: number;
  chapterSha256: string;
  sourceRef: string;
  quoteKind: 'evidence' | 'counter' | 'illustration';
  notes: string | null;
};

export type DimensionItem = {
  dimensionId: string;
  state: FormState;
  valueText: string;
  multiValues: string[];
  fromChapter: number | null;
  fromChar: number | null;
  fromCumulativeChar: number | null;
  toChapter: number | null;
  toChar: number | null;
  toCumulativeChar: number | null;
  note: string;
  confidence: Confidence;
  evidences: DraftEvidence[];
  existingObservationId: string | null;
  observationIdsByValue: Record<string, string>;
};

export type ItemMap = Record<string, DimensionItem>;

export type Selection = {
  chapterIndex: number;
  startChar: number;
  endChar: number;
  quoteText: string;
  cumStart: number | null;
  cumEnd: number | null;
};

export const emptyItem = (dimensionId: string): DimensionItem => ({
  dimensionId,
  state: 'unset',
  valueText: '',
  multiValues: [],
  fromChapter: null,
  fromChar: null,
  fromCumulativeChar: null,
  toChapter: null,
  toChar: null,
  toCumulativeChar: null,
  note: '',
  confidence: 'high',
  evidences: [],
  existingObservationId: null,
  observationIdsByValue: {},
});

const valueTextOf = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';

const uniqueStrings = (values: string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
};

const evidenceOf = (
  evidence: BookFile['evidences'][number],
  existingId: string | null,
  ownerValue: string | null,
): DraftEvidence => ({
  existingId,
  ownerValue,
  quoteText: evidence.quoteText,
  locatorChapter: evidence.locatorChapter,
  locatorCharStart: evidence.locatorCharStart,
  locatorCharEnd: evidence.locatorCharEnd,
  chapterSha256: evidence.chapterSha256,
  sourceRef: evidence.sourceRef,
  quoteKind: evidence.quoteKind,
  notes: evidence.notes,
});

export const itemsFromBook = (book: BookFile, dimensions: Dimension[]): ItemMap => {
  const result: ItemMap = {};
  for (const dimension of dimensions) {
    const observations = book.observations.filter((entry) => entry.dimensionId === dimension.id);
    const observation = observations[0];
    if (!observation) {
      result[dimension.id] = emptyItem(dimension.id);
      continue;
    }
    const isMulti = dimension.cardinality === 'multi';
    const relevant = isMulti ? observations : [observation];
    const ownerByObservationId = new Map(
      relevant.map((entry) => [entry.id, typeof entry.value === 'string' ? entry.value : null]),
    );
    const evidences = book.evidences
      .filter((entry) => ownerByObservationId.has(entry.observationId))
      .map((entry) => evidenceOf(entry, entry.id, ownerByObservationId.get(entry.observationId) ?? null));
    const observationIdsByValue: Record<string, string> = {};
    for (const entry of relevant) {
      if (typeof entry.value !== 'string') continue;
      if (observationIdsByValue[entry.value] === undefined) observationIdsByValue[entry.value] = entry.id;
    }
    const multiValues = isMulti
      ? uniqueStrings(
          relevant
            .filter((entry) => entry.state === 'assessed')
            .map((entry) => valueTextOf(entry.value))
            .filter((value) => value !== ''),
        )
      : [];
    result[dimension.id] = {
      dimensionId: dimension.id,
      state: observation.state,
      valueText: isMulti ? '' : valueTextOf(observation.value),
      multiValues,
      fromChapter: observation.fromChapter,
      fromChar: observation.fromChar,
      fromCumulativeChar: observation.fromCumulativeChar,
      toChapter: observation.toChapter,
      toChar: observation.toChar,
      toCumulativeChar: observation.toCumulativeChar,
      note: observation.note ?? '',
      confidence: observation.confidence,
      evidences,
      existingObservationId: observation.id,
      observationIdsByValue,
    };
  }
  return result;
};

export const clearPositions = (item: DimensionItem): DimensionItem => ({
  ...item,
  fromChapter: null,
  fromChar: null,
  fromCumulativeChar: null,
  toChapter: null,
  toChar: null,
  toCumulativeChar: null,
  evidences: [],
});

const factChapterMap = (book: BookFile): Map<number, BookFile['chapters'][number]> =>
  new Map(book.chapters.map((chapter) => [chapter.index, chapter]));

const validateDraftEvidence = (input: { book: BookFile; evidence: DraftEvidence }): void => {
  const { book, evidence } = input;
  if (evidence.quoteText.length === 0 || evidence.quoteText.length > 100) {
    throw new Error('引文单条必须为 1–100 字，当前引文超出上限，请缩小选区或删除该引文');
  }
  if (evidence.locatorCharEnd <= evidence.locatorCharStart) {
    throw new Error(`引文偏移区间不合法：${evidence.locatorCharStart}–${evidence.locatorCharEnd}`);
  }
  const chapter = factChapterMap(book).get(evidence.locatorChapter);
  if (!chapter) {
    throw new Error(`引文指向不存在的第 ${evidence.locatorChapter} 章`);
  }
  if (evidence.locatorCharEnd > chapter.charLength) {
    throw new Error(`引文偏移越界：结束偏移 ${evidence.locatorCharEnd} 超出第 ${chapter.index} 章长度 ${chapter.charLength}`);
  }
  if (evidence.chapterSha256 !== chapter.sha256) {
    throw new Error(`冻结章节指纹不匹配（第 ${chapter.index} 章）；切章产物已变化，请切章后重新导入或载入草稿`);
  }
  if (evidence.sourceRef.trim() === '') {
    throw new Error('引文 sourceRef 不得为空');
  }
};

const evidenceKey = (evidence: DraftEvidence): string =>
  evidence.existingId !== null
    ? `id:${evidence.existingId}`
    : [
        evidence.ownerValue ?? '',
        String(evidence.locatorChapter),
        String(evidence.locatorCharStart),
        String(evidence.locatorCharEnd),
        evidence.quoteText,
      ].join('\u0000');

export const applyDraftToItems = (input: {
  current: ItemMap;
  book: BookFile;
  dimensions: Dimension[];
  draftObservations: DraftObservationItem[];
}): ItemMap => {
  const { current, book, dimensions, draftObservations } = input;
  const next: ItemMap = { ...current };
  for (const dimension of dimensions) {
    const observations = draftObservations.filter((entry) => entry.dimensionId === dimension.id);
    if (observations.length === 0) continue;
    const observation = observations[0] as DraftObservationItem;
    const isMulti = dimension.cardinality === 'multi';
    const multiValues =
      isMulti && observation.state === 'assessed'
        ? uniqueStrings(
            observations
              .filter((entry) => entry.state === 'assessed')
              .map((entry) => valueTextOf(entry.value))
              .filter((value) => value !== ''),
          )
        : [];
    const evidenceKeys = new Set<string>();
    const evidences: DraftEvidence[] = [];
    for (const draftObservation of observations) {
      const ownerValue =
        isMulti && draftObservation.state === 'assessed' && typeof draftObservation.value === 'string'
          ? draftObservation.value
          : null;
      for (const evidence of draftObservation.evidences) {
        const item: DraftEvidence = {
          existingId: null,
          ownerValue,
          quoteText: evidence.quoteText,
          locatorChapter: evidence.locatorChapter,
          locatorCharStart: evidence.locatorCharStart,
          locatorCharEnd: evidence.locatorCharEnd,
          chapterSha256: evidence.chapterSha256,
          sourceRef: evidence.sourceRef,
          quoteKind: evidence.quoteKind === 'counter' || evidence.quoteKind === 'illustration' ? evidence.quoteKind : 'evidence',
          notes: evidence.notes,
        };
        validateDraftEvidence({ book, evidence: item });
        const key = evidenceKey(item);
        if (evidenceKeys.has(key)) continue;
        evidenceKeys.add(key);
        evidences.push(item);
      }
    }
    const positions =
      observation.state === 'assessed'
        ? {
            fromChapter: observation.fromChapter,
            fromChar: observation.fromChar,
            fromCumulativeChar: observation.fromCumulativeChar,
            toChapter: observation.toChapter,
            toChar: observation.toChar,
            toCumulativeChar: observation.toCumulativeChar,
          }
        : {
            fromChapter: null,
            fromChar: null,
            fromCumulativeChar: null,
            toChapter: null,
            toChar: null,
            toCumulativeChar: null,
          };
    const previous = current[dimension.id];
    const observationIdsByValue: Record<string, string> = {};
    if (isMulti) {
      for (const value of multiValues) {
        const existingId = previous?.observationIdsByValue[value];
        if (existingId !== undefined) observationIdsByValue[value] = existingId;
      }
    }
    const existingObservationId =
      isMulti && observation.state === 'assessed'
        ? (multiValues.length > 0 ? observationIdsByValue[multiValues[0] as string] ?? null : null)
        : previous?.existingObservationId ?? null;
    next[dimension.id] = {
      ...emptyItem(dimension.id),
      state: observation.state,
      valueText: isMulti ? '' : valueTextOf(observation.value),
      multiValues,
      ...positions,
      note: observation.note ?? '',
      confidence: observation.confidence,
      evidences,
      existingObservationId,
      observationIdsByValue,
    };
  }
  return next;
};

const valueListOf = (item: DimensionItem, dimension: Dimension): Array<string | number | boolean | null> => {
  if (item.state !== 'assessed') return [null];
  if (dimension.valueType === 'position') return [null];
  if (dimension.valueType === 'enum') {
    const selected = dimension.cardinality === 'multi' ? uniqueStrings(item.multiValues) : item.valueText ? [item.valueText] : [];
    if (selected.length === 0) throw new Error(`维度「${dimension.label}」已评估但未选择取值`);
    for (const value of selected) {
      if (!dimension.options?.includes(value)) throw new Error(`维度「${dimension.label}」取值不在 options 内：${value}`);
    }
    return selected;
  }
  if (dimension.valueType === 'ref') {
    if (dimension.cardinality === 'multi') {
      const selected = uniqueStrings(item.multiValues.map((value) => value.trim()).filter((value) => value !== ''));
      if (selected.length === 0) throw new Error(`维度「${dimension.label}」已评估但缺少 ref id`);
      return selected;
    }
    const trimmed = item.valueText.trim();
    if (trimmed === '') throw new Error(`维度「${dimension.label}」已评估但缺少 ref id`);
    return [trimmed];
  }
  if (dimension.valueType === 'boolean') {
    if (item.valueText !== 'true' && item.valueText !== 'false') throw new Error(`维度「${dimension.label}」需要选择布尔值`);
    return [item.valueText === 'true'];
  }
  const trimmed = item.valueText.trim();
  if (trimmed === '') throw new Error(`维度「${dimension.label}」已评估但缺少数值`);
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric)) throw new Error(`维度「${dimension.label}」数值不合法：${trimmed}`);
  if (dimension.valueType === 'number' && !Number.isInteger(numeric)) throw new Error(`维度「${dimension.label}」必须为整数`);
  if (dimension.valueType === 'ratio' && (numeric < 0 || numeric > 1)) throw new Error(`维度「${dimension.label}」ratio 必须在 0–1 之间`);
  if (dimension.valueType === 'scale' && dimension.range && (numeric < dimension.range.min || numeric > dimension.range.max)) {
    throw new Error(`维度「${dimension.label}」超出范围 ${dimension.range.min}–${dimension.range.max}`);
  }
  return [numeric];
};

const validatePositionPoint = (input: {
  book: BookFile;
  chapterNo: number | null;
  offset: number | null;
  cumulative: number | null;
  label: string;
  loadedChapter: { index: number; text: string } | null;
}): void => {
  const { book, chapterNo, offset, cumulative, label, loadedChapter } = input;
  if (chapterNo === null || offset === null || cumulative === null) return;
  const chapter = factChapterMap(book).get(chapterNo);
  if (!chapter) throw new Error(`${label}指向不存在的第 ${chapterNo} 章`);
  if (offset < 0 || offset > chapter.charLength) {
    throw new Error(`${label}偏移 ${offset} 超出第 ${chapterNo} 章长度 ${chapter.charLength}`);
  }
  if (loadedChapter && loadedChapter.index === chapterNo) {
    const actual = computeCumulative({ book, chapterIndex: chapterNo, offset, chapterText: loadedChapter.text });
    if (actual !== null && actual !== cumulative) {
      throw new Error(`${label}累计坐标与公式不符：应为 ${actual}，实际 ${cumulative}`);
    }
  }
};

export const buildBookFromItems = (input: {
  book: BookFile;
  dimensions: Dimension[];
  items: ItemMap;
  annotator: string;
  defaultSourceRef: string;
  loadedChapter: { index: number; text: string } | null;
  nowDate: string;
}): BookFile => {
  const { book, dimensions, items, annotator, defaultSourceRef, loadedChapter, nowDate } = input;
  const observations: Observation[] = [];
  const evidences: Evidence[] = [];
  const usedObsIds = new Set<string>();
  const usedEvIds = new Set<string>();
  const existingObsIds = new Set(book.observations.map((entry) => entry.id));
  const existingEvIds = new Set(book.evidences.map((entry) => entry.id));
  let obsCounter = book.observations.length + 1;
  let evCounter = book.evidences.length + 1;

  const allocateObsId = (existingId: string | null): string => {
    if (existingId !== null && !usedObsIds.has(existingId)) {
      usedObsIds.add(existingId);
      return existingId;
    }
    for (;;) {
      const candidate = `obs-${String(obsCounter).padStart(4, '0')}`;
      obsCounter += 1;
      if (!usedObsIds.has(candidate) && !existingObsIds.has(candidate)) {
        usedObsIds.add(candidate);
        return candidate;
      }
    }
  };
  const allocateEvId = (existingId: string | null): string => {
    if (existingId !== null && !usedEvIds.has(existingId)) {
      usedEvIds.add(existingId);
      return existingId;
    }
    for (;;) {
      const candidate = `ev-${String(evCounter).padStart(4, '0')}`;
      evCounter += 1;
      if (!usedEvIds.has(candidate) && !existingEvIds.has(candidate)) {
        usedEvIds.add(candidate);
        return candidate;
      }
    }
  };

  const annotatorValue = annotator.trim().slice(0, 40) || 'admin';
  const sourceRefValue = defaultSourceRef.trim();

  for (const dimension of dimensions) {
    const item = items[dimension.id];
    if (!item) continue;
    const state = item.state;
    if (state === 'unset') continue;
    const positionFields =
      state === 'assessed'
        ? {
            fromChapter: item.fromChapter,
            fromChar: item.fromChar,
            fromCumulativeChar: item.fromCumulativeChar,
            toChapter: item.toChapter,
            toChar: item.toChar,
            toCumulativeChar: item.toCumulativeChar,
          }
        : {
            fromChapter: null,
            fromChar: null,
            fromCumulativeChar: null,
            toChapter: null,
            toChar: null,
            toCumulativeChar: null,
          };
    if (state === 'assessed') {
      const fromAny =
        positionFields.fromChapter !== null || positionFields.fromChar !== null || positionFields.fromCumulativeChar !== null;
      const toAny = positionFields.toChapter !== null || positionFields.toChar !== null || positionFields.toCumulativeChar !== null;
      if (fromAny && (positionFields.fromChapter === null || positionFields.fromChar === null || positionFields.fromCumulativeChar === null)) {
        throw new Error(`维度「${dimension.label}」起点位置字段必须成组填写`);
      }
      if (toAny && (positionFields.toChapter === null || positionFields.toChar === null || positionFields.toCumulativeChar === null)) {
        throw new Error(`维度「${dimension.label}」终点位置字段必须成组填写`);
      }
      if (toAny && !fromAny) throw new Error(`维度「${dimension.label}」区间观测必须同时填写起点与终点`);
      if (dimension.valueType === 'position' && !fromAny) {
        throw new Error(`位置型维度「${dimension.label}」需要先在左侧选中文本并点击定位`);
      }
      validatePositionPoint({
        book,
        chapterNo: positionFields.fromChapter,
        offset: positionFields.fromChar,
        cumulative: positionFields.fromCumulativeChar,
        label: `维度「${dimension.label}」起点`,
        loadedChapter,
      });
      if (toAny) {
        validatePositionPoint({
          book,
          chapterNo: positionFields.toChapter,
          offset: positionFields.toChar,
          cumulative: positionFields.toCumulativeChar,
          label: `维度「${dimension.label}」终点`,
          loadedChapter,
        });
      }
    }

    for (const evidence of item.evidences) {
      validateDraftEvidence({ book, evidence });
    }

    const values = valueListOf(item, dimension);
    const isMultiAssessed =
      dimension.cardinality === 'multi' && state === 'assessed' && dimension.valueType !== 'position';
    const observationIdByValue = new Map<string, string>();
    const observationIds: string[] = [];
    values.forEach((value, index) => {
      const preservedId =
        isMultiAssessed && typeof value === 'string'
          ? item.observationIdsByValue[value] ?? null
          : index === 0
            ? item.existingObservationId
            : null;
      const observationId = allocateObsId(preservedId);
      observationIds.push(observationId);
      if (isMultiAssessed && typeof value === 'string' && !observationIdByValue.has(value)) {
        observationIdByValue.set(value, observationId);
      }
      observations.push({
        id: observationId,
        dimensionId: dimension.id,
        ...positionFields,
        value,
        state,
        note: item.note.trim() === '' ? null : item.note.trim(),
        confidence: item.confidence,
        annotator: annotatorValue,
        annotatedAt: nowDate,
      });
    });
    const defaultObservationId = observationIds[0];
    if (defaultObservationId !== undefined) {
      for (const evidence of item.evidences) {
        let observationId = defaultObservationId;
        if (isMultiAssessed && evidence.ownerValue !== null) {
          const matched = observationIdByValue.get(evidence.ownerValue);
          if (matched === undefined) continue;
          observationId = matched;
        }
        evidences.push({
          id: allocateEvId(evidence.existingId),
          observationId,
          quoteText: evidence.quoteText,
          locatorChapter: evidence.locatorChapter,
          locatorCharStart: evidence.locatorCharStart,
          locatorCharEnd: evidence.locatorCharEnd,
          chapterSha256: evidence.chapterSha256,
          sourceRef: evidence.sourceRef.trim() || sourceRefValue,
          quoteKind: evidence.quoteKind,
          notes: evidence.notes,
        });
      }
    }
  }

  const quoteTotal = evidences.reduce((sum, evidence) => sum + evidence.quoteText.length, 0);
  if (quoteTotal > 3000) {
    throw new Error(`单本引文累计 ${quoteTotal} 字超过 3000 字上限`);
  }
  const bodyChars = book.novelSource?.sampledCharCount ?? book.chapters.reduce((sum, chapter) => sum + chapter.charCount, 0);
  if (bodyChars > 0 && quoteTotal / bodyChars > 0.03) {
    throw new Error(`单本引文累计占正文 ${((quoteTotal / bodyChars) * 100).toFixed(2)}% 超过 3% 上限`);
  }

  return { ...book, observations, evidences };
};
