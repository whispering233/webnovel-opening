import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RANKS_SELECTION_KEY,
  clearRankSelection,
  isCollectibleRankBoard,
  isValidRankPeriod,
  periodicTypeOfBoard,
  readRankSelection,
  resolveBoardSelectionPeriod,
  writeRankSelection,
  type SelectionStorage,
} from './rank-selection.ts';
import { boardOptionLabel, isoWeekToDateKey, periodTypeLabel } from './rank-display.ts';

const NOW = '2026-12-15T00:00:00Z';

const makeStorage = (initial: Record<string, string> = {}): SelectionStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
};

test('榜单选择：month/day/week/null 偏好可读写并恢复', () => {
  const storage = makeStorage();
  writeRankSelection(storage, { boardId: 'qidian-monthly-ticket', period: '2026-10' }, NOW);
  assert.deepEqual(readRankSelection(storage, NOW), { boardId: 'qidian-monthly-ticket', period: '2026-10' });
  writeRankSelection(storage, { boardId: 'qidian-day-test', period: '2026-12-14' }, NOW);
  assert.deepEqual(readRankSelection(storage, NOW), { boardId: 'qidian-day-test', period: '2026-12-14' });
  writeRankSelection(storage, { boardId: 'qidian-new-book', period: '2026-W50' }, NOW);
  assert.deepEqual(readRankSelection(storage, NOW), { boardId: 'qidian-new-book', period: '2026-W50' });
  writeRankSelection(storage, { boardId: 'fanqie-reading', period: null }, NOW);
  assert.deepEqual(readRankSelection(storage, NOW), { boardId: 'fanqie-reading', period: null });
  clearRankSelection(storage);
  assert.equal(readRankSelection(storage, NOW), null);
});

test('榜单能力：collectible 只控制采集入口，周期榜均保留期号；滚动/无周期固定 null', () => {
  const monthly = { id: 'qidian-monthly-ticket', periodType: 'month', collectible: true };
  const nonCollectibleMonth = { id: 'faloo-monthly-clicks', periodType: 'month', collectible: false };
  const week = { id: 'qidian-new-book', periodType: 'week', collectible: false };
  const day = { id: 'qidian-day-test', periodType: 'day', collectible: false };
  const rolling = { id: 'fanqie-reading', periodType: 'rolling', collectible: false };
  assert.equal(isCollectibleRankBoard(monthly), true);
  assert.equal(isCollectibleRankBoard(nonCollectibleMonth), false);
  assert.equal(periodicTypeOfBoard(monthly), 'month');
  assert.equal(periodicTypeOfBoard(rolling), null);
  assert.equal(
    resolveBoardSelectionPeriod({ board: monthly, requestedPeriod: '2026-10', latestPeriod: '2026-11', nowIso: NOW }),
    '2026-10',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: monthly, requestedPeriod: null, latestPeriod: '2026-11', nowIso: NOW }),
    '2026-11',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: monthly, requestedPeriod: '2026-12', latestPeriod: null, nowIso: NOW }),
    '2026-11',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: nonCollectibleMonth, requestedPeriod: '2026-10', latestPeriod: '2026-11', nowIso: NOW }),
    '2026-10',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: nonCollectibleMonth, requestedPeriod: null, latestPeriod: null, nowIso: NOW }),
    '2026-11',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: week, requestedPeriod: '2026-W51', latestPeriod: null, nowIso: NOW }),
    '2026-W50',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: week, requestedPeriod: '2025-W53', latestPeriod: null, nowIso: NOW }),
    '2026-W50',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: day, requestedPeriod: '2026-12-14', latestPeriod: null, nowIso: NOW }),
    '2026-12-14',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: day, requestedPeriod: '2026-12-15', latestPeriod: null, nowIso: NOW }),
    '2026-12-14',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: rolling, requestedPeriod: '2026-12-15', latestPeriod: '2026-12-15', nowIso: NOW }),
    null,
  );
  assert.equal(resolveBoardSelectionPeriod({ board: undefined, requestedPeriod: '2026-10', latestPeriod: null, nowIso: NOW }), null);
});

test('榜单周期：month/day/week 格式、上限与 Asia/Shanghai 边界', () => {
  assert.equal(isValidRankPeriod('month', '2026-11', NOW), true);
  assert.equal(isValidRankPeriod('month', '2026-12', NOW), false);
  assert.equal(isValidRankPeriod('month', '2026-13', NOW), false);
  assert.equal(isValidRankPeriod('day', '2026-12-14', NOW), true);
  assert.equal(isValidRankPeriod('day', '2026-12-15', NOW), false);
  assert.equal(isValidRankPeriod('day', '2026-02-30', NOW), false);
  assert.equal(isValidRankPeriod('week', '2026-W50', NOW), true);
  assert.equal(isValidRankPeriod('week', '2025-W53', NOW), false);
  const shanghaiNextDay = '2026-12-15T16:30:00Z';
  assert.equal(isValidRankPeriod('day', '2026-12-15', shanghaiNextDay), true);
  assert.equal(isValidRankPeriod('day', '2026-12-16', shanghaiNextDay), false);
  assert.equal(isoWeekToDateKey('2026-W50'), '2026-12-07');
});

test('榜单显示：周期标签与平台榜单名', () => {
  assert.equal(periodTypeLabel('week'), '周度');
  assert.equal(periodTypeLabel('day'), '日度');
  assert.equal(periodTypeLabel('rolling'), '滚动');
  assert.equal(boardOptionLabel('起点中文网', '月票榜'), '起点中文网 · 月票榜');
});

test('榜单选择：非法/越界值回退为空', () => {
  const cases = [
    null,
    '{',
    JSON.stringify({ boardId: '', period: '2026-10' }),
    JSON.stringify({ boardId: 'Bad_ID', period: '2026-10' }),
    JSON.stringify({ boardId: 'qidian-monthly-ticket', period: '2026-12' }),
    JSON.stringify({ boardId: 'qidian-monthly-ticket', period: '2026-1' }),
    JSON.stringify({ boardId: 'qidian-new-book', period: '2025-W53' }),
    JSON.stringify({ boardId: 'qidian-monthly-ticket' }),
    JSON.stringify({ boardId: 'qidian-monthly-ticket', period: 202610 }),
    JSON.stringify(['qidian-monthly-ticket', '2026-10']),
  ];
  for (const raw of cases) {
    const storage = makeStorage(raw === null ? {} : { [RANKS_SELECTION_KEY]: raw });
    assert.equal(readRankSelection(storage, NOW), null);
  }
  const throwing: SelectionStorage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(readRankSelection(throwing, NOW), null);
  assert.doesNotThrow(() => writeRankSelection(throwing, { boardId: 'qidian-monthly-ticket', period: '2026-10' }, NOW));
  assert.doesNotThrow(() => clearRankSelection(throwing));
  const invalidStorage = makeStorage();
  writeRankSelection(invalidStorage, { boardId: 'qidian-monthly-ticket', period: '2999-01' }, NOW);
  assert.equal(invalidStorage.data.has(RANKS_SELECTION_KEY), false);
});
