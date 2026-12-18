import assert from 'node:assert/strict';
import test from 'node:test';
import { buildManualRecordInputs, createEmptyManualRow, manualRecordsToRows, type ManualRow } from './manual-form.ts';

const row = (over: Partial<ManualRow>): ManualRow => ({
  ...createEmptyManualRow('row-1'),
  ...over,
});

test('手动录入表单：合法行转换与分类拆分', () => {
  const result = buildManualRecordInputs([
    row({
      rank: '1',
      platformBookId: ' M1 ',
      platformTitle: ' 手动书 ',
      platformAuthorName: '作者',
      platformAuthorId: '',
      platformCategory: '玄幻 / 东方玄幻，热血',
      platformStatus: 'serializing',
    }),
    row({
      key: 'row-2',
      rank: '',
      rankBucket: 'top10',
      platformBookId: 'M2',
      platformStatus: 'unknown',
    }),
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.records[0], {
    rank: 1,
    rankBucket: null,
    platformBookId: 'M1',
    platformTitle: '手动书',
    platformAuthorId: null,
    platformAuthorName: '作者',
    platformCategory: ['玄幻', '东方玄幻', '热血'],
    platformStatus: 'serializing',
  });
  assert.equal(result.records[1]?.rank, null);
  assert.equal(result.records[1]?.rankBucket, 'top10');
  assert.deepEqual(result.records[1]?.platformCategory, []);
});

test('手动录入表单：必填、名次与仅上榜互斥、重复校验', () => {
  const emptyBook = buildManualRecordInputs([row({ rank: '1', platformBookId: '' })]);
  assert.equal(emptyBook.ok, false);
  const neither = buildManualRecordInputs([row({ platformBookId: 'M1' })]);
  assert.equal(neither.ok, false);
  const both = buildManualRecordInputs([row({ rank: '2', rankBucket: 'top10', platformBookId: 'M1' })]);
  assert.equal(both.ok, false);
  const invalidRank = buildManualRecordInputs([row({ rank: '0', platformBookId: 'M1' })]);
  assert.equal(invalidRank.ok, false);
  const duplicateBook = buildManualRecordInputs([
    row({ rank: '1', platformBookId: 'M1' }),
    row({ key: 'row-2', rank: '2', platformBookId: 'M1' }),
  ]);
  assert.equal(duplicateBook.ok, false);
  const duplicateRank = buildManualRecordInputs([
    row({ rank: '1', platformBookId: 'M1' }),
    row({ key: 'row-2', rank: '1', platformBookId: 'M2' }),
  ]);
  assert.equal(duplicateRank.ok, false);
  const invalidStatus = buildManualRecordInputs([
    row({ rank: '1', platformBookId: 'M1', platformStatus: 'bad' as ManualRow['platformStatus'] }),
  ]);
  assert.equal(invalidStatus.ok, false);
});

test('手动录入表单：已有 manual 记录回填为表单行', () => {
  const rows = manualRecordsToRows([
    {
      boardId: 'b1',
      platformBookId: 'M1',
      bookId: 'book-1',
      platformTitle: '手动书',
      platformAuthorId: null,
      platformAuthorName: '作者',
      platformCategory: ['玄幻', '东方玄幻'],
      platformStatus: 'completed',
      periodType: 'month',
      periodKey: '2026-11',
      rank: 3,
      rankBucket: null,
      metricKey: null,
      metricValue: null,
      capturedAt: '2026-12-15T00:00:00Z',
      sourceKind: 'manual',
      sourceUrl: null,
      snapshotDate: null,
    },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.rank, '3');
  assert.equal(rows[0]?.platformCategory, '玄幻 / 东方玄幻');
  assert.equal(rows[0]?.platformStatus, 'completed');
});
