import type { Platform, PlatformBoard, RankFile, RankRecord } from '@webnovel/schema';
import { snapshotKeyOf } from '@webnovel/schema';

export type RankChartPoint = {
  label: string;
  rank: number;
  sourceKind: RankRecord['sourceKind'];
};

export type RankChartSeries = {
  periods: string[];
  points: RankChartPoint[];
  segments: RankChartPoint[][];
  nullRankCount: number;
};

export type RankBoardSection = {
  boardId: string;
  title: string;
  periods: string[];
  series: RankChartSeries;
  nullRankCount: number;
  snapshotDateMode: boolean;
  note: string;
};

const SOURCE_PRIORITY: Record<RankRecord['sourceKind'], number> = {
  api: 0,
  crawl: 1,
  manual: 2,
};

const comparePrimary = (left: RankRecord, right: RankRecord): number =>
  SOURCE_PRIORITY[left.sourceKind] - SOURCE_PRIORITY[right.sourceKind] ||
  left.capturedAt.localeCompare(right.capturedAt);

const pickPrimaryRecord = (records: RankRecord[]): RankRecord | undefined =>
  records.slice().sort(comparePrimary)[0];

const buildSegments = (periods: string[], points: RankChartPoint[]): RankChartPoint[][] => {
  const indexByPeriod = new Map(periods.map((period, index) => [period, index]));
  const segments: RankChartPoint[][] = [];
  let current: RankChartPoint[] = [];
  let previousIndex = -2;
  for (const point of points) {
    const index = indexByPeriod.get(point.label) ?? -1;
    if (current.length > 0 && index !== previousIndex + 1) {
      segments.push(current);
      current = [];
    }
    current.push(point);
    previousIndex = index;
  }
  if (current.length > 0) segments.push(current);
  return segments;
};

export const buildRankBoardSections = (input: {
  bookId: string;
  rankFiles: RankFile[];
  boards: PlatformBoard[];
  platforms: Platform[];
}): RankBoardSection[] => {
  const boardById = new Map(input.boards.map((board) => [board.id, board]));
  const boardOrder = new Map(input.boards.map((board, index) => [board.id, index]));
  const platformNameById = new Map(input.platforms.map((platform) => [platform.id, platform.name]));

  const filesByBoard = new Map<string, RankFile[]>();
  for (const file of input.rankFiles) {
    const list = filesByBoard.get(file.boardId) ?? [];
    list.push(file);
    filesByBoard.set(file.boardId, list);
  }

  const sections: Array<{ order: number; boardId: string; section: RankBoardSection }> = [];
  for (const [boardId, files] of filesByBoard.entries()) {
    const bookRecordsByKey = new Map<string, RankRecord[]>();
    let bookRecordCount = 0;
    for (const file of files) {
      const key = snapshotKeyOf(file);
      for (const record of file.records) {
        if (record.bookId !== input.bookId) continue;
        bookRecordCount += 1;
        const list = bookRecordsByKey.get(key) ?? [];
        list.push(record);
        bookRecordsByKey.set(key, list);
      }
    }
    if (bookRecordCount === 0) continue;

    const board = boardById.get(boardId);
    const title =
      board === undefined
        ? boardId
        : `${platformNameById.get(board.platformId) ?? board.platformId} · ${board.name}`;
    const periods = [...new Set(files.map((file) => snapshotKeyOf(file)).filter((key) => key !== ''))].sort();
    const nullRankCount = [...bookRecordsByKey.values()]
      .flat()
      .filter((record) => record.rank === null).length;
    const points: RankChartPoint[] = [];
    for (const key of periods) {
      const candidates = bookRecordsByKey.get(key);
      if (!candidates || candidates.length === 0) continue;
      const primary = pickPrimaryRecord(candidates);
      if (!primary || primary.rank === null) continue;
      points.push({ label: key, rank: primary.rank, sourceKind: primary.sourceKind });
    }
    const snapshotDateMode =
      board === undefined
        ? files.every((file) => file.snapshotDate !== null)
        : board.periodType === 'rolling' || board.periodType === 'unknown';
    const nullNote = nullRankCount > 0 ? `；另有 ${nullRankCount} 条无具体名次记录未绘制` : '';
    const modeNote = snapshotDateMode ? '；无固定周期，按采集日期排列' : '';
    const note = `纵轴为名次，越靠上名次越好${modeNote}${nullNote}。`;
    const section: RankBoardSection = {
      boardId,
      title,
      periods,
      series: { periods, points, segments: buildSegments(periods, points), nullRankCount },
      nullRankCount,
      snapshotDateMode,
      note,
    };
    sections.push({
      order: boardOrder.get(boardId) ?? Number.MAX_SAFE_INTEGER,
      boardId,
      section,
    });
  }

  return sections
    .sort((left, right) => left.order - right.order || left.boardId.localeCompare(right.boardId))
    .map((entry) => entry.section);
};
