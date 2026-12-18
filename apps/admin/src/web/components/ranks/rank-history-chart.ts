import type { RankRecord } from '@webnovel/schema';

type RankRecordWithSnapshot = RankRecord & { snapshotDate?: string | null };

export type RankChartPoint = {
  periodKey: string;
  rank: number;
  sourceKind: RankRecord['sourceKind'];
};

export type RankChartSeries = {
  periods: string[];
  points: RankChartPoint[];
  segments: RankChartPoint[][];
  nullRankCount: number;
};

const SOURCE_PRIORITY: Record<RankRecord['sourceKind'], number> = {
  api: 0,
  crawl: 1,
  manual: 2,
};

const comparePrimary = (left: RankRecordWithSnapshot, right: RankRecordWithSnapshot): number =>
  SOURCE_PRIORITY[left.sourceKind] - SOURCE_PRIORITY[right.sourceKind] ||
  left.capturedAt.localeCompare(right.capturedAt);

export const pickPrimaryRecord = (records: RankRecordWithSnapshot[]): RankRecordWithSnapshot | undefined =>
  records.slice().sort(comparePrimary)[0];

const snapshotKeyOfRecord = (record: RankRecordWithSnapshot): string | null => record.snapshotDate ?? record.periodKey;

export const buildRankChartSeries = (periods: string[], records: RankRecordWithSnapshot[]): RankChartSeries => {
  const axis = [...new Set(periods)].sort();
  const nullRankCount = records.filter((record) => record.rank === null).length;
  const byPeriod = new Map<string, RankRecordWithSnapshot[]>();
  for (const record of records) {
    const key = snapshotKeyOfRecord(record);
    if (key === null) continue;
    const list = byPeriod.get(key) ?? [];
    list.push(record);
    byPeriod.set(key, list);
  }
  const points: RankChartPoint[] = [];
  for (const periodKey of axis) {
    const candidates = byPeriod.get(periodKey);
    if (!candidates || candidates.length === 0) continue;
    const primary = pickPrimaryRecord(candidates);
    if (!primary || primary.rank === null) continue;
    points.push({ periodKey, rank: primary.rank, sourceKind: primary.sourceKind });
  }
  const indexByPeriod = new Map(axis.map((period, index) => [period, index]));
  const segments: RankChartPoint[][] = [];
  let current: RankChartPoint[] = [];
  let previousIndex = -2;
  for (const point of points) {
    const index = indexByPeriod.get(point.periodKey) ?? -1;
    if (current.length > 0 && index !== previousIndex + 1) {
      segments.push(current);
      current = [];
    }
    current.push(point);
    previousIndex = index;
  }
  if (current.length > 0) segments.push(current);
  return { periods: axis, points, segments, nullRankCount };
};
