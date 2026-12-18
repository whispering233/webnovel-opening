export type PeriodType = 'month' | 'day' | 'week' | 'rolling' | 'unknown';
export type RecordPeriodType = 'month' | 'day' | 'week' | 'unknown';
export type KeyedPeriodType = 'month' | 'day' | 'week';

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_KEY_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY_KEY_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const WEEK_KEY_RE = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/;

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

const makeUtcDate = (year: number, month: number, day: number): Date => {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
};

const parseDateKey = (value: string): { year: number; month: number; day: number } | null => {
  const match = DAY_KEY_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = makeUtcDate(year, month, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day };
};

const formatUtcDate = (date: Date): string =>
  `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;

const leapYear = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const weeksInIsoYear = (year: number): number => {
  const weekday = makeUtcDate(year, 1, 1).getUTCDay() || 7;
  return weekday === 4 || (weekday === 3 && leapYear(year)) ? 53 : 52;
};

export const isValidMonthKey = (value: string): boolean => {
  const match = MONTH_KEY_RE.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
};

export const isValidDayKey = (value: string): boolean => parseDateKey(value) !== null;

export const isValidWeekKey = (value: string): boolean => {
  const match = WEEK_KEY_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const week = Number(match[2]);
  return week >= 1 && week <= weeksInIsoYear(year);
};

export const isValidPeriodKey = (value: string): boolean =>
  isValidMonthKey(value) || isValidDayKey(value) || isValidWeekKey(value);

export const periodTypeOfKey = (value: string): KeyedPeriodType | null => {
  if (isValidMonthKey(value)) return 'month';
  if (isValidDayKey(value)) return 'day';
  if (isValidWeekKey(value)) return 'week';
  return null;
};

export const isValidPeriodKeyForType = (periodType: KeyedPeriodType, value: string): boolean => {
  if (periodType === 'month') return isValidMonthKey(value);
  if (periodType === 'day') return isValidDayKey(value);
  return isValidWeekKey(value);
};

export const isValidRecordPeriodKey = (periodType: RecordPeriodType, periodKey: string | null): boolean => {
  if (periodType === 'unknown') return periodKey === null;
  return periodKey !== null && isValidPeriodKeyForType(periodType, periodKey);
};

export const isValidSnapshotKeyPair = (input: {
  boardPeriodType: PeriodType;
  periodKey: string | null;
  snapshotDate: string | null;
}): boolean => {
  if (input.boardPeriodType === 'rolling' || input.boardPeriodType === 'unknown') {
    return input.periodKey === null && input.snapshotDate !== null && isValidDayKey(input.snapshotDate);
  }
  if (input.periodKey === null || input.snapshotDate !== null) return false;
  return isValidPeriodKeyForType(input.boardPeriodType, input.periodKey);
};

export const snapshotKeyOf = (file: { periodKey: string | null; snapshotDate?: string | null }): string =>
  file.periodKey ?? file.snapshotDate ?? '';

export const shanghaiToday = (nowIso: string): string => {
  const ms = Date.parse(nowIso);
  if (!Number.isFinite(ms)) throw new Error(`无效时间：${nowIso}`);
  const shifted = new Date(ms + SHANGHAI_OFFSET_MS);
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1, 2)}-${pad(shifted.getUTCDate(), 2)}`;
};

export const addDays = (dateKey: string, days: number): string => {
  const parts = parseDateKey(dateKey);
  if (!parts) throw new Error(`无效日期：${dateKey}`);
  const date = makeUtcDate(parts.year, parts.month, parts.day);
  date.setUTCDate(date.getUTCDate() + days);
  return formatUtcDate(date);
};

export const isoWeekKeyOf = (dateKey: string): string => {
  const parts = parseDateKey(dateKey);
  if (!parts) throw new Error(`无效日期：${dateKey}`);
  const date = makeUtcDate(parts.year, parts.month, parts.day);
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const isoYear = date.getUTCFullYear();
  const yearStart = makeUtcDate(isoYear, 1, 1);
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
  return `${pad(isoYear, 4)}-W${pad(week, 2)}`;
};

export const previousMonthKey = (nowIso: string): string => {
  const [yearRaw, monthRaw] = shanghaiToday(nowIso).split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  if (month === 1) return `${pad(year - 1, 4)}-12`;
  return `${pad(year, 4)}-${pad(month - 1, 2)}`;
};

export const yesterdayKey = (nowIso: string): string => addDays(shanghaiToday(nowIso), -1);

export const previousIsoWeekKey = (nowIso: string): string => isoWeekKeyOf(addDays(shanghaiToday(nowIso), -7));

export const periodLimitFor = (periodType: PeriodType, nowIso: string): string | null => {
  if (periodType === 'month') return previousMonthKey(nowIso);
  if (periodType === 'day') return yesterdayKey(nowIso);
  if (periodType === 'week') return previousIsoWeekKey(nowIso);
  return null;
};
