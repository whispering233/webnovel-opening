/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Dimension, Observation } from '@webnovel/schema';
import { formatObservation } from './observation.ts';

const lookups = { paradigms: new Map<string, string>(), motifs: new Map<string, string>() };
const positionDimension = { id: 'coreSettingFirst', valueType: 'position', label: '核心设定首现' } as unknown as Dimension;

const makeObservation = (overrides: Partial<Observation>): Observation =>
  ({
    id: 'obs-1',
    bookId: 'book-1',
    dimensionId: 'coreSettingFirst',
    state: 'assessed',
    value: null,
    fromChapter: 1,
    fromChar: 100,
    toChapter: null,
    toChar: null,
    fromCumulativeChar: 1000,
    toCumulativeChar: null,
    note: null,
    confidence: 'high',
    annotator: 'tester',
    annotatedAt: '2026-12-15',
    ...overrides,
  }) as unknown as Observation;

test('position：区间展示累计坐标与文件偏移', () => {
  const observation = makeObservation({ fromChapter: 2, fromChar: 120, toChar: 200, fromCumulativeChar: 3200, toCumulativeChar: 3280 });
  const formatted = formatObservation(observation, positionDimension, lookups);
  assert.equal(formatted.primary, '第2章');
  assert.equal(formatted.secondary, '累计 3,200–3,280 字');
  assert.equal(formatted.sortValue, 3200);
  assert.equal(formatted.title, '第2章 · 文件偏移 120–200 · 累计 3,200–3,280 字');
});

test('position：单点只展示起点且不把 fromChar 当累计字数', () => {
  const observation = makeObservation({ fromChapter: 3, fromChar: 120, fromCumulativeChar: 3200 });
  const formatted = formatObservation(observation, positionDimension, lookups);
  assert.equal(formatted.secondary, '累计 3,200 字');
  assert.equal(formatted.sortValue, 3200);
  assert.equal(formatted.title, '第3章 · 文件偏移 120 · 累计 3,200 字');
  assert.equal(formatted.title.includes('累计 120'), false);
});

test('position：缺少累计坐标时不做 fromChar 回退', () => {
  const observation = makeObservation({ fromChapter: 1, fromChar: 999, fromCumulativeChar: null, toCumulativeChar: null });
  const formatted = formatObservation(observation, positionDimension, lookups);
  assert.equal(formatted.secondary, null);
  assert.equal(formatted.sortValue, null);
  assert.equal(formatted.title, '第1章 · 文件偏移 999 · 累计 — 字');
});
