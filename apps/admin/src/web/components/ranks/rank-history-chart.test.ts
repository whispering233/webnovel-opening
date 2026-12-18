import assert from 'node:assert/strict';
import test from 'node:test';
import type { RankRecord } from '@webnovel/schema';
import { buildRankChartSeries, pickPrimaryRecord } from './rank-history-chart.ts';

const record = (over: Partial<RankRecord>): RankRecord => ({
  boardId: 'qidian-monthly-ticket',
  platformBookId: 'A1',
  bookId: null,
  platformTitle: '甲书',
  platformAuthorId: '1',
  platformAuthorName: '甲作者',
  platformCategory: [],
  platformStatus: 'serializing',
  periodType: 'month',
  periodKey: '2026-11',
  rank: 1,
  rankBucket: null,
  metricKey: null,
  metricValue: null,
  capturedAt: '2026-12-14T00:00:00Z',
  sourceKind: 'crawl',
  sourceUrl: null,
  ...over,
});

test('名次曲线：完整期号轴与缺期断线', () => {
  const series = buildRankChartSeries(
    ['2026-11', '2026-09', '2026-10'],
    [record({ periodKey: '2026-09', rank: 5 }), record({ periodKey: '2026-11', rank: 2 })],
  );
  assert.deepEqual(series.periods, ['2026-09', '2026-10', '2026-11']);
  assert.deepEqual(series.points.map((point) => `${point.periodKey}:${point.rank}`), ['2026-09:5', '2026-11:2']);
  assert.equal(series.segments.length, 2);
  assert.equal(series.segments[0]?.length, 1);
  assert.equal(series.segments[1]?.length, 1);
});

test('名次曲线：多来源按 api > crawl > manual 取主记录', () => {
  const primary = pickPrimaryRecord([
    record({ periodKey: '2026-11', rank: 9, sourceKind: 'manual' }),
    record({ periodKey: '2026-11', rank: 7, sourceKind: 'crawl' }),
    record({ periodKey: '2026-11', rank: 3, sourceKind: 'api', capturedAt: '2026-12-15T00:00:00Z' }),
  ]);
  assert.equal(primary?.rank, 3);
  assert.equal(primary?.sourceKind, 'api');
  const series = buildRankChartSeries(['2026-11'], [
    record({ periodKey: '2026-11', rank: 9, sourceKind: 'manual' }),
    record({ periodKey: '2026-11', rank: 7, sourceKind: 'crawl' }),
    record({ periodKey: '2026-11', rank: 3, sourceKind: 'api' }),
  ]);
  assert.deepEqual(series.points, [{ periodKey: '2026-11', rank: 3, sourceKind: 'api' }]);
});

test('名次曲线：滚动/无周期记录使用 snapshotDate 作为快照键', () => {
  const dated = (snapshotDate: string, over: Partial<RankRecord>) => ({ ...record(over), snapshotDate });
  const series = buildRankChartSeries(
    ['2026-12-14', '2026-12-15', '2026-12-16'],
    [
      dated('2026-12-14', { periodType: 'unknown', periodKey: null, rank: 1 }),
      dated('2026-12-16', { periodType: 'unknown', periodKey: null, rank: 2 }),
    ],
  );
  assert.deepEqual(series.points.map((point) => point.periodKey), ['2026-12-14', '2026-12-16']);
  assert.equal(series.segments.length, 2);
  assert.equal(series.segments.every((segment) => segment.length === 1), true);
});

test('名次曲线：主记录 rank=null 不画点且单点/空数据规则正确', () => {
  const nullSeries = buildRankChartSeries(['2026-11'], [
    record({ periodKey: '2026-11', rank: null, rankBucket: 'top10', sourceKind: 'api' }),
    record({ periodKey: '2026-11', rank: 2, sourceKind: 'crawl' }),
  ]);
  assert.deepEqual(nullSeries.points, []);
  assert.equal(nullSeries.nullRankCount, 1);
  assert.deepEqual(nullSeries.segments, []);

  const single = buildRankChartSeries(['2026-11'], [record({ periodKey: '2026-11', rank: 4 })]);
  assert.equal(single.points.length, 1);
  assert.equal(single.segments.length, 1);
  assert.equal(single.segments[0]?.length, 1);

  const empty = buildRankChartSeries(['2026-10', '2026-11'], []);
  assert.deepEqual(empty.points, []);
  assert.equal(empty.nullRankCount, 0);
});
