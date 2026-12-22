import assert from 'node:assert/strict';
import test from 'node:test';
import type { BookFile, Dimension } from '@webnovel/schema';
import type { DraftObservationItem } from '../api.ts';
import {
  applyDraftToItems,
  buildBookFromItems,
  itemsFromBook,
  type DimensionItem,
  type ItemMap,
} from './model.ts';

const SHA = 'a'.repeat(64);
const CHAPTER_LENGTH = 4000;

const enumMultiDimension: Dimension = {
  id: 'openingSceneType',
  label: '开篇场景类型',
  layer: 'form',
  valueType: 'enum',
  cardinality: 'multi',
  options: ['action', 'atmosphere', 'vision'],
  optionLabels: { action: '动作', atmosphere: '氛围', vision: '画面' },
  range: null,
  refTable: null,
  source: '测试',
  isCounterExample: false,
  notes: null,
  reviewGuide: null,
};

const refMultiDimension = (id: string, label: string, refTable: 'motif' | 'paradigm'): Dimension => ({
  id,
  label,
  layer: 'plot',
  valueType: 'ref',
  cardinality: 'multi',
  options: null,
  optionLabels: null,
  range: null,
  refTable,
  source: '测试',
  isCounterExample: false,
  notes: null,
  reviewGuide: null,
});

const singleRefDimension: Dimension = {
  id: 'singleRef',
  label: '单值引用',
  layer: 'plot',
  valueType: 'ref',
  cardinality: 'single',
  options: null,
  optionLabels: null,
  range: null,
  refTable: 'motif',
  source: '测试',
  isCounterExample: false,
  notes: null,
  reviewGuide: null,
};

const openingTriggerDimension = refMultiDimension('openingTrigger', '开篇触发机制', 'motif');
const openingEventDimension = refMultiDimension('openingEvent', '开篇核心事件', 'motif');
const paradigmMembershipDimension = refMultiDimension('paradigmMembership', '范式归属', 'paradigm');

const baseBook = (): BookFile => ({
  book: {
    id: 'model-test-book',
    title: '临时多值测试',
    altTitles: [],
    platformId: 'qidian',
    platformBookId: '',
    platformCategory: ['玄幻'],
    platformTags: [],
    status: 'serializing',
    genderChannel: 'male',
    wordCount: null,
    publishStartYear: null,
    synopsis: null,
    importanceTier: 'untiered',
    includedReason: ['模型自测'],
    sourceKind: 'manual',
    sourceUrl: null,
    createdAt: '2026-12-14',
    updatedAt: '2026-12-14',
    notes: null,
  },
  authors: [],
  novelSource: null,
  chapters: [
    {
      index: 1,
      title: '第一章',
      charCount: CHAPTER_LENGTH,
      charLength: CHAPTER_LENGTH,
      cumulativeCharCount: CHAPTER_LENGTH,
      sha256: SHA,
      fileName: '01.txt',
      droppedLines: 0,
      metrics: null,
    },
  ],
  observations: [],
  evidences: [],
  metrics: [],
});

const observation = (
  over: Partial<BookFile['observations'][number]> & Pick<BookFile['observations'][number], 'id' | 'dimensionId' | 'value'>,
): BookFile['observations'][number] => ({
  fromChapter: 1,
  fromChar: 0,
  fromCumulativeChar: 0,
  toChapter: null,
  toChar: null,
  toCumulativeChar: null,
  state: 'assessed',
  note: '共享说明',
  confidence: 'medium',
  annotator: 'tester',
  annotatedAt: '2026-12-14',
  ...over,
});

const evidence = (
  id: string,
  observationId: string,
  quoteText: string,
  locatorCharStart: number,
): BookFile['evidences'][number] => ({
  id,
  observationId,
  quoteText,
  locatorChapter: 1,
  locatorCharStart,
  locatorCharEnd: locatorCharStart + quoteText.length,
  chapterSha256: SHA,
  sourceRef: '《临时多值测试》 · 第 1 章',
  quoteKind: 'evidence',
  notes: null,
});

const draftEvidence = (
  quoteText: string,
  locatorCharStart: number,
): DraftObservationItem['evidences'][number] => ({
  quoteText,
  locatorChapter: 1,
  locatorCharStart,
  locatorCharEnd: locatorCharStart + quoteText.length,
  chapterSha256: SHA,
  sourceRef: '《临时多值测试》 · 第 1 章',
  quoteKind: 'evidence',
  notes: null,
});

