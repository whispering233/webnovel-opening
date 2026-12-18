import {
  isValidPeriodKey,
  isValidPeriodKeyForType,
  periodLimitFor,
  periodTypeOfKey,
  type KeyedPeriodType,
} from '@webnovel/schema';

export const RANKS_SELECTION_KEY = 'wn-ranks-selection-v1';

const BOARD_ID_RE = /^[a-z0-9-]{1,40}$/u;

export type RankSelection = { boardId: string; period: string | null };

export type RankBoardMeta = { id: string; periodType: string; collectible: boolean };

export type SelectionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const periodicTypeOfBoard = (board: RankBoardMeta | undefined): KeyedPeriodType | null => {
  if (board === undefined) return null;
  if (board.periodType === 'month' || board.periodType === 'day' || board.periodType === 'week') {
    return board.periodType;
  }
  return null;
};

export const isCollectibleRankBoard = (board: RankBoardMeta | undefined): boolean => board?.collectible === true;

const isValidKeyForBoard = (input: {
  board: RankBoardMeta | undefined;
  period: string;
  nowIso: string;
}): boolean => {
  const type = periodicTypeOfBoard(input.board);
  if (type === null) return false;
  if (!isValidPeriodKeyForType(type, input.period)) return false;
  const limit = periodLimitFor(type, input.nowIso);
  return limit === null || input.period <= limit;
};

const isValidStoredPeriod = (period: string, nowIso: string): boolean => {
  if (!isValidPeriodKey(period)) return false;
  const type = periodTypeOfKey(period);
  if (type === null) return false;
  const limit = periodLimitFor(type, nowIso);
  return limit === null || period <= limit;
};

export const isValidRankPeriod = (periodType: string, period: string, nowIso: string): boolean => {
  if (periodType !== 'month' && periodType !== 'day' && periodType !== 'week') return false;
  if (!isValidPeriodKeyForType(periodType, period)) return false;
  const limit = periodLimitFor(periodType, nowIso);
  return limit === null || period <= limit;
};

export const resolveBoardSelectionPeriod = (input: {
  board: RankBoardMeta | undefined;
  requestedPeriod: string | null;
  latestPeriod: string | null;
  nowIso: string;
}): string | null => {
  const type = periodicTypeOfBoard(input.board);
  if (type === null) return null;
  if (
    input.requestedPeriod !== null &&
    isValidKeyForBoard({ board: input.board, period: input.requestedPeriod, nowIso: input.nowIso })
  ) {
    return input.requestedPeriod;
  }
  if (
    input.latestPeriod !== null &&
    isValidKeyForBoard({ board: input.board, period: input.latestPeriod, nowIso: input.nowIso })
  ) {
    return input.latestPeriod;
  }
  return periodLimitFor(type, input.nowIso);
};

export const readRankSelection = (
  storage: SelectionStorage | null,
  nowIso: string = new Date().toISOString(),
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
  if (period !== null && (typeof period !== 'string' || !isValidStoredPeriod(period, nowIso))) return null;
  return { boardId, period };
};

export const writeRankSelection = (
  storage: SelectionStorage | null,
  selection: RankSelection,
  nowIso: string = new Date().toISOString(),
): void => {
  if (storage === null) return;
  if (!BOARD_ID_RE.test(selection.boardId)) return;
  if (selection.period !== null && !isValidStoredPeriod(selection.period, nowIso)) return;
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
