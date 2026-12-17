import type { DownloadSearchCandidate } from '../../../../scripts/download/types.ts';

const SEARCH_COOLDOWN_MS = 30_000;

export type DownloadSearchState = {
  lastSearchAt: number | null;
  inFlight: boolean;
};

export type AnnotatedSearchCandidate = DownloadSearchCandidate & {
  titleMatch: boolean;
  authorMatch: boolean;
};

export const createDownloadSearchState = (): DownloadSearchState => ({ lastSearchAt: null, inFlight: false });

const normalizeMatchText = (value: string): string => value.trim().toLowerCase();

export const annotateSearchCandidates = (input: {
  candidates: DownloadSearchCandidate[];
  targetTitle: string;
  targetAuthors: string[];
}): AnnotatedSearchCandidate[] => {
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

export const searchCooldownSeconds = (state: DownloadSearchState, nowMs: number): number => {
  if (state.lastSearchAt === null) return 0;
  return Math.max(0, Math.ceil((state.lastSearchAt + SEARCH_COOLDOWN_MS - nowMs) / 1000));
};