const draftObservation = (
  over: Partial<DraftObservationItem> & Pick<DraftObservationItem, 'dimensionId' | 'value'>,
): DraftObservationItem => ({
  state: 'assessed',
  fromChapter: 1,
  fromChar: 0,
  fromCumulativeChar: 0,
  toChapter: null,
  toChar: null,
  toCumulativeChar: null,
  note: '共享说明',
  confidence: 'medium',
  annotatedAt: '2026-12-15',
  evidences: [],
  ...over,
});

const requireItem = (items: ItemMap, dimensionId: string): DimensionItem => {
  const item = items[dimensionId];
  if (!item) throw new Error(`missing item: ${dimensionId}`);
  return item;
};

const saveInput = (book: BookFile, dimensions: Dimension[], items: ItemMap) => ({
  book,
  dimensions,
  items,
  annotator: 'draft:tester',
  defaultSourceRef: '《临时多值测试》 · 第 1 章',
  loadedChapter: null,
  nowDate: '2026-12-15',
});

test('草稿接受：multi enum 与 multi ref 多观测聚合、证据去重并保存为多条观测', () => {
  const dimensions = [
    enumMultiDimension,
    openingTriggerDimension,
    openingEventDimension,
    paradigmMembershipDimension,
  ];
  const book = baseBook();
  const draftObservations: DraftObservationItem[] = [
    draftObservation({
      dimensionId: 'openingSceneType',
      value: 'action',
      note: '场景统一说明',
      confidence: 'medium',
      evidences: [draftEvidence('动作引文', 0)],
    }),
    draftObservation({
      dimensionId: 'openingSceneType',
      value: 'atmosphere',
      fromChapter: null,
      fromChar: null,
      fromCumulativeChar: null,
      note: '第二条说明',
      confidence: 'low',
      evidences: [draftEvidence('氛围引文', 10)],
    }),
    draftObservation({
      dimensionId: 'openingSceneType',
      value: 'action',
      evidences: [draftEvidence('动作引文', 0)],
    }),
    draftObservation({
      dimensionId: 'openingTrigger',
      value: 'triggerA',
      note: '触发统一说明',
      confidence: 'low',
      evidences: [draftEvidence('触发甲', 20)],
    }),
    draftObservation({
      dimensionId: 'openingTrigger',
      value: 'triggerB',
      note: '第二条触发说明',
      confidence: 'high',
      evidences: [draftEvidence('触发乙', 30)],
    }),
    draftObservation({
      dimensionId: 'openingEvent',
      value: 'eventA',
      evidences: [draftEvidence('事件甲', 40)],
    }),
    draftObservation({
      dimensionId: 'openingEvent',
      value: 'eventB',
      evidences: [draftEvidence('事件乙', 50)],
    }),
    draftObservation({
      dimensionId: 'openingEvent',
      value: 'eventA',
      evidences: [draftEvidence('事件甲', 40)],
    }),
    draftObservation({
      dimensionId: 'paradigmMembership',
      value: 'paradigmA',
      evidences: [draftEvidence('范式甲', 60)],
    }),
    draftObservation({
      dimensionId: 'paradigmMembership',
      value: 'paradigmB',
      evidences: [draftEvidence('范式乙', 70)],
    }),
  ];

  const items = applyDraftToItems({
    current: itemsFromBook(book, dimensions),
    book,
    dimensions,
    draftObservations,
  });
  const scene = requireItem(items, 'openingSceneType');
  assert.equal(scene.state, 'assessed');
  assert.equal(scene.valueText, '');
  assert.deepEqual(scene.multiValues, ['action', 'atmosphere']);
  assert.equal(scene.fromChapter, 1);
  assert.equal(scene.fromChar, 0);
  assert.equal(scene.fromCumulativeChar, 0);
  assert.equal(scene.note, '场景统一说明');
  assert.equal(scene.confidence, 'medium');
  assert.deepEqual(
    scene.evidences.map((entry) => [entry.quoteText, entry.ownerValue]),
    [
      ['动作引文', 'action'],
      ['氛围引文', 'atmosphere'],
    ],
  );
  assert.equal(scene.existingObservationId, null);

  const trigger = requireItem(items, 'openingTrigger');
  assert.deepEqual(trigger.multiValues, ['triggerA', 'triggerB']);
  assert.equal(trigger.note, '触发统一说明');
  assert.equal(trigger.confidence, 'low');
  assert.deepEqual(
    trigger.evidences.map((entry) => [entry.quoteText, entry.ownerValue]),
    [
      ['触发甲', 'triggerA'],
      ['触发乙', 'triggerB'],
    ],
  );

  const event = requireItem(items, 'openingEvent');
  assert.deepEqual(event.multiValues, ['eventA', 'eventB']);
  assert.deepEqual(
    event.evidences.map((entry) => [entry.quoteText, entry.ownerValue]),
    [
      ['事件甲', 'eventA'],
      ['事件乙', 'eventB'],
    ],
  );

  const paradigm = requireItem(items, 'paradigmMembership');
  assert.deepEqual(paradigm.multiValues, ['paradigmA', 'paradigmB']);
  assert.equal(paradigm.evidences.length, 2);

  const saved = buildBookFromItems(saveInput(book, dimensions, items));
  const valuesOf = (dimensionId: string) =>
    saved.observations.filter((entry) => entry.dimensionId === dimensionId).map((entry) => entry.value);
  assert.deepEqual(valuesOf('openingSceneType'), ['action', 'atmosphere']);
  assert.deepEqual(valuesOf('openingTrigger'), ['triggerA', 'triggerB']);
  assert.deepEqual(valuesOf('openingEvent'), ['eventA', 'eventB']);
  assert.deepEqual(valuesOf('paradigmMembership'), ['paradigmA', 'paradigmB']);
  assert.equal(saved.observations.length, 8);
  assert.equal(saved.evidences.length, 8);
  assert.equal(new Set(saved.observations.map((entry) => entry.id)).size, 8);
  assert.equal(new Set(saved.evidences.map((entry) => entry.id)).size, 8);

  const observationIdOf = (dimensionId: string, value: string | number | boolean | null) =>
    saved.observations.find((entry) => entry.dimensionId === dimensionId && entry.value === value)?.id;
  const evidenceTextsOf = (observationId: string | undefined) =>
    saved.evidences.filter((entry) => entry.observationId === observationId).map((entry) => entry.quoteText);

  assert.deepEqual(evidenceTextsOf(observationIdOf('openingSceneType', 'action')), ['动作引文']);
  assert.deepEqual(evidenceTextsOf(observationIdOf('openingSceneType', 'atmosphere')), ['氛围引文']);
  assert.deepEqual(evidenceTextsOf(observationIdOf('openingTrigger', 'triggerA')), ['触发甲']);
  assert.deepEqual(evidenceTextsOf(observationIdOf('openingTrigger', 'triggerB')), ['触发乙']);
  assert.deepEqual(evidenceTextsOf(observationIdOf('openingEvent', 'eventA')), ['事件甲']);
  assert.deepEqual(evidenceTextsOf(observationIdOf('openingEvent', 'eventB')), ['事件乙']);
  assert.deepEqual(evidenceTextsOf(observationIdOf('paradigmMembership', 'paradigmA')), ['范式甲']);
  assert.deepEqual(evidenceTextsOf(observationIdOf('paradigmMembership', 'paradigmB')), ['范式乙']);

  for (const entry of saved.observations.filter((obs) => obs.dimensionId === 'openingSceneType')) {
    assert.equal(entry.fromChapter, 1);
    assert.equal(entry.fromChar, 0);
    assert.equal(entry.fromCumulativeChar, 0);
    assert.equal(entry.note, '场景统一说明');
    assert.equal(entry.confidence, 'medium');
  }
  for (const entry of saved.observations.filter((obs) => obs.dimensionId === 'openingTrigger')) {
    assert.equal(entry.note, '触发统一说明');
    assert.equal(entry.confidence, 'low');
  }
});

