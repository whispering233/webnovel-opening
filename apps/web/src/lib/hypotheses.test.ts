/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import type { BookFile, Platform } from '@webnovel/schema';
import {
  HYPOTHESIS_DIMENSIONS,
  completedWithinCumulative,
  computeHypotheses,
  firstOccurrences,
} from './hypotheses.ts';

const makeChapter = (index: number, cumulativeCharCount: number) => ({ index, cumulativeCharCount });

const makeBook = (input: {
  id: string;
  platformId: string;
  values: Array<number | null>;
  states?: string[];
  fromChars?: number[];
  chapterCount?: number;
}): BookFile => {
  const chapterCount = input.chapterCount ?? 3;
  const chapters = [0, 1, 2].slice(0, chapterCount).map((offset) => makeChapter(offset + 1, [3000, 6000, 9000][offset] ?? 0));
  const observations = HYPOTHESIS_DIMENSIONS.map((dimensionId, index) => {
    const state = input.states?.[index] ?? (input.values[index] === null ? 'absent' : 'assessed');
    return {
      id: `${input.id}-${dimensionId}`,
      bookId: input.id,
      dimensionId,
      state,
      value: null,
      fromChapter: 1,
      fromChar: input.fromChars?.[index] ?? 100,
      toChapter: null,
      toChar: null,
      fromCumulativeChar: state === 'assessed' ? (input.values[index] ?? null) : null,
      toCumulativeChar: null,
      note: null,
      confidence: 'high',
      annotator: 'tester',
      annotatedAt: '2026-12-15',
    };
  });
  return {
    book: { id: input.id, title: input.id, platformId: input.platformId },
    chapters,
    observations,
  } as unknown as BookFile;
};

const platforms = [
  { id: 'qidian', chargeModel: 'paid' },
  { id: 'fanqie', chargeModel: 'free' },
  { id: 'jjwxc', chargeModel: 'mixed' },
] as unknown as Platform[];

test('H1：四项首现均不超过第 3 章末累计字数才命中', () => {
  const hit = makeBook({ id: 'hit', platformId: 'qidian', values: [1000, 2000, 3000, 4000] });
  const miss = makeBook({ id: 'miss', platformId: 'fanqie', values: [1000, 2000, 3000, 9500] });
  const report = computeHypotheses({ books: [hit, miss], platforms });
  assert.deepEqual(report.h1, { hits: 1, total: 2, rate: 0.5 });
});

test('H1：缺少第 3 章按未命中处理', () => {
  const book = makeBook({ id: 'short', platformId: 'qidian', values: [100, 200, 300, 400], chapterCount: 2 });
  const report = computeHypotheses({ books: [book], platforms });
  assert.deepEqual(report.h1, { hits: 0, total: 1, rate: 0 });
});

test('H2：1000 字阈值与 300/1000/3000 敏感性', () => {
  const hit = makeBook({ id: 'hit', platformId: 'qidian', values: [300, 500, 800, 1000] });
  const miss = makeBook({ id: 'miss', platformId: 'fanqie', values: [300, 500, 800, 1001] });
  const report = computeHypotheses({ books: [hit, miss], platforms });
  assert.equal(report.h2.threshold, 1000);
  assert.equal(report.h2.hits, 1);
  assert.equal(report.h2.total, 2);
  assert.equal(report.h2.rate, 0.5);
  assert.deepEqual(report.h2.sensitivity, [
    { threshold: 300, hits: 0, rate: 0 },
    { threshold: 1000, hits: 1, rate: 0.5 },
    { threshold: 3000, hits: 2, rate: 1 },
  ]);
});

test('H2：使用累计坐标，不读取 fromChar', () => {
  const book = makeBook({
    id: 'cumulative',
    platformId: 'qidian',
    values: [100, 200, 300, 400],
    fromChars: [50000, 50000, 50000, 50000],
  });
  assert.deepEqual(firstOccurrences(book), {
    coreSettingFirst: 100,
    goldenFingerFirst: 200,
    strongConflictFirst: 300,
    firstPayoffLoop: 400,
  });
  assert.equal(completedWithinCumulative(book, 400), true);
});

test('H2：absent、na 与缺观测都算未完成', () => {
  const absent = makeBook({ id: 'absent', platformId: 'qidian', values: [100, 200, null, 400], states: ['assessed', 'assessed', 'absent', 'assessed'] });
  const na = makeBook({ id: 'na', platformId: 'qidian', values: [100, 200, 300, 400], states: ['assessed', 'assessed', 'assessed', 'na'] });
  const missing = makeBook({ id: 'missing', platformId: 'qidian', values: [100, 200, 300, 400] });
  missing.observations.splice(3, 1);
  assert.equal(completedWithinCumulative(absent, 1000), false);
  assert.equal(completedWithinCumulative(na, 1000), false);
  assert.equal(completedWithinCumulative(missing, 1000), false);
});

test('H3：按平台 chargeModel 分组计算差异并排除 mixed 平台', () => {
  const paidHit = makeBook({ id: 'paid-hit', platformId: 'qidian', values: [100, 200, 300, 400] });
  const paidMiss = makeBook({ id: 'paid-miss', platformId: 'qidian', values: [100, 200, 300, 2000] });
  const freeHitA = makeBook({ id: 'free-a', platformId: 'fanqie', values: [100, 200, 300, 400] });
  const freeHitB = makeBook({ id: 'free-b', platformId: 'fanqie', values: [100, 200, 300, 900] });
  const mixedBook = makeBook({ id: 'mixed', platformId: 'jjwxc', values: [100, 200, 300, 400] });
  const report = computeHypotheses({ books: [paidHit, paidMiss, freeHitA, freeHitB, mixedBook], platforms });
  assert.equal(report.h3.threshold, 1000);
  assert.deepEqual(report.h3.groups.paid, { hits: 1, total: 2, rate: 0.5 });
  assert.deepEqual(report.h3.groups.free, { hits: 2, total: 2, rate: 1 });
  assert.equal(report.h3.difference, 0.5);
  assert.equal(report.h3.excluded, 1);
});

test('H3：任一组为空时差异为 null', () => {
  const paidOnly = makeBook({ id: 'paid-only', platformId: 'qidian', values: [100, 200, 300, 400] });
  const report = computeHypotheses({ books: [paidOnly], platforms });
  assert.deepEqual(report.h3.groups.free, { hits: 0, total: 0, rate: null });
  assert.equal(report.h3.difference, null);
  assert.equal(report.h3.excluded, 0);
});
