import { createHash } from 'node:crypto';
import type { SplitPolicy } from '../../packages/schema/src/index.ts';
import {
  assembleChapters,
  buildCandidates,
  detectVolumeBoundaries,
  TITLE_BODY_LIMIT,
  type Candidate,
  type Chapter,
  type VolumeSummary,
} from './titles.ts';
import { normalizeRawText } from '../raw/text.ts';
import { cleanLines, countNonWhitespace, garbageRatio, type CleanLine } from './text.ts';
import { computeChapterMetrics, type ChapterMetrics } from './metrics.ts';

export type { SplitPolicy };

export const RULE_VERSION = 'split-v3';

export const LIMITS = {
  maxChapters: 30,
  maxChars: 100000,
  maxSampleChars: 112000,
  maxTitleLength: 40,
  longTitleMaxLength: TITLE_BODY_LIMIT,
  tocBodyMaxChars: 20,
  unassignedTolerance: 0.005,
  shortChapter: 300,
  overlongChapter: 12000,
  medianMin: 1500,
  medianMax: 10000,
  p10Min: 800,
  p90Max: 12000,
  conservationTolerance: 0.005,
  garbageTolerance: 0.005,
} as const;

export const DEFAULT_POLICY: SplitPolicy = { dropLeadingLines: 0, excludedLines: [], manualBoundaries: [] };

export type JudgmentStatus = 'pass' | 'fail' | 'na';

export type Judgment = {
  id: string;
  label: string;
  status: JudgmentStatus;
  value: string;
  threshold: string;
};

export type ChapterRecord = {
  index: number;
  title: string;
  charCount: number;
  charLength: number;
  cumulativeCharCount: number;
  sha256: string;
  fileName: string;
  droppedLines: number;
  metrics: ChapterMetrics;
};

export type SampleFile = { fileName: string; content: string };

export type SampleResult = {
  chapters: ChapterRecord[];
  sampledCharCount: number;
  files: SampleFile[];
};

export type SampleWritePlan = {
  cleanStale: boolean;
  files: SampleFile[];
};

export const planSampleWrites = (report: SplitReport, files: SampleFile[]): SampleWritePlan =>
  report.failures.length === 0 ? { cleanStale: true, files } : { cleanStale: false, files: [] };

const percentile = (sorted: number[], ratio: number): number => {
  if (sorted.length === 0) return 0;
  const position = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * ratio)));
  return sorted[position] ?? 0;
};

export const selectSample = (chapters: Chapter[]): SampleResult => {
  const chosen: Chapter[] = [];
  let chars = 0;
  for (const chapter of chapters) {
    if (chosen.length >= LIMITS.maxChapters) break;
    chosen.push(chapter);
    chars += chapter.charCount;
    if (chosen.length === LIMITS.maxChapters || chars >= LIMITS.maxChars) break;
  }

  let cumulative = 0;
  const files: Array<{ fileName: string; content: string }> = [];
  const records: ChapterRecord[] = chosen.map((chapter, position) => {
    cumulative += chapter.charCount;
    const fileName = `${String(position + 1).padStart(2, '0')}.txt`;
    files.push({ fileName, content: chapter.body });
    return {
      index: position + 1,
      title: chapter.title,
      charCount: chapter.charCount,
      charLength: chapter.body.length,
      cumulativeCharCount: cumulative,
      sha256: createHash('sha256').update(Buffer.from(chapter.body, 'utf8')).digest('hex'),
      fileName,
      droppedLines: chapter.droppedLines,
      metrics: computeChapterMetrics(chapter.body, chapter.title),
    };
  });

  return { chapters: records, sampledCharCount: chars, files };
};

export type SplitOutcome = {
  report: SplitReport;
  files: SampleFile[];
  chapters: ChapterRecord[];
};

