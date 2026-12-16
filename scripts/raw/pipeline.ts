import { countNonWhitespace, decodeRawBuffer, normalizeRawText, type RawEncoding } from './text.ts';
import { resolveRawCleanProfile } from './rules.ts';

export const RAW_CLEAN_RULE_VERSION = 'raw-clean-v1';

export type RawCleanRuleHit = { id: string; hits: number };

export type RawCleanReport = {
  ruleVersion: string;
  profileId: string;
  encoding: RawEncoding;
  detectedBy: 'bom' | 'utf8-fatal-probe' | 'gb18030-fallback' | 'cli-override';
  counts: {
    droppedLines: number;
    inlineRemovedChars: number;
    headingNormalized: number;
  };
  ruleHits: RawCleanRuleHit[];
};

export type RawCleanInput = {
  bytes: Uint8Array;
  source?: string;
  profileId?: string;
  forcedEncoding?: RawEncoding | null;
};

export type RawCleanResult = {
  text: string;
  report: RawCleanReport;
};

const countMatches = (text: string, pattern: RegExp): number => [...text.matchAll(pattern)].length;

const replaceAll = (text: string, pattern: RegExp, replacement: string): string => text.replace(pattern, replacement);

export const runRawCleaning = (input: RawCleanInput): RawCleanResult => {
  const profile = resolveRawCleanProfile({ source: input.source, profileId: input.profileId });
  const decoded = decodeRawBuffer(input.bytes, input.forcedEncoding ?? null);
  const normalized = normalizeRawText(decoded.text);
  const rawLines = normalized.split('\n');
  const hits = new Map<string, number>();
  const recordHit = (id: string, count = 1): void => {
    hits.set(id, (hits.get(id) ?? 0) + count);
  };
  const outputLines: string[] = [];
  let droppedLines = 0;
  let inlineRemovedChars = 0;
  let headingNormalized = 0;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (trimmed === '') {
      outputLines.push('');
      continue;
    }
    const dropRule = profile.dropLineRules.find((rule) => rule.test(trimmed));
    if (dropRule) {
      droppedLines += 1;
      recordHit(dropRule.id);
      continue;
    }
    let line = trimmed;
    for (const rule of profile.inlineRules) {
      const matches = countMatches(line, rule.pattern);
      if (matches === 0) continue;
      const next = replaceAll(line, rule.pattern, rule.replacement);
      inlineRemovedChars += countNonWhitespace(line) - countNonWhitespace(next);
      recordHit(rule.id, matches);
      line = next.trim();
    }
    for (const rule of profile.headingRules) {
      const next = rule.normalize(line);
      if (next === null || next === line) continue;
      line = next;
      headingNormalized += 1;
      recordHit(rule.id);
      break;
    }
    outputLines.push(line);
  }

  let text = outputLines.join('\n');
  if (text.length > 0 && !text.endsWith('\n')) text += '\n';

  return {
    text,
    report: {
      ruleVersion: RAW_CLEAN_RULE_VERSION,
      profileId: profile.id,
      encoding: decoded.encoding,
      detectedBy: decoded.detectedBy,
      counts: { droppedLines, inlineRemovedChars, headingNormalized },
      ruleHits: [...hits.entries()].map(([id, count]) => ({ id, hits: count })),
    },
  };
};
