import { countNonWhitespace, type CleanLine } from './text.ts';

export type ReasonCode = 'numeric-heading' | 'special-heading' | 'volume' | 'toc' | 'too-long' | 'in-body';

export type Candidate = {
  lineIndex: number;
  raw: string;
  normalized: string;
  numberValue: number | null;
  confidence: number;
  reasonCode: ReasonCode;
  accepted: boolean;
};

const CN_DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  壹: 1, 贰: 2, 叁: 3, 肆: 4, 伍: 5, 陆: 6, 柒: 7, 捌: 8, 玖: 9,
};
const CN_UNITS: Record<string, number> = {
  十: 10, 拾: 10, 百: 100, 佰: 100, 千: 1000, 仟: 1000, 万: 10000,
};

const FULLWIDTH_DIGITS = '０１２３４５６７８９';

export const parseChineseNumber = (input: string): number | null => {
  const ascii = [...input]
    .map((char) => {
      const index = FULLWIDTH_DIGITS.indexOf(char);
      return index >= 0 ? String(index) : char;
    })
    .join('');
  if (/^\d+$/.test(ascii)) return Number.parseInt(ascii, 10);
  let total = 0;
  let section = 0;
  let digit = -1;
  for (const char of ascii) {
    const d = CN_DIGITS[char];
    if (d !== undefined) {
      digit = d;
      continue;
    }
    const unit = CN_UNITS[char];
    if (unit === undefined) return null;
    if (unit === 10000) {
      section = (section + (digit < 0 ? 0 : digit)) * unit;
      total += section;
      section = 0;
      digit = -1;
    } else {
      section += (digit < 0 ? 1 : digit) * unit;
      digit = -1;
    }
  }
  const last = digit < 0 ? 0 : digit;
  return total + section + last;
};

const NUMERAL = '[0-9０-９零〇一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]+';

const NUMERIC_HEADING = new RegExp(`^第\\s*(${NUMERAL})\\s*([章节回话])\\s*(.{0,40})$`, 'u');
const VOLUME_HEADING = new RegExp(`^第\\s*(${NUMERAL})\\s*[卷部篇]\\s*(.{0,40})$`, 'u');
const SPECIAL_HEADING = /^(序章|楔子|引子|序幕|尾声|终章|后记|番外|完本感言|上架感言)\s*(.{0,30})$/u;

export const normalizeTitle = (raw: string): string =>
  raw
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/[：:]\s*/gu, ' ')
    .trim();

export const detectCandidates = (lines: CleanLine[], maxTitleLength = 40): Candidate[] => {
  const candidates: Candidate[] = [];
  for (const line of lines) {
    if (line.dropped) continue;
    const trimmed = line.text.trim();
    if (trimmed.length === 0) continue;

    const numeric = NUMERIC_HEADING.exec(trimmed);
    if (numeric) {
      const numberText = numeric[1] ?? '';
      const rest = (numeric[3] ?? '').trim();
      const value = parseChineseNumber(numberText);
      const normalized = normalizeTitle(rest.length > 0 ? rest : trimmed);
      const long = trimmed.length > maxTitleLength;
      candidates.push({
        lineIndex: line.index,
        raw: trimmed,
        normalized,
        numberValue: value,
        confidence: long ? 0.2 : 0.6,
        reasonCode: long ? 'too-long' : 'numeric-heading',
        accepted: !long,
      });
      continue;
    }

    const volume = VOLUME_HEADING.exec(trimmed);
    if (volume) {
      const rest = (volume[2] ?? '').trim();
      candidates.push({
        lineIndex: line.index,
        raw: trimmed,
        normalized: normalizeTitle(rest),
        numberValue: parseChineseNumber(volume[1] ?? ''),
        confidence: 0.3,
        reasonCode: 'volume',
        accepted: false,
      });
      continue;
    }

    if (SPECIAL_HEADING.test(trimmed) && trimmed.length <= maxTitleLength) {
      candidates.push({
        lineIndex: line.index,
        raw: trimmed,
        normalized: normalizeTitle(trimmed),
        numberValue: null,
        confidence: 0.5,
        reasonCode: 'special-heading',
        accepted: true,
      });
    }
  }
  return candidates;
};

const longestIncrementingRun = (items: Candidate[]): Candidate[] => {
  let best: Candidate[] = [];
  let current: Candidate[] = [];
  for (const item of items) {
    const previous = current.at(-1);
    const continues =
      previous !== undefined &&
      item.lineIndex - previous.lineIndex <= 2 &&
      previous.numberValue !== null &&
      item.numberValue !== null &&
      item.numberValue === previous.numberValue + 1;
    current = continues ? [...current, item] : [item];
    if (current.length > best.length) best = current;
  }
  return best;
};