export type SplitReport = {
  ruleVersion: string;
  rawFileName: string;
  rawSha256: string;
  encoding: string;
  detectedBy: string;
  policy: SplitPolicy;
  counts: {
    rawLines: number;
    droppedLines: number;
    chapters: number;
    sampleChapters: number;
    skippedEmptyHeadings: number;
  };
  chars: {
    rawNonWhitespace: number;
    chapterNonWhitespace: number;
    droppedNonWhitespace: number;
    unassignedNonWhitespace: number;
    conservationError: number;
    unassignedRatio: number;
  };
  unassignedCandidates: Array<{ lineNumber: number; raw: string }>;
  volumes: VolumeSummary;
  chapterStats: {
    median: number;
    p10: number;
    p90: number;
    min: number;
    max: number;
    shortCount: number;
    overlongCount: number;
    duplicateTitles: string[];
    shortTitles: string[];
  };
  sample: { chapterCount: number; charCount: number; maxChapters: number; maxChars: number; maxSampleChars: number; qualified: boolean };
  judgments: Judgment[];
  failures: string[];
  warnings: string[];
  candidatesTruncated: boolean;
  candidates: Array<{
    lineNumber: number;
    raw: string;
    normalized: string;
    confidence: number;
    reasonCode: Candidate['reasonCode'];
    accepted: boolean;
  }>;
};

const judge = (id: string, label: string, ok: boolean, value: string, threshold: string): Judgment => ({
  id,
  label,
  status: ok ? 'pass' : 'fail',
  value,
  threshold,
});

export const formatSplitFailures = (report: Pick<SplitReport, 'failures' | 'judgments'>): string[] => {
  const failed = new Map(
    report.judgments
      .filter((item) => item.status === 'fail')
      .map((item) => [item.id, `${item.label}：${item.value}（要求 ${item.threshold}）`]),
  );
  return report.failures.map((failure) => {
    const id = failure.split(':', 1)[0] ?? '';
    return failed.get(id) ?? failure;
  });
};

const ANNOUNCEMENT = /感言|请假|公告|求票/;

type Assessment = {
  judgments: Judgment[];
  failures: string[];
  warnings: string[];
  chapterStats: SplitReport['chapterStats'];
  conservationError: number;
  chapterNonWhitespace: number;
};

