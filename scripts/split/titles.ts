import { countNonWhitespace, type CleanLine } from './text.ts';

export type ReasonCode = 'numeric-heading' | 'special-heading' | 'volume' | 'toc' | 'long-title';

export type Candidate = {
  lineIndex: number;
  raw: string;
  title: string;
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
  十: 10, 拾: 10, 廿: 20, 卅: 30, 百: 100, 佰: 100, 千: 1000, 仟: 1000, 干: 1000, 万: 10000,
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

const NUMERAL = '[0-9０-９零〇一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟廿卅干]+';

export const TITLE_BODY_LIMIT = 60;
const PERSISTED_TITLE_LIMIT = 40;
const VOLUME_TITLE_LIMIT = 40;

const NUMERIC_HEADING = new RegExp(`^第\\s*(${NUMERAL})\\s*([章节回话])\\s*(.{0,${TITLE_BODY_LIMIT}})$`, 'u');
const VOLUME_HEADING_DI = new RegExp(`^第\\s*(${NUMERAL})\\s*[卷部篇]\\s*(.{0,${VOLUME_TITLE_LIMIT}})$`, 'u');
const VOLUME_HEADING_BARE = new RegExp(`^卷\\s*(${NUMERAL})\\s*(.{0,${VOLUME_TITLE_LIMIT}})$`, 'u');
const SPECIAL_HEADING = /^(序章|楔子|引子|序幕|尾声|终章|后记|番外|完本感言|上架感言)\s*(.{0,30})$/u;

export const normalizeTitle = (raw: string): string =>
  raw
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/[：:]\s*/gu, ' ')
    .trim();

const VOLUME_SENTENCE_END = /[。！？!?；;，,]$/u;

const matchVolumeHeading = (line: string): { numberValue: number | null; title: string } | null => {
  if (VOLUME_SENTENCE_END.test(line)) return null;
  const di = VOLUME_HEADING_DI.exec(line);
  if (di) return { numberValue: parseChineseNumber(di[1] ?? ''), title: (di[2] ?? '').trim() };
  const bare = VOLUME_HEADING_BARE.exec(line);
  if (bare) return { numberValue: parseChineseNumber(bare[1] ?? ''), title: (bare[2] ?? '').trim() };
  return null;
};

