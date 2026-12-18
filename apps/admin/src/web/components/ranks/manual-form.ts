import type { RankManualRecordInput, RankRecordView } from '../../api.ts';

export type ManualRow = {
  key: string;
  rank: string;
  rankBucket: '' | 'top10' | 'top100';
  platformBookId: string;
  platformTitle: string;
  platformAuthorName: string;
  platformAuthorId: string;
  platformCategory: string;
  platformStatus: 'serializing' | 'completed' | 'unknown';
};

export const createEmptyManualRow = (key: string): ManualRow => ({
  key,
  rank: '',
  rankBucket: '',
  platformBookId: '',
  platformTitle: '',
  platformAuthorName: '',
  platformAuthorId: '',
  platformCategory: '',
  platformStatus: 'unknown',
});

export const manualRecordsToRows = (records: RankRecordView[]): ManualRow[] =>
  records
    .filter((record) => record.sourceKind === 'manual')
    .map((record, index) => ({
      key: `${record.platformBookId}-${index}`,
      rank: record.rank === null ? '' : String(record.rank),
      rankBucket: record.rankBucket ?? '',
      platformBookId: record.platformBookId,
      platformTitle: record.platformTitle ?? '',
      platformAuthorName: record.platformAuthorName ?? '',
      platformAuthorId: record.platformAuthorId ?? '',
      platformCategory: record.platformCategory.join(' / '),
      platformStatus: record.platformStatus,
    }));

const splitCategories = (value: string): string[] =>
  value
    .split(/[/,，]/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

export const buildManualRecordInputs = (
  rows: ManualRow[],
): { ok: true; records: RankManualRecordInput[] } | { ok: false; message: string } => {
  const records: RankManualRecordInput[] = [];
  const seenBooks = new Set<string>();
  const seenRanks = new Set<number>();
  for (const [index, row] of rows.entries()) {
    const rowNo = index + 1;
    const bookId = row.platformBookId.trim();
    if (bookId === '') return { ok: false, message: `第 ${rowNo} 行平台书号必填` };
    if (bookId.length > 40) return { ok: false, message: `第 ${rowNo} 行平台书号不得超过 40 字符` };
    if (seenBooks.has(bookId)) return { ok: false, message: `第 ${rowNo} 行平台书号重复：${bookId}` };
    seenBooks.add(bookId);

    const rankText = row.rank.trim();
    let rank: number | null = null;
    if (rankText !== '') {
      const parsed = Number(rankText);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        return { ok: false, message: `第 ${rowNo} 行名次必须为正整数或留空` };
      }
      rank = parsed;
    }
    const rankBucket = row.rankBucket === '' ? null : row.rankBucket;
    if (rank === null && rankBucket === null) {
      return { ok: false, message: `第 ${rowNo} 行需填写名次或选择仅上榜` };
    }
    if (rank !== null && rankBucket !== null) {
      return { ok: false, message: `第 ${rowNo} 行填写名次时不能同时选择仅上榜` };
    }
    if (rank !== null) {
      if (seenRanks.has(rank)) return { ok: false, message: `第 ${rowNo} 行名次重复：${rank}` };
      seenRanks.add(rank);
    }
    const title = row.platformTitle.trim();
    const authorName = row.platformAuthorName.trim();
    const authorId = row.platformAuthorId.trim();
    if (title.length > 120) return { ok: false, message: `第 ${rowNo} 行书名不得超过 120 字符` };
    if (authorName.length > 60) return { ok: false, message: `第 ${rowNo} 行作者名不得超过 60 字符` };
    if (authorId.length > 40) return { ok: false, message: `第 ${rowNo} 行平台作者 ID 不得超过 40 字符` };
    const categories = splitCategories(row.platformCategory);
    if (categories.some((item) => item.length > 40)) {
      return { ok: false, message: `第 ${rowNo} 行分类每项不得超过 40 字符` };
    }
    if (!['serializing', 'completed', 'unknown'].includes(row.platformStatus)) {
      return { ok: false, message: `第 ${rowNo} 行连载状态不合法` };
    }
    records.push({
      rank,
      rankBucket,
      platformBookId: bookId,
      platformTitle: title === '' ? null : title,
      platformAuthorId: authorId === '' ? null : authorId,
      platformAuthorName: authorName === '' ? null : authorName,
      platformCategory: categories,
      platformStatus: row.platformStatus,
    });
  }
  return { ok: true, records };
};
