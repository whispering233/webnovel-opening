import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RANKS_SELECTION_KEY,
  clearRankSelection,
  isMonthlyCollectibleBoard,
  isValidRankPeriod,
  readRankSelection,
  resolveBoardSelectionPeriod,
  writeRankSelection,
  type SelectionStorage,
} from './rank-selection.ts';
import { boardOptionLabel, periodTypeLabel } from './rank-display.ts';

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

test('榜单选择：合法偏好可读写并恢复', () => {
  const storage = makeStorage();
  writeRankSelection(storage, { boardId: 'qidian-monthly-ticket', period: '2026-10' });
  assert.deepEqual(readRankSelection(storage, '2026-11'), { boardId: 'qidian-monthly-ticket', period: '2026-10' });
  clearRankSelection(storage);
  assert.equal(readRankSelection(storage, '2026-11'), null);
});

test('榜单选择：非采集榜 period 为 null 可读写', () => {
  const storage = makeStorage();
  writeRankSelection(storage, { boardId: 'qidian-new-book', period: null });
  assert.deepEqual(readRankSelection(storage, '2026-11'), { boardId: 'qidian-new-book', period: null });
});

test('榜单能力：非采集榜或非 month 榜强制 period 为 null', () => {
  const monthly = { id: 'qidian-monthly-ticket', periodType: 'month', collectible: true };
  assert.equal(isMonthlyCollectibleBoard(monthly), true);
  assert.equal(
    resolveBoardSelectionPeriod({ board: monthly, requestedPeriod: '2026-10', latestPeriod: '2026-11', maxPeriod: '2026-11' }),
    '2026-10',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: monthly, requestedPeriod: null, latestPeriod: '2026-11', maxPeriod: '2026-11' }),
    '2026-11',
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: monthly, requestedPeriod: '2026-12', latestPeriod: null, maxPeriod: '2026-11' }),
    '2026-11',
  );
  assert.equal(
    resolveBoardSelectionPeriod({
      board: { id: 'faloo-monthly-tickets', periodType: 'month', collectible: false },
      requestedPeriod: '2026-10',
      latestPeriod: '2026-11',
      maxPeriod: '2026-11',
    }),
    null,
  );
  assert.equal(
    resolveBoardSelectionPeriod({
      board: { id: 'qidian-new-book', periodType: 'week', collectible: false },
      requestedPeriod: '2026-10',
      latestPeriod: null,
      maxPeriod: '2026-11',
    }),
    null,
  );
  assert.equal(
    resolveBoardSelectionPeriod({ board: undefined, requestedPeriod: '2026-10', latestPeriod: '2026-11', maxPeriod: '2026-11' }),
    null,
  );
});

test('榜单显示：周期标签与平台榜单名', () => {
  assert.equal(periodTypeLabel('week'), '周度');
  assert.equal(periodTypeLabel('rolling'), '滚动');
  assert.equal(boardOptionLabel('起点中文网', '月票榜'), '起点中文网 · 月票榜');
});

test('榜单选择：非法/越界值回退为空', () => {
  const max = '2026-11';
  assert.equal(isValidRankPeriod('2026-11', max), true);
  assert.equal(isValidRankPeriod('2026-12', max), false);
  assert.equal(isValidRankPeriod('2026-13', max), false);
  assert.equal(isValidRankPeriod('', max), false);
  const cases = [
    null,
    '{',
    JSON.stringify({ boardId: '', period: '2026-10' }),
    JSON.stringify({ boardId: 'Bad_ID', period: '2026-10' }),
    JSON.stringify({ boardId: 'qidian-monthly-ticket', period: '2026-12' }),
    JSON.stringify({ boardId: 'qidian-monthly-ticket', period: '2026-1' }),
    JSON.stringify({ boardId: 'qidian-monthly-ticket' }),
    JSON.stringify({ boardId: 'qidian-monthly-ticket', period: 202610 }),
    JSON.stringify(['qidian-monthly-ticket', '2026-10']),
  ];
  for (const raw of cases) {
    const storage = makeStorage(raw === null ? {} : { [RANKS_SELECTION_KEY]: raw });
    assert.equal(readRankSelection(storage, max), null);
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
  assert.equal(readRankSelection(throwing, max), null);
  assert.doesNotThrow(() => writeRankSelection(throwing, { boardId: 'qidian-monthly-ticket', period: '2026-10' }));
  assert.doesNotThrow(() => clearRankSelection(throwing));
  const invalidStorage = makeStorage();
  writeRankSelection(invalidStorage, { boardId: 'qidian-monthly-ticket', period: '2999-01' });
  assert.equal(invalidStorage.data.has(RANKS_SELECTION_KEY), false);
});