test('既有书加载再保存：保留 multi 值与既有观测/证据归属，新增值不碰撞', () => {
  const dimensions = [enumMultiDimension, openingTriggerDimension, paradigmMembershipDimension, singleRefDimension];
  const book = baseBook();
  book.observations = [
    observation({ id: 'obs-0001', dimensionId: 'openingSceneType', value: 'action', note: '场景说明' }),
    observation({ id: 'obs-0003', dimensionId: 'openingSceneType', value: 'atmosphere', note: '场景说明' }),
    observation({
      id: 'obs-0004',
      dimensionId: 'openingTrigger',
      value: 'triggerA',
      fromChar: 5,
      fromCumulativeChar: 5,
      note: '触发说明',
      confidence: 'low',
    }),
    observation({
      id: 'obs-0006',
      dimensionId: 'openingTrigger',
      value: 'triggerB',
      fromChar: 5,
      fromCumulativeChar: 5,
      note: '触发说明',
      confidence: 'low',
    }),
    observation({ id: 'obs-0007', dimensionId: 'paradigmMembership', value: 'paradigmA' }),
    observation({ id: 'obs-0008', dimensionId: 'singleRef', value: 'motifX' }),
  ];
  book.evidences = [
    evidence('ev-0001', 'obs-0001', '甲引文', 0),
    evidence('ev-0003', 'obs-0003', '乙引文', 10),
    evidence('ev-0004', 'obs-0004', '丙引文', 20),
    evidence('ev-0006', 'obs-0006', '丁引文', 30),
    evidence('ev-0007', 'obs-0007', '戊引文', 40),
    evidence('ev-0008', 'obs-0008', '己引文', 50),
  ];

  const items = itemsFromBook(book, dimensions);
  const scene = requireItem(items, 'openingSceneType');
  assert.deepEqual(scene.multiValues, ['action', 'atmosphere']);
  assert.deepEqual(scene.observationIdsByValue, { action: 'obs-0001', atmosphere: 'obs-0003' });
  assert.equal(scene.existingObservationId, 'obs-0001');
  assert.deepEqual(
    scene.evidences.map((entry) => [entry.existingId, entry.ownerValue, entry.quoteText]),
    [
      ['ev-0001', 'action', '甲引文'],
      ['ev-0003', 'atmosphere', '乙引文'],
    ],
  );

  const trigger = requireItem(items, 'openingTrigger');
  assert.deepEqual(trigger.multiValues, ['triggerA', 'triggerB']);
  assert.deepEqual(trigger.observationIdsByValue, { triggerA: 'obs-0004', triggerB: 'obs-0006' });
  assert.equal(trigger.note, '触发说明');
  assert.equal(trigger.confidence, 'low');

  const single = requireItem(items, 'singleRef');
  assert.equal(single.valueText, 'motifX');
  assert.deepEqual(single.multiValues, []);
  assert.equal(single.existingObservationId, 'obs-0008');

  const unchanged = buildBookFromItems(saveInput(book, dimensions, items));
  assert.deepEqual(
    unchanged.observations.map((entry) => [entry.id, entry.dimensionId, entry.value]),
    book.observations.map((entry) => [entry.id, entry.dimensionId, entry.value]),
  );
  assert.deepEqual(
    unchanged.evidences.map((entry) => [entry.id, entry.observationId, entry.quoteText]),
    book.evidences.map((entry) => [entry.id, entry.observationId, entry.quoteText]),
  );

  const itemsWithNewValues: ItemMap = {
    ...items,
    openingSceneType: { ...scene, multiValues: [...scene.multiValues, 'vision'] },
    openingTrigger: { ...trigger, multiValues: [...trigger.multiValues, 'triggerC'] },
  };
  const added = buildBookFromItems(saveInput(book, dimensions, itemsWithNewValues));
  const observationIdOf = (dimensionId: string, value: string | number | boolean | null) =>
    added.observations.find((entry) => entry.dimensionId === dimensionId && entry.value === value)?.id;
  assert.equal(observationIdOf('openingSceneType', 'action'), 'obs-0001');
  assert.equal(observationIdOf('openingSceneType', 'atmosphere'), 'obs-0003');
  assert.equal(observationIdOf('openingTrigger', 'triggerA'), 'obs-0004');
  assert.equal(observationIdOf('openingTrigger', 'triggerB'), 'obs-0006');
  assert.equal(observationIdOf('paradigmMembership', 'paradigmA'), 'obs-0007');
  assert.equal(observationIdOf('singleRef', 'motifX'), 'obs-0008');

  const existingIds = new Set(book.observations.map((entry) => entry.id));
  const newSceneId = observationIdOf('openingSceneType', 'vision');
  const newTriggerId = observationIdOf('openingTrigger', 'triggerC');
  assert.ok(newSceneId && newTriggerId);
  assert.equal(newSceneId.startsWith('obs-'), true);
  assert.equal(newTriggerId.startsWith('obs-'), true);
  assert.equal(existingIds.has(newSceneId), false);
  assert.equal(existingIds.has(newTriggerId), false);
  assert.notEqual(newSceneId, newTriggerId);
  assert.equal(new Set(added.observations.map((entry) => entry.id)).size, added.observations.length);

  const addedEvidences = added.evidences.map((entry) => [entry.id, entry.observationId, entry.quoteText]);
  assert.equal(addedEvidences.some(([id]) => id === 'ev-0003'), true);
  assert.equal(added.evidences.find((entry) => entry.id === 'ev-0003')?.observationId, 'obs-0003');
});