export const markToc = (candidates: Candidate[], scanLines = 400): Candidate[] => {
  const early = candidates.filter((candidate) => candidate.lineIndex < scanLines);
  const run = longestIncrementingRun(early);
  // 真目录 = 连续、行距极短、序号严格 +1；重复标题造成的空章是「同号重复」，不会被误判。
  if (run.length < 6) return candidates;
  if (candidates.length < run.length * 1.2) return candidates;
  const tocRange = new Set(run.map((candidate) => candidate.lineIndex));
  return candidates.map((candidate) =>
    tocRange.has(candidate.lineIndex)
      ? { ...candidate, accepted: false, confidence: 0, reasonCode: 'toc' as const }
      : candidate,
  );
};

export const scoreSequence = (candidates: Candidate[]): Candidate[] => {
  let expected = 1;
  return candidates.map((candidate) => {
    if (!candidate.accepted || candidate.numberValue === null) return candidate;
    const matches = candidate.numberValue === expected;
    const confidence = matches ? Math.min(0.95, candidate.confidence + 0.3) : candidate.confidence;
    expected = matches ? expected + 1 : candidate.numberValue + 1;
    return { ...candidate, confidence };
  });
};

export const buildCandidates = (lines: CleanLine[], maxTitleLength = 40): Candidate[] =>
  scoreSequence(markToc(detectCandidates(lines, maxTitleLength)));

export type Chapter = {
  index: number;
  title: string;
  startLine: number;
  endLine: number;
  numberValue: number | null;
  charCount: number;
  droppedLines: number;
  body: string;
};

export type Unassigned = { lines: number; chars: number };

export type Assembly = {
  chapters: Chapter[];
  unassigned: Unassigned;
  droppedChars: number;
  inlineRemovedChars: number;
  skippedEmptyHeadings: number[];
};

export const assembleChapters = (lines: CleanLine[], candidates: Candidate[]): Assembly => {
  const accepted = candidates.filter((candidate) => candidate.accepted);
  const chapters: Chapter[] = [];
  const skippedEmptyHeadings: number[] = [];
  for (const [position, candidate] of accepted.entries()) {
    const next = accepted[position + 1];
    const startLine = candidate.lineIndex;
    const endLine = next ? next.lineIndex - 1 : lines.length - 1;
    const bodyLines: string[] = [];
    let bodyAfterTitle = 0;
    let droppedHere = 0;
    for (let i = startLine; i <= endLine; i += 1) {
      const line = lines[i];
      if (!line) continue;
      if (line.dropped) {
        if (countNonWhitespace(line.text) > 0) droppedHere += 1;
        continue;
      }
      if (line.text.length === 0) continue;
      if (i > startLine) bodyAfterTitle += 1;
      bodyLines.push(line.text);
    }
    // 空章只可能是「标题行之后紧跟同章号的重复标题」（源文件重复贴标题）；
    // 章号不同或标题自带正文时一律保留，否则会静默并入上一章。
    const duplicateHeading =
      bodyAfterTitle === 0 &&
      next !== undefined &&
      (candidate.numberValue === null ? next.normalized === candidate.normalized : next.numberValue === candidate.numberValue);
    if (duplicateHeading) {
      skippedEmptyHeadings.push(startLine);
      continue;
    }
    const body = `${bodyLines.join('\n')}\n`;
    chapters.push({
      index: chapters.length + 1,
      title: candidate.raw.slice(0, 40),
      startLine,
      endLine,
      numberValue: candidate.numberValue,
      charCount: countNonWhitespace(body),
      droppedLines: droppedHere,
      body,
    });
  }

  let droppedChars = 0;
  let inlineRemovedChars = 0;
  for (const line of lines) {
    if (line.dropped) droppedChars += countNonWhitespace(line.text);
    inlineRemovedChars += line.inlineRemovedChars;
  }

  const firstStart = chapters[0]?.startLine ?? lines.length;
  const lastEnd = chapters[chapters.length - 1]?.endLine ?? -1;
  let unassignedChars = 0;
  let unassignedLines = 0;
  for (const line of lines) {
    if (line.dropped) continue;
    const inside = line.index >= firstStart && line.index <= lastEnd;
    if (!inside) {
      unassignedChars += countNonWhitespace(line.text);
      if (line.text.trim().length > 0) unassignedLines += 1;
    }
  }

  return { chapters, unassigned: { lines: unassignedLines, chars: unassignedChars }, droppedChars, inlineRemovedChars, skippedEmptyHeadings };
};
