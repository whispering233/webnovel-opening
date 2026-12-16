export const countNonWhitespace = (text: string): number => {
  let count = 0;
  for (const char of text) {
    if (!/\s/u.test(char)) count += 1;
  }
  return count;
};

const BAD_CHAR = /[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

export const garbageRatio = (text: string): number => {
  let bad = 0;
  let total = 0;
  for (const char of text) {
    total += 1;
    if (BAD_CHAR.test(char)) bad += 1;
  }
  return total === 0 ? 0 : bad / total;
};

export type DropCode = 'policy';

export type CleanLine = {
  index: number;
  text: string;
  dropped: boolean;
  dropCode: DropCode | null;
  inlineRemovedChars: number;
};

export const cleanLines = (rawLines: string[]): CleanLine[] =>
  rawLines.map((raw, index) => {
    const text = raw.trim();
    return { index, text, dropped: false, dropCode: null, inlineRemovedChars: 0 };
  });