test('取消 multi 值后其观测与证据不残留', () => {
  const dimensions = [enumMultiDimension, openingTriggerDimension, paradigmMembershipDimension];
  const book = baseBook();
  book.observations = [
    observation({ id: 'obs-0001', dimensionId: 'openingSceneType', value: 'action' }),
    observation({ id: 'obs-0003', dimensionId: 'openingSceneType', value: 'atmosphere' }),
    observation({ id: 'obs-0004', dimensionId: 'openingTrigger', value: 'triggerA' }),
    observation({ id: 'obs-0006', dimensionId: 'openingTrigger', value: 'triggerB' }),
    observation({ id: 'obs-0007', dimensionId: 'paradigmMembership', value: 'paradigmA' }),
  ];
  book.evidences = [
    evidence('ev-0001', 'obs-0001', '甲引文', 0),
    evidence('ev-0003', 'obs-0003', '乙引文', 10),
    evidence('ev-0004', 'obs-0004', '丙引文', 20),
    evidence('ev-0006', 'obs-0006', '丁引文', 30),
    evidence('ev-0007', 'obs-0007', '戊引文', 40),
  ];

  const items = itemsFromBook(book, dimensions);
  const scene = requireItem(items, 'openingSceneType');
  const trigger = requireItem(items, 'openingTrigger');
  const paradigm = requireItem(items, 'paradigmMembership');
  const edited: ItemMap = {
    ...items,
    openingSceneType: { ...scene, multiValues: ['action'] },
    openingTrigger: { ...trigger, multiValues: ['triggerA'] },
    paradigmMembership: { ...paradigm, state: 'unset', multiValues: [] },
  };
  const saved = buildBookFromItems(saveInput(book, dimensions, edited));
  assert.deepEqual(
    saved.observations.map((entry) => [entry.id, entry.dimensionId, entry.value]),
    [
      ['obs-0001', 'openingSceneType', 'action'],
      ['obs-0004', 'openingTrigger', 'triggerA'],
    ],
  );
  assert.deepEqual(
    saved.evidences.map((entry) => [entry.id, entry.observationId, entry.quoteText]),
    [
      ['ev-0001', 'obs-0001', '甲引文'],
      ['ev-0004', 'obs-0004', '丙引文'],
    ],
  );
});

