import { previousMonthValue } from './rank-display.ts';

export const RANKS_SELECTION_KEY = 'wn-ranks-selection-v1';

const BOARD_ID_RE = /^[a-z0-9-]{1,40}$/u;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/u;

export type RankSelection = { boardId: string; period: string };

export type SelectionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const isValidRankPeriod = (period: string, maxPeriod: string): boolean =>
  PERIOD_RE.test(period) && period <= maxPeriod;

export const readRankSelection = (
  storage: SelectionStorage | null,
  maxPeriod: string = previousMonthValue(),
): RankSelection | null => {
  if (storage === null) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(RANKS_SELECTION_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const boardId = record.boardId;
  const period = record.period;
  if (typeof boardId !== 'string' || !BOARD_ID_RE.test(boardId)) return null;
  if (typeof period !== 'string' || !isValidRankPeriod(period, maxPeriod)) return null;
  return { boardId, period };
};

export const writeRankSelection = (storage: SelectionStorage | null, selection: RankSelection): void => {
  if (storage === null) return;
  if (!BOARD_ID_RE.test(selection.boardId)) return;
  if (!isValidRankPeriod(selection.period, previousMonthValue())) return;
  try {
    storage.setItem(RANKS_SELECTION_KEY, JSON.stringify(selection));
  } catch {
    return;
  }
};

export const clearRankSelection = (storage: SelectionStorage | null): void => {
  if (storage === null) return;
  try {
    storage.removeItem(RANKS_SELECTION_KEY);
  } catch {
    return;
  }
};
