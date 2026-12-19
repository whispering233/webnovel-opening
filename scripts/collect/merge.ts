import type { RankRecord } from '../../packages/schema/src/index.ts';

export type MergeOutcome =
  | { kind: 'unchanged'; records: RankRecord[] }
  | { kind: 'write'; records: RankRecord[]; added: number; removed: number; rewritten: number }
  | { kind: 'refused'; details: string[] };

const sameStringArray = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

const sameExceptCapturedAt = (left: RankRecord, right: RankRecord): boolean =>
  left.boardId === right.boardId &&
  left.platformBookId === right.platformBookId &&
  left.bookId === right.bookId &&
  left.platformTitle === right.platformTitle &&
  left.platformAuthorId === right.platformAuthorId &&
  left.platformAuthorName === right.platformAuthorName &&
  sameStringArray(left.platformCategory, right.platformCategory) &&
  left.platformStatus === right.platformStatus &&
  left.periodType === right.periodType &&
  left.periodKey === right.periodKey &&
  left.rank === right.rank &&
  left.rankBucket === right.rankBucket &&
  left.metricKey === right.metricKey &&
  left.metricValue === right.metricValue &&
  left.sourceKind === right.sourceKind &&
  left.sourceUrl === right.sourceUrl;

const sample = (values: string[]): string => values.slice(0, 5).join('、') + (values.length > 5 ? ' …' : '');

export const mergeRankSource = (input: {
  existing: RankRecord[];
  incoming: RankRecord[];
  forceShrink: boolean;
  bookIdResolver?: (platformBookId: string) => string | null;
  sourceKind: RankRecord['sourceKind'];
}): MergeOutcome => {
  const others = input.existing.filter((record) => record.sourceKind !== input.sourceKind);
  const oldCrawl = input.existing.filter((record) => record.sourceKind === input.sourceKind);
  const incoming = input.incoming.map((record) => {
    if (record.bookId !== null) return record;
    const previous = input.existing.find(
      (candidate) => candidate.sourceKind === record.sourceKind && candidate.platformBookId === record.platformBookId,
    );
    const bookId = previous?.bookId ?? input.bookIdResolver?.(record.platformBookId) ?? null;
    return bookId === null ? record : { ...record, bookId };
  });

  if (oldCrawl.length === 0) {
    return { kind: 'write', records: [...others, ...incoming], added: incoming.length, removed: 0, rewritten: 0 };
  }

  const oldById = new Map(oldCrawl.map((record) => [record.platformBookId, record]));
  const newById = new Map(incoming.map((record) => [record.platformBookId, record]));
  const oldByRank = new Map(oldCrawl.map((record) => [record.rank ?? 0, record.platformBookId]));
  const newByRank = new Map(incoming.map((record) => [record.rank ?? 0, record.platformBookId]));

  const removed = [...oldById.keys()].filter((id) => !newById.has(id));
  const rewritten = [...newByRank.entries()].filter(([rank, id]) => {
    const previous = oldByRank.get(rank);
    return previous !== undefined && previous !== id;
  });

  const maxRank = Math.max(0, ...oldByRank.keys(), ...newByRank.keys());
  const missing: string[] = [];
  for (let rank = 1; rank <= maxRank; rank += 1) {
    if (oldByRank.has(rank) && !newByRank.has(rank)) missing.push(`第${rank}名`);
  }

  const details: string[] = [];
  if (removed.length > 0) details.push(`书目减少 ${removed.length} 本：${sample(removed)}`);
  if (rewritten.length > 0) details.push(`名次换人 ${rewritten.length} 处：${sample(rewritten.map(([rank, id]) => `第${rank}名→${id}`))}`);
  if (missing.length > 0) details.push(`名次缺号 ${missing.length} 个：${sample(missing)}`);

  if (details.length > 0 && !input.forceShrink) {
    return { kind: 'refused', details };
  }

  const unchanged =
    oldCrawl.length === incoming.length &&
    incoming.every((record) => {
      const previous = oldById.get(record.platformBookId);
      return previous !== undefined && sameExceptCapturedAt(previous, record);
    });

  if (unchanged) return { kind: 'unchanged', records: input.existing };

  return { kind: 'write', records: [...others, ...incoming], added: incoming.length, removed: removed.length, rewritten: rewritten.length };
};

export const mergeCrawl = (input: {
  existing: RankRecord[];
  incoming: RankRecord[];
  forceShrink: boolean;
  bookIdResolver?: (platformBookId: string) => string | null;
}): MergeOutcome => mergeRankSource({ ...input, sourceKind: 'crawl' });

export const pagesNeeded = (top: number, pageSize: number): number => Math.ceil(top / pageSize);

export const validateTop = (top: number, pageSize: number, maxPages: number): void => {
  if (!Number.isInteger(top) || top <= 0) throw new Error(`--top 必须是正整数，收到 ${top}`);
  if (top > pageSize * maxPages) throw new Error(`--top 上限是 ${pageSize * maxPages}（${maxPages} 页 × ${pageSize} 条），收到 ${top}`);
};