test('single 维度沿用原行为，含 absent/na 与 single ref', () => {
  const dimensions = [singleRefDimension];
  const book = baseBook();
  book.observations = [observation({ id: 'obs-0001', dimensionId: 'singleRef', value: null, state: 'na', note: null })];
  book.evidences = [evidence('ev-0001', 'obs-0001', '无结果引文', 0)];

  const items = itemsFromBook(book, dimensions);
  const single = requireItem(items, 'singleRef');
  assert.equal(single.state, 'na');
  assert.equal(single.valueText, '');
  assert.deepEqual(single.multiValues, []);
  assert.equal(single.existingObservationId, 'obs-0001');

  const saved = buildBookFromItems(saveInput(book, dimensions, items));
  assert.equal(saved.observations.length, 1);
  assert.equal(saved.observations[0]?.id, 'obs-0001');
  assert.equal(saved.observations[0]?.state, 'na');
  assert.equal(saved.observations[0]?.value, null);
  assert.deepEqual(
    saved.evidences.map((entry) => [entry.id, entry.observationId, entry.quoteText]),
    [['ev-0001', 'obs-0001', '无结果引文']],
  );

  const assessed = {
    ...single,
    state: 'assessed' as const,
    valueText: 'motifX',
    evidences: [],
  };
  const savedAssessed = buildBookFromItems(saveInput(book, dimensions, { singleRef: assessed }));
  assert.equal(savedAssessed.observations.length, 1);
  assert.equal(savedAssessed.observations[0]?.id, 'obs-0001');
  assert.equal(savedAssessed.observations[0]?.value, 'motifX');
  assert.equal(savedAssessed.evidences.length, 0);
});
