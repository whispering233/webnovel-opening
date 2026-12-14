import type { BookFile, Platform } from '@webnovel/schema';

export const HYPOTHESIS_DIMENSIONS = [
  'coreSettingFirst',
  'goldenFingerFirst',
  'strongConflictFirst',
  'firstPayoffLoop',
] as const;

export const H2_THRESHOLD = 1000;
export const H2_SENSITIVITY = [300, 1000, 3000] as const;

export type RateSummary = {
  hits: number;
  total: number;
  rate: number | null;
};

export type HypothesisReport = {
  h1: RateSummary;
  h2: RateSummary & {
    threshold: number;
    sensitivity: Array<{ threshold: number; hits: number; rate: number | null }>;
  };
  h3: {
    threshold: number;
    groups: { paid: RateSummary; free: RateSummary };
    difference: number | null;
    excluded: number;
  };
};

const summarize = (results: boolean[]): RateSummary => {
  const hits = results.filter(Boolean).length;
  const total = results.length;
  return { hits, total, rate: total === 0 ? null : hits / total };
};

export const firstCumulativeOf = (bookFile: BookFile, dimensionId: string): number | null => {
  const values = bookFile.observations
    .filter(
      (observation) =>
        observation.dimensionId === dimensionId &&
        observation.state === 'assessed' &&
        observation.fromCumulativeChar !== null,
    )
    .map((observation) => observation.fromCumulativeChar as number);
  return values.length === 0 ? null : Math.min(...values);
};

export const firstOccurrences = (bookFile: BookFile): Record<(typeof HYPOTHESIS_DIMENSIONS)[number], number | null> => {
  const result = {} as Record<(typeof HYPOTHESIS_DIMENSIONS)[number], number | null>;
  for (const dimensionId of HYPOTHESIS_DIMENSIONS) {
    result[dimensionId] = firstCumulativeOf(bookFile, dimensionId);
  }
  return result;
};

export const completedWithinCumulative = (bookFile: BookFile, threshold: number): boolean => {
  const firsts = firstOccurrences(bookFile);
  return HYPOTHESIS_DIMENSIONS.every((dimensionId) => {
    const value = firsts[dimensionId];
    return value !== null && value <= threshold;
  });
};

export const completedWithinChapterThree = (bookFile: BookFile): boolean => {
  const thirdChapter = bookFile.chapters.find((chapter) => chapter.index === 3);
  if (!thirdChapter) return false;
  return completedWithinCumulative(bookFile, thirdChapter.cumulativeCharCount);
};

export const computeHypotheses = (input: {
  books: BookFile[];
  platforms: Platform[];
  threshold?: number;
}): HypothesisReport => {
  const threshold = input.threshold ?? H2_THRESHOLD;
  const chargeByPlatform = new Map(input.platforms.map((platform) => [platform.id, platform.chargeModel]));

  const h1 = summarize(input.books.map(completedWithinChapterThree));
  const h2 = {
    ...summarize(input.books.map((book) => completedWithinCumulative(book, threshold))),
    threshold,
    sensitivity: H2_SENSITIVITY.map((value) => ({
      threshold: value,
      ...(() => {
        const summary = summarize(input.books.map((book) => completedWithinCumulative(book, value)));
        return { hits: summary.hits, rate: summary.rate };
      })(),
    })),
  };

  const paidBooks = input.books.filter((book) => chargeByPlatform.get(book.book.platformId) === 'paid');
  const freeBooks = input.books.filter((book) => chargeByPlatform.get(book.book.platformId) === 'free');
  const paid = summarize(paidBooks.map((book) => completedWithinCumulative(book, threshold)));
  const free = summarize(freeBooks.map((book) => completedWithinCumulative(book, threshold)));
  const excluded = input.books.length - paidBooks.length - freeBooks.length;
  const difference = paid.rate === null || free.rate === null ? null : free.rate - paid.rate;

  return {
    h1,
    h2,
    h3: { threshold, groups: { paid, free }, difference, excluded },
  };
};
