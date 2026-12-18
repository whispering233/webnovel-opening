import type { RankRecord } from '@webnovel/schema';

const STATUS_LABELS: Record<RankRecord['platformStatus'], string> = {
  serializing: '连载',
  completed: '完本',
  unknown: '未知',
};

const SOURCE_LABELS: Record<RankRecord['sourceKind'], string> = {
  api: 'API',
  crawl: '页面采集',
  manual: '手工录入',
};

const SOURCE_ABBR: Record<RankRecord['sourceKind'], string> = {
  api: 'API',
  crawl: '页面',
  manual: '手工',
};

const PERIOD_TYPE_LABELS: Record<string, string> = {
  day: '日度',
  month: '月度',
  week: '周度',
  rolling: '滚动',
  unknown: '未知周期',
};

export const statusLabel = (status: RankRecord['platformStatus']): string => STATUS_LABELS[status];

export const sourceLabel = (sourceKind: RankRecord['sourceKind']): string => SOURCE_LABELS[sourceKind];

export const sourceAbbr = (sourceKind: RankRecord['sourceKind']): string => SOURCE_ABBR[sourceKind];

export const periodTypeLabel = (periodType: string): string => PERIOD_TYPE_LABELS[periodType] ?? periodType;

export const boardOptionLabel = (platformName: string, boardName: string): string => `${platformName} · ${boardName}`;

export const isoWeekToDateKey = (weekKey: string): string => {
  const match = /^(\d{4})-W(\d{2})$/u.exec(weekKey);
  if (!match) return '';
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(0);
  jan4.setUTCHours(0, 0, 0, 0);
  jan4.setUTCFullYear(year, 0, 4);
  const weekday = jan4.getUTCDay() || 7;
  const weekOneMonday = new Date(jan4.getTime());
  weekOneMonday.setUTCDate(jan4.getUTCDate() - weekday + 1);
  weekOneMonday.setUTCDate(weekOneMonday.getUTCDate() + (week - 1) * 7);
  return `${String(weekOneMonday.getUTCFullYear()).padStart(4, '0')}-${String(weekOneMonday.getUTCMonth() + 1).padStart(2, '0')}-${String(weekOneMonday.getUTCDate()).padStart(2, '0')}`;
};

export const bookPlatformKey = (platformId: string, platformBookId: string): string => `${platformId}:${platformBookId}`;

export const matchesRankKeyword = (record: RankRecord, keyword: string): boolean => {
  const needle = keyword.trim().toLowerCase();
  if (needle === '') return true;
  return (
    (record.platformTitle ?? '').toLowerCase().includes(needle) ||
    (record.platformAuthorName ?? '').toLowerCase().includes(needle) ||
    record.platformBookId.toLowerCase().includes(needle)
  );
};