const assess = (params: {
  chapters: Chapter[];
  candidates: Candidate[];
  volumes: VolumeSummary;
  rawNonWhitespace: number;
  droppedChars: number;
  warningUnassignedChars: number;
  warningUnassignedRatio: number;
  warningUnassignedLines: CleanLine[];
  unassignedCandidates: Candidate[];
  garbled: number;
  sampleChars: number;
  sampleChapterCount: number;
  skippedEmptyHeadings: number[];
  manualBoundaries: number;
}): Assessment => {
  const { chapters, candidates, rawNonWhitespace } = params;
  const acceptedNumbers = chapters.map((chapter) => chapter.numberValue).filter((value): value is number => value !== null);
  let monotonicHits = 0;
  for (let i = 1; i < acceptedNumbers.length; i += 1) {
    if ((acceptedNumbers[i] ?? 0) === (acceptedNumbers[i - 1] ?? 0) + 1) monotonicHits += 1;
  }
  const monotonicRatio = acceptedNumbers.length > 1 ? monotonicHits / (acceptedNumbers.length - 1) : 1;

  const sizes = chapters.map((chapter) => chapter.charCount).sort((a, b) => a - b);
  const median = percentile(sizes, 0.5);
  const p10 = percentile(sizes, 0.1);
  const p90 = percentile(sizes, 0.9);
  const shortChapters = chapters.filter((chapter) => chapter.charCount < LIMITS.shortChapter);
  const overlong = chapters.filter((chapter) => chapter.charCount > LIMITS.overlongChapter);

  const titleCounts = new Map<string, number>();
  for (const candidate of candidates) {
    if (!candidate.accepted) continue;
    titleCounts.set(candidate.normalized, (titleCounts.get(candidate.normalized) ?? 0) + 1);
  }
  const duplicateTitles = [...titleCounts.entries()].filter(([, count]) => count > 2).map(([title]) => title);

  const chapterNonWhitespace = chapters.reduce((sum, chapter) => sum + chapter.charCount, 0);
  const accounted = chapterNonWhitespace + params.droppedChars;
  const conservationError = rawNonWhitespace === 0 ? 0 : Math.abs(accounted - rawNonWhitespace) / rawNonWhitespace;
  const tailResidue = chapters.filter((chapter) => /本章未完|点击下一页|下一章/.test(chapter.body.slice(-200)));

  const unlabeledShort = shortChapters.filter((chapter) => !ANNOUNCEMENT.test(chapter.title));
  const shortOk = chapters.length > 0 && shortChapters.length / chapters.length <= 0.05 && unlabeledShort.length === 0;

  const judgments: Judgment[] = [
    acceptedNumbers.length > 1
      ? judge('sequence-monotonic', '序号单调递增率', monotonicRatio >= 0.95, `${(monotonicRatio * 100).toFixed(1)}%`, '≥95%')
      : { id: 'sequence-monotonic', label: '序号单调递增率', status: 'na', value: '无编号标题', threshold: '≥95%' },
    judge('median', '每章非空白字符中位数', median >= LIMITS.medianMin && median <= LIMITS.medianMax, String(median), `${LIMITS.medianMin}–${LIMITS.medianMax}`),
    judge('p10', 'P10', p10 >= LIMITS.p10Min, String(p10), `≥${LIMITS.p10Min}`),
    judge('p90', 'P90', p90 <= LIMITS.p90Max, String(p90), `≤${LIMITS.p90Max}`),
    judge(
      'short-chapters',
      '短章',
      shortOk,
      `${shortChapters.length}/${chapters.length}，非闲话短章 ${unlabeledShort.length}`,
      '占比 ≤5% 且短章标题均命中感言/请假/公告/求票',
    ),
    judge('overlong', '超长章', overlong.length === 0, String(overlong.length), '0'),
    judge('duplicate-titles', '重复标题数', duplicateTitles.length === 0, String(duplicateTitles.length), '每标题 ≤2 次'),
    judge('conservation', '切章前缀守恒误差', conservationError <= LIMITS.conservationTolerance, `${(conservationError * 100).toFixed(3)}%`, `≤${LIMITS.conservationTolerance * 100}%`),
    judge('chapter-tail', '章末残留', tailResidue.length === 0, String(tailResidue.length), '0 处'),
    judge(
      'sample-qualified',
      '样本合格判据',
      params.sampleChapterCount === LIMITS.maxChapters || params.sampleChars >= LIMITS.maxChars,
      `${params.sampleChapterCount} 章 / ${params.sampleChars} 字`,
      `${LIMITS.maxChapters} 章 OR ≥${LIMITS.maxChars} 字`,
    ),
    judge('sample-cap', '样本上限', params.sampleChars <= LIMITS.maxSampleChars, String(params.sampleChars), `≤${LIMITS.maxSampleChars}`),
  ];

  const failures = judgments.filter((item) => item.status === 'fail').map((item) => `${item.id}: ${item.value} (${item.threshold})`);
  if (chapters.length === 0) failures.push('未识别到任何章节');

  const warnings: string[] = [];
  if (unlabeledShort.length > 0) {
    warnings.push(`${unlabeledShort.length} 个短章标题未命中闲话词：${unlabeledShort.slice(0, 5).map((chapter) => `第${chapter.startLine + 1}行 ${chapter.title}`).join(' / ')}`);
  }
  if (params.warningUnassignedChars > 0) {
    const samples = params.warningUnassignedLines
      .slice(0, 5)
      .map((line) => `第${line.index + 1}行 ${line.text.trim().slice(0, 30)}`)
      .join(' / ');
    warnings.push(
      `章节区间外有 ${params.warningUnassignedChars} 个非空白字符（占切章前缀 ${(params.warningUnassignedRatio * 100).toFixed(3)}%，容差 ${LIMITS.unassignedTolerance * 100}%）：${samples}；如为前言/设定注，可加入人工排除清单后重切`,
    );
  }
  if (params.warningUnassignedRatio > LIMITS.unassignedTolerance && params.unassignedCandidates.length > 0) {
    const listed = params.unassignedCandidates
      .slice(0, 10)
      .map((candidate) => `第${candidate.lineIndex + 1}行 ${candidate.raw.slice(0, 30)}`)
      .join(' / ');
    warnings.push(`区间外候选行 ${params.unassignedCandidates.length} 条（超出 ${LIMITS.unassignedTolerance * 100}% 容差）：${listed}`);
  }
  if (params.volumes.boundaries.length > 0) {
    const lines = params.volumes.boundaries.slice(0, 5).map((boundary) => boundary.lineNumber).join('、');
    warnings.push(
      `疑似 ${params.volumes.suspected} 卷合订：${params.volumes.boundaries.length} 处卷边界（行 ${lines}），工具不拆卷，请按报告拆成多本逐本重跑`,
    );
  }
  if (params.skippedEmptyHeadings.length > 0) {
    warnings.push(`${params.skippedEmptyHeadings.length} 个标题行之后紧跟另一个标题行，判为空标题已跳过：第 ${params.skippedEmptyHeadings.slice(0, 5).map((line) => line + 1).join('、')} 行`);
  }
  const longTitled = candidates.filter((candidate) => candidate.reasonCode === 'long-title');
  if (longTitled.length > 0) {
    warnings.push(
      `${longTitled.length} 个候选标题体在 ${LIMITS.maxTitleLength + 1}–${LIMITS.longTitleMaxLength} 字之间，已接受但置信度 0.35（long-title）：${longTitled.slice(0, 3).map((candidate) => `第${candidate.lineIndex + 1}行`).join('、')}`,
    );
  }
  if (params.manualBoundaries > 0) {
    warnings.push(`${params.manualBoundaries} 条 manualBoundaries 尚未生效（本版只消费 dropLeadingLines 与 excludedLines）`);
  }
  if (params.garbled > LIMITS.garbageTolerance) {
    warnings.push(`编码判定可能错误：${(params.garbled * 100).toFixed(2)}% 字符无法解码，请人工确认`);
  }
  if (chapters.length > 0 && chapters.length < 5) {
    warnings.push(`只识别到 ${chapters.length} 章，编码或标题格式可能判断错误`);
  }

  return {
    judgments,
    failures,
    warnings,
    conservationError,
    chapterNonWhitespace,
    chapterStats: {
      median,
      p10,
      p90,
      min: sizes[0] ?? 0,
      max: sizes.at(-1) ?? 0,
      shortCount: shortChapters.length,
      overlongCount: overlong.length,
      duplicateTitles,
      shortTitles: shortChapters.slice(0, 20).map((chapter) => `第${chapter.startLine + 1}行 ${chapter.title} (${chapter.charCount}字)`),
    },
  };
};

