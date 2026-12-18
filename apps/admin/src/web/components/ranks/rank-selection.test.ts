import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RANKS_SELECTION_KEY,
  clearRankSelection,
  isValidRankPeriod,
  readRankSelection,
  writeRankSelection,
  type SelectionStorage,
} from './rank-selection.ts';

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
