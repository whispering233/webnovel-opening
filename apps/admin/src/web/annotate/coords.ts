import type { BookFile } from '@webnovel/schema';

export const countNonWhitespace = (text: string): number => {
  let count = 0;
  for (const char of text) {
    if (!/\s/u.test(char)) count += 1;
  }
  return count;
};

export const computeCumulative = (input: {
  book: BookFile;
  chapterIndex: number;
  offset: number;
  chapterText: string;
}): number | null => {
  const { book, chapterIndex, offset, chapterText } = input;
  const chapter = book.chapters.find((entry) => entry.index === chapterIndex);
  if (!chapter) return null;
  if (offset < 0 || offset > chapterText.length) return null;
  const previous =
    chapterIndex === 1
      ? 0
      : book.chapters.find((entry) => entry.index === chapterIndex - 1)?.cumulativeCharCount;
  if (previous === undefined) return null;
  return previous + countNonWhitespace(chapterText.slice(0, offset));
};
