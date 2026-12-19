import type { DownloadSearchCandidate } from '../../../../scripts/download/types.ts';

export type AdapterSearchSlot = {
  lastSearchAt: number | null;
  inFlight: boolean;
};

export type DownloadSearchState = {
  adapters: Map<string, AdapterSearchSlot>;
};

export type AnnotatedSearchCandidate<T extends DownloadSearchCandidate = DownloadSearchCandidate> = T & {
  titleMatch: boolean;
  authorMatch: boolean;
};

export const createDownloadSearchState = (): DownloadSearchState => ({ adapters: new Map() });

const slotOf = (state: DownloadSearchState, adapterId: string): AdapterSearchSlot => {
  const existing = state.adapters.get(adapterId);
  if (existing) return existing;
  const created: AdapterSearchSlot = { lastSearchAt: null, inFlight: false };
  state.adapters.set(adapterId, created);
  return created;
};

const normalizeMatchText = (value: string): string => value.trim().toLowerCase();

export const annotateSearchCandidates = <T extends DownloadSearchCandidate>(input: {
  candidates: T[];
  targetTitle: string;
  targetAuthors: string[];
}): Array<AnnotatedSearchCandidate<T>> => {
  const targetTitle = normalizeMatchText(input.targetTitle);
  const targetAuthors = new Set(input.targetAuthors.map(normalizeMatchText).filter((value) => value !== ''));
  return input.candidates.map((candidate) => {
    const author = normalizeMatchText(candidate.author);
    return {
      ...candidate,
      titleMatch: normalizeMatchText(candidate.title) === targetTitle,
      authorMatch: author !== '' && targetAuthors.has(author),
    };
  });
};

export const searchCooldownSeconds = (slot: AdapterSearchSlot, cooldownMs: number, nowMs: number): number => {
  if (slot.lastSearchAt === null) return 0;
  return Math.max(0, Math.ceil((slot.lastSearchAt + cooldownMs - nowMs) / 1000));
};

export const adapterSearchCooldownSeconds = (state: DownloadSearchState, adapterId: string, cooldownMs: number, nowMs: number): number =>
  searchCooldownSeconds(slotOf(state, adapterId), cooldownMs, nowMs);

export const isAdapterSearchInFlight = (state: DownloadSearchState, adapterId: string): boolean => slotOf(state, adapterId).inFlight;

export const beginAdapterSearch = (state: DownloadSearchState, adapterId: string, nowMs: number): void => {
  const slot = slotOf(state, adapterId);
  slot.inFlight = true;
  slot.lastSearchAt = Number.isFinite(nowMs) ? nowMs : 0;
};

export const endAdapterSearch = (state: DownloadSearchState, adapterId: string): void => {
  slotOf(state, adapterId).inFlight = false;
};