export const detectCandidates = (lines: CleanLine[], maxTitleLength = PERSISTED_TITLE_LIMIT): Candidate[] => {
  const candidates: Candidate[] = [];
  for (const line of lines) {
    if (line.dropped) continue;
    const trimmed = line.text.trim();
    if (trimmed.length === 0) continue;

    const numeric = NUMERIC_HEADING.exec(trimmed);
    if (numeric) {
      const rest = (numeric[3] ?? '').trim();
      const title = rest.length > 0 ? rest : trimmed;
      const long = title.length > maxTitleLength;
      candidates.push({
        lineIndex: line.index,
        raw: trimmed,
        title,
        normalized: normalizeTitle(title),
        numberValue: parseChineseNumber(numeric[1] ?? ''),
        confidence: long ? 0.35 : 0.6,
        reasonCode: long ? 'long-title' : 'numeric-heading',
        accepted: true,
      });
      continue;
    }

    const volume = matchVolumeHeading(trimmed);
    if (volume) {
      candidates.push({
        lineIndex: line.index,
        raw: trimmed,
        title: volume.title,
        normalized: normalizeTitle(volume.title),
        numberValue: volume.numberValue,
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
        title: trimmed,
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

const MIN_TOC_ENTRIES = 6;
const TOC_LINE_GAP = 2;

const bodyCharsBetween = (lines: CleanLine[], from: number, to: number): number => {
  let chars = 0;
  for (let index = from + 1; index < to; index += 1) {
    const line = lines[index];
    if (line !== undefined) chars += countNonWhitespace(line.text);
  }
  return chars;
};

const continuesToc = (
  previous: Candidate,
  current: Candidate,
  lines: CleanLine[],
  bodyMaxChars: number,
): boolean =>
  current.lineIndex - previous.lineIndex <= TOC_LINE_GAP &&
  previous.numberValue !== null &&
  current.numberValue !== null &&
  current.numberValue === previous.numberValue + 1 &&
  bodyCharsBetween(lines, previous.lineIndex, current.lineIndex) < bodyMaxChars;

export const markToc = (candidates: Candidate[], lines: CleanLine[], bodyMaxChars: number): Candidate[] => {
  const segments: Candidate[][] = [];
  let current: Candidate[] = [];
  for (const candidate of candidates) {
    const previous = current.at(-1);
    if (previous !== undefined && continuesToc(previous, candidate, lines, bodyMaxChars)) {
      current.push(candidate);
      continue;
    }
    if (current.length >= MIN_TOC_ENTRIES) segments.push(current);
    current = [candidate];
  }
  if (current.length >= MIN_TOC_ENTRIES) segments.push(current);
  if (segments.length === 0) return candidates;
  const tocLines = new Set(segments.flat().map((candidate) => candidate.lineIndex));
  return candidates.map((candidate) =>
    tocLines.has(candidate.lineIndex)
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

export type CandidateLimits = { titleMaxLength: number; tocBodyMaxChars: number };

export const buildCandidates = (lines: CleanLine[], limits: CandidateLimits): Candidate[] =>
  scoreSequence(markToc(detectCandidates(lines, limits.titleMaxLength), lines, limits.tocBodyMaxChars));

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
      title: candidate.title.slice(0, PERSISTED_TITLE_LIMIT),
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

export type VolumeSignal = 'volume-heading' | 'chapter-number-reset' | 'special-heading-repeat';

export type VolumeBoundary = {
  lineNumber: number;
  signals: VolumeSignal[];
  detail: string;
};

export type VolumeSummary = { suspected: number; boundaries: VolumeBoundary[] };

const VOLUME_LOOKAHEAD = 5;
const BOUNDARY_MERGE_LINES = 5;
const SPECIAL_REPEAT_MIN = 2;
const SPECIAL_KEYWORD = /^(楔子|序章|尾声)/;

type BoundaryHit = { lineIndex: number; signal: VolumeSignal; detail: string };

export const detectVolumeBoundaries = (params: { candidates: Candidate[]; chapters: Chapter[] }): VolumeSummary => {
  const hits: BoundaryHit[] = [];

  const chapterCandidates = params.candidates.filter(
    (candidate) => candidate.numberValue !== null && candidate.reasonCode !== 'volume',
  );
  for (const candidate of params.candidates) {
    if (candidate.reasonCode !== 'volume') continue;
    const nearby = chapterCandidates.find(
      (other) => other.lineIndex > candidate.lineIndex && other.lineIndex - candidate.lineIndex <= VOLUME_LOOKAHEAD,
    );
    if (nearby === undefined) continue;
    hits.push({
      lineIndex: candidate.lineIndex,
      signal: 'volume-heading',
      detail: `${candidate.raw} → 其后第${nearby.lineIndex + 1}行 ${nearby.title}`,
    });
  }

  let previous: number | null = null;
  for (const chapter of params.chapters) {
    if (chapter.numberValue === null) continue;
    if (previous !== null && chapter.numberValue <= previous) {
      hits.push({
        lineIndex: chapter.startLine,
        signal: 'chapter-number-reset',
        detail: `第${chapter.startLine + 1}行章号 ${chapter.numberValue} ≤ 前一章 ${previous}`,
      });
    }
    previous = chapter.numberValue;
  }

  const specialHits = new Map<string, number[]>();
  for (const candidate of params.candidates) {
    if (candidate.reasonCode !== 'special-heading') continue;
    const keyword = SPECIAL_KEYWORD.exec(candidate.raw)?.[1];
    if (keyword === undefined) continue;
    specialHits.set(keyword, [...(specialHits.get(keyword) ?? []), candidate.lineIndex]);
  }
  for (const [keyword, lineIndexes] of specialHits) {
    if (lineIndexes.length < SPECIAL_REPEAT_MIN) continue;
    hits.push({
      lineIndex: lineIndexes[1] ?? 0,
      signal: 'special-heading-repeat',
      detail: `${keyword} 在同一文件出现 ${lineIndexes.length} 次`,
    });
  }

  const sorted = [...hits].sort((left, right) => left.lineIndex - right.lineIndex);
  const boundaries: VolumeBoundary[] = [];
  let lastLineIndex = Number.NEGATIVE_INFINITY;
  for (const hit of sorted) {
    const last = boundaries.at(-1);
    if (last !== undefined && hit.lineIndex - lastLineIndex <= BOUNDARY_MERGE_LINES) {
      if (!last.signals.includes(hit.signal)) last.signals.push(hit.signal);
      last.detail = `${last.detail}；${hit.detail}`;
      continue;
    }
    boundaries.push({ lineNumber: hit.lineIndex + 1, signals: [hit.signal], detail: hit.detail });
    lastLineIndex = hit.lineIndex;
  }

  return { suspected: boundaries.length + 1, boundaries };
};