const applyPolicy = (lines: CleanLine[], policy: SplitPolicy): CleanLine[] => {
  const excluded = new Set(policy.excludedLines);
  return lines.map((line) => {
    const byPolicy = line.index < policy.dropLeadingLines || excluded.has(line.index + 1);
    if (!byPolicy || line.dropped) return line;
    return { ...line, dropped: true, dropCode: 'policy', inlineRemovedChars: 0 };
  });
};

export const runSplit = (params: {
  buffer: Uint8Array;
  rawFileName: string;
  policy?: SplitPolicy;
  keepCandidates?: number;
}): SplitOutcome => {
  const policy = params.policy ?? DEFAULT_POLICY;
  let decodedText: string;
  try {
    decodedText = new TextDecoder('utf-8', { fatal: true }).decode(params.buffer);
  } catch (error) {
    throw new Error(`data:split 只接受 raw 清洗后的 UTF-8 底稿：${(error as Error).message}`);
  }
  const normalized = normalizeRawText(decodedText);
  const rawLines = normalized.split('\n');
  const lines = applyPolicy(cleanLines(rawLines), policy);
  const limits = { titleMaxLength: LIMITS.maxTitleLength, tocBodyMaxChars: LIMITS.tocBodyMaxChars };

  const initialCandidates = buildCandidates(lines, limits);
  const initialAssembly = assembleChapters(lines, initialCandidates);
  const prefixChapters: Chapter[] = [];
  let prefixChars = 0;
  for (const chapter of initialAssembly.chapters) {
    if (prefixChapters.length >= LIMITS.maxChapters) break;
    prefixChapters.push(chapter);
    prefixChars += chapter.charCount;
    if (prefixChapters.length === LIMITS.maxChapters || prefixChars >= LIMITS.maxChars) break;
  }
  const prefixEndLine = prefixChapters.length > 0 ? (prefixChapters.at(-1)?.endLine ?? lines.length - 1) : lines.length - 1;
  const prefixLines = lines.slice(0, Math.max(0, prefixEndLine + 1));
  const candidates = buildCandidates(prefixLines, limits);
  const assembly = assembleChapters(prefixLines, candidates);
  const volumes = detectVolumeBoundaries({ candidates, chapters: assembly.chapters });
  const sample = selectSample(assembly.chapters);

  const rawNonWhitespace = prefixLines.reduce((sum, line) => sum + countNonWhitespace(line.text), 0);
  const firstStart = assembly.chapters[0]?.startLine ?? 0;
  const lastEnd = assembly.chapters[assembly.chapters.length - 1]?.endLine ?? -1;
  const outsideCandidates =
    assembly.chapters.length === 0
      ? []
      : candidates.filter((candidate) => candidate.lineIndex < firstStart || candidate.lineIndex > lastEnd);
  const unassignedRatio = rawNonWhitespace === 0 ? 0 : assembly.unassigned.chars / rawNonWhitespace;
  const rangeStart = assembly.chapters[0]?.startLine ?? prefixLines.length;
  const rangeEnd = assembly.chapters.at(-1)?.endLine ?? -1;
  const outsideLines = prefixLines.filter(
    (line) => !line.dropped && line.text.trim().length > 0 && (line.index < rangeStart || line.index > rangeEnd),
  );
  const firstOutsideLine = outsideLines[0];
  const titleHeaderLine =
    assembly.chapters.length > 0 &&
    firstOutsideLine !== undefined &&
    firstOutsideLine.index < rangeStart &&
    /^《[^》]{1,40}》$/u.test(firstOutsideLine.text.trim())
      ? firstOutsideLine
      : null;
  const titleHeaderChars = titleHeaderLine === null ? 0 : countNonWhitespace(titleHeaderLine.text);
  const warningUnassignedChars = assembly.unassigned.chars - titleHeaderChars;
  const warningUnassignedRatio = rawNonWhitespace === 0 ? 0 : warningUnassignedChars / rawNonWhitespace;
  const warningUnassignedLines = titleHeaderLine === null ? outsideLines : outsideLines.filter((line) => line !== titleHeaderLine);

  const assessment = assess({
    chapters: assembly.chapters,
    candidates,
    volumes,
    rawNonWhitespace,
    droppedChars: assembly.droppedChars,
    warningUnassignedChars,
    warningUnassignedRatio,
    warningUnassignedLines,
    unassignedCandidates: outsideCandidates,
    garbled: garbageRatio(normalized),
    sampleChars: sample.sampledCharCount,
    sampleChapterCount: sample.chapters.length,
    skippedEmptyHeadings: assembly.skippedEmptyHeadings,
    manualBoundaries: policy.manualBoundaries.length,
  });

  const keep = params.keepCandidates ?? 4000;

  const report: SplitReport = {
    ruleVersion: RULE_VERSION,
    rawFileName: params.rawFileName,
    rawSha256: createHash('sha256').update(params.buffer).digest('hex'),
    encoding: 'utf-8',
    detectedBy: 'utf8-fatal-probe',
    policy,
    counts: {
      rawLines: prefixLines.length,
      droppedLines: prefixLines.filter((line) => line.dropped).length,
      chapters: assembly.chapters.length,
      sampleChapters: sample.chapters.length,
      skippedEmptyHeadings: assembly.skippedEmptyHeadings.length,
    },
    chars: {
      rawNonWhitespace,
      chapterNonWhitespace: assessment.chapterNonWhitespace,
      droppedNonWhitespace: assembly.droppedChars,
      unassignedNonWhitespace: assembly.unassigned.chars,
      conservationError: assessment.conservationError,
      unassignedRatio,
    },
    unassignedCandidates:
      warningUnassignedRatio > LIMITS.unassignedTolerance
        ? outsideCandidates.map((candidate) => ({ lineNumber: candidate.lineIndex + 1, raw: candidate.raw }))
        : [],
    volumes,
    chapterStats: assessment.chapterStats,
    sample: {
      chapterCount: sample.chapters.length,
      charCount: sample.sampledCharCount,
      maxChapters: LIMITS.maxChapters,
      maxChars: LIMITS.maxChars,
      maxSampleChars: LIMITS.maxSampleChars,
      qualified: sample.chapters.length === LIMITS.maxChapters || sample.sampledCharCount >= LIMITS.maxChars,
    },
    judgments: assessment.judgments,
    failures: assessment.failures,
    warnings: assessment.warnings,
    candidatesTruncated: candidates.length > keep,
    candidates: candidates.slice(0, keep).map((candidate) => ({
      lineNumber: candidate.lineIndex + 1,
      raw: candidate.raw,
      normalized: candidate.normalized,
      confidence: Number(candidate.confidence.toFixed(2)),
      reasonCode: candidate.reasonCode,
      accepted: candidate.accepted,
    })),
  };

  return { report, files: sample.files, chapters: sample.chapters };
};
