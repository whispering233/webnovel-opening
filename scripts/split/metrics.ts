import { countNonWhitespace } from './text.ts';

export type ChapterMetrics = {
  dialogueRatio: number;
  paragraphCount: number;
  avgSentenceLength: number;
  sceneCount: number | null;
  endsWithHook: boolean;
};

const HEADING_PATTERN = /^第\s*[0-9０-９零〇一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟廿卅干]+\s*[章节回话]/u;
const QUOTE_PATTERN = /[“「『]([^”」』]*)[”」』]/gu;
const SENTENCE_SPLIT = /[。！？!?…]+/u;
const HOOK_END_PATTERN = /(?:[？?]|…|\.{3}|——)[”」』]?$/u;

const bodyParagraphs = (body: string, title: string): string[] => {
  const lines = body
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const first = lines[0];
  if (first !== undefined && (first === title || first.startsWith(title) || HEADING_PATTERN.test(first))) {
    lines.shift();
  }
  return lines;
};

const dialogueCharacters = (text: string): number => {
  let count = 0;
  for (const match of text.matchAll(QUOTE_PATTERN)) {
    count += countNonWhitespace(match[1] ?? '');
  }
  return count;
};

export const computeChapterMetrics = (body: string, title: string): ChapterMetrics => {
  const paragraphs = bodyParagraphs(body, title);
  const content = paragraphs.join('\n');
  const totalChars = countNonWhitespace(content);
  const dialogue = dialogueCharacters(content);
  const sentences = content
    .split(SENTENCE_SPLIT)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
  const sentenceChars = sentences.reduce((sum, sentence) => sum + countNonWhitespace(sentence), 0);
  const last = paragraphs.at(-1) ?? '';
  return {
    dialogueRatio: totalChars === 0 ? 0 : Number((dialogue / totalChars).toFixed(3)),
    paragraphCount: paragraphs.length,
    avgSentenceLength: sentences.length === 0 ? 0 : Number((sentenceChars / sentences.length).toFixed(1)),
    sceneCount: null,
    endsWithHook: HOOK_END_PATTERN.test(last),
  };
};
