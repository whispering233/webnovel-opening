import assert from 'node:assert/strict';
import test from 'node:test';
import type { Platform, PlatformBoard, RankFile, RankRecord } from '@webnovel/schema';
import { buildRankBoardSections } from './rank-chart.ts';

const platforms: Platform[] = [
  { id: 'platform-a', name: '平台甲', chargeModel: 'unknown', metricKeys: [], syncedAt: null, notes: null },
  { id: 'platform-b', name: '平台乙', chargeModel: 'unknown', metricKeys: [], syncedAt: null, notes: null },
];

const board = (over: Partial<PlatformBoard> & Pick<PlatformBoard, 'id' | 'platformId' | 'name' | 'periodType'>): PlatformBoard => ({
  boardKind: 'monthly_ticket',
  genderChannel: 'both',
  categoryScope: 'all',
  sourceUrlTemplate: null,
  notes: null,
  ...over,
});

const boards: PlatformBoard[] = [
  board({ id: 'board-a', platformId: 'platform-a', name: '月票榜', periodType: 'month' }),
  board({ id: 'board-b', platformId: 'platform-b', name: '新书榜', periodType: 'rolling' }),
];

const record = (over: Partial<RankRecord> = {}): RankRecord => ({
  boardId: 'board-a',
  platformBookId: 'book-1',
  bookId: 'target-book',
  platformTitle: '目标书',
  platformAuthorId: null,
  platformAuthorName: '作者',
  platformCategory: [],
  platformStatus: 'serializing',
  periodType: 'month',
  periodKey: '2026-01',
  rank: 1,
  rankBucket: null,
  metricKey: null,
  metricValue: null,
  capturedAt: '2026-02-01T00:00:00Z',
  sourceKind: 'crawl',
  sourceUrl: null,
  ...over,
});

const withDefaults = (input: { boardId: string; periodKey: string | null; snapshotDate: string | null; records: RankRecord[] }): RankFile => ({
  boardId: input.boardId,
  periodKey: input.periodKey,
  snapshotDate: input.snapshotDate,
  records: input.records,
});

test('名次曲线：按榜单配置顺序分组、使用平台与榜单名', () => {
  const sections = buildRankBoardSections({
    bookId: 'target-book',
    rankFiles: [
      withDefaults({ boardId: 'board-b', periodKey: null, snapshotDate: '2026-01-02', records: [record({ boardId: 'board-b', periodType: 'unknown', periodKey: null, rank: 3 })] }),
      withDefaults({ boardId: 'board-a', periodKey: '2026-01', snapshotDate: null, records: [record()] }),
    ],
    boards,
    platforms,
  });
  assert.deepEqual(
    sections.map((section) => [section.boardId, section.title]),
    [
      ['board-a', '平台甲 · 月票榜'],
      ['board-b', '平台乙 · 新书榜'],
    ],
  );
});

test('名次曲线：完整快照轴、缺期与主记录 rank=null 断线、单点不连线', () => {
  const sections = buildRankBoardSections({
    bookId: 'target-book',
    rankFiles: [
      withDefaults({ boardId: 'board-a', periodKey: '2026-01', snapshotDate: null, records: [record({ periodKey: '2026-01', rank: 2 })] }),
      withDefaults({ boardId: 'board-a', periodKey: '2026-02', snapshotDate: null, records: [record({ periodKey: '2026-02', rank: null, rankBucket: 'top100' })] }),
      withDefaults({ boardId: 'board-a', periodKey: '2026-03', snapshotDate: null, records: [record({ periodKey: '2026-03', rank: 5 })] }),
    ],
    boards,
    platforms,
  });
  const section = sections[0] as (typeof sections)[number];
  assert.deepEqual(section.periods, ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(section.series.points.map((point) => point.label), ['2026-01', '2026-03']);
  assert.equal(section.series.segments.length, 2);
  assert.equal(section.series.segments.every((segment) => segment.length === 1), true);
  assert.equal(section.series.nullRankCount, 1);
  assert.match(section.note, /无具体名次/);

  const single = buildRankBoardSections({
    bookId: 'target-book',
    rankFiles: [withDefaults({ boardId: 'board-a', periodKey: '2026-01', snapshotDate: null, records: [record()] })],
    boards,
    platforms,
  })[0];
  assert.equal(single?.series.segments.length, 1);
  assert.equal(single?.series.segments[0]?.length, 1);
});

test('名次曲线：同期多来源按 api > crawl > manual 取主记录', () => {
  const sections = buildRankBoardSections({
    bookId: 'target-book',
    rankFiles: [
      withDefaults({
        boardId: 'board-a',
        periodKey: '2026-01',
        snapshotDate: null,
        records: [
          record({ sourceKind: 'manual', rank: 9 }),
          record({ sourceKind: 'crawl', rank: 4 }),
          record({ sourceKind: 'api', rank: 1 }),
        ],
      }),
    ],
    boards,
    platforms,
  });
  assert.equal(sections[0]?.series.points[0]?.sourceKind, 'api');
  assert.equal(sections[0]?.series.points[0]?.rank, 1);
});

test('名次曲线：滚动榜按采集日期为轴并注明无固定周期，忽略无记录书籍的榜单', () => {
  const sections = buildRankBoardSections({
    bookId: 'target-book',
    rankFiles: [
      withDefaults({ boardId: 'board-a', periodKey: '2026-01', snapshotDate: null, records: [record({ bookId: 'other-book' })] }),
      withDefaults({ boardId: 'board-b', periodKey: null, snapshotDate: '2026-01-02', records: [record({ boardId: 'board-b', periodType: 'unknown', periodKey: null, rank: 2 })] }),
      withDefaults({ boardId: 'board-b', periodKey: null, snapshotDate: '2026-01-05', records: [record({ boardId: 'board-b', periodType: 'unknown', periodKey: null, rank: 4 })] }),
    ],
    boards,
    platforms,
  });
  assert.equal(sections.length, 1);
  const section = sections[0] as (typeof sections)[number];
  assert.equal(section.boardId, 'board-b');
  assert.equal(section.snapshotDateMode, true);
  assert.deepEqual(section.periods, ['2026-01-02', '2026-01-05']);
  assert.match(section.note, /按采集日期排列/);
});
