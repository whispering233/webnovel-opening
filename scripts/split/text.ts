export const ENCODINGS = ['utf-8', 'gb18030', 'utf-16le'] as const;
export type Encoding = (typeof ENCODINGS)[number];
export type DetectedBy = 'bom' | 'utf8-fatal-probe' | 'gb18030-fallback' | 'cli-override';

export type DecodedText = {
  text: string;
  encoding: Encoding;
  detectedBy: DetectedBy;
};

const hasBom = (buf: Uint8Array, bytes: number[]): boolean =>
  bytes.every((byte, index) => buf[index] === byte);

export const decodeBuffer = (buf: Uint8Array, forcedEncoding?: Encoding | null): DecodedText => {
  if (forcedEncoding) {
    return { text: new TextDecoder(forcedEncoding).decode(buf), encoding: forcedEncoding, detectedBy: 'cli-override' };
  }
  if (hasBom(buf, [0xef, 0xbb, 0xbf])) {
    return { text: new TextDecoder('utf-8').decode(buf.subarray(3)), encoding: 'utf-8', detectedBy: 'bom' };
  }
  if (hasBom(buf, [0xff, 0xfe])) {
    return { text: new TextDecoder('utf-16le').decode(buf.subarray(2)), encoding: 'utf-16le', detectedBy: 'bom' };
  }
  if (hasBom(buf, [0xfe, 0xff])) {
    throw new Error('暂不支持 UTF-16BE 文本，请先转换为 UTF-8 或 GB18030');
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'utf-8', detectedBy: 'utf8-fatal-probe' };
  } catch {
    return { text: new TextDecoder('gb18030').decode(buf), encoding: 'gb18030', detectedBy: 'gb18030-fallback' };
  }
};

const INVISIBLE = /[\uFEFF\u200B\u200C\u200D\u00AD\u2060\u200E\u200F]/g;

export const normalizeText = (text: string): string =>
  text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u2028/g, '\n')
    .normalize('NFC')
    .replace(INVISIBLE, '');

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

export type DropCode =
  | 'nav'
  | 'url'
  | 'ad'
  | 'watermark'
  | 'author-note'
  | 'separator'
  | 'policy';

export type CleanLine = {
  index: number;
  text: string;
  dropped: boolean;
  dropCode: DropCode | null;
  inlineRemovedChars: number;
};

const DROP_RULES: Array<{ code: DropCode; test: (line: string) => boolean }> = [
  { code: 'separator', test: (line) => /^[-=*_]{4,}$/.test(line) || (line.length <= 60 && /^[-=*_]{3,}/.test(line) && /[-=*_]{3,}$/.test(line)) },
  { code: 'ad', test: (line) => /本章未完|点击下一页|继续阅读|手机用户请浏览|天才一秒记住|一秒记住本站|请记住本书首发|首发域名|笔趣阁|UU看书|uu看书|爱下电子书|新笔趣|顶点小说|全本小说网/.test(line) },
  { code: 'nav', test: (line) => /^(目录|返回目录|上一章|下一章|章节目录|加入书签)\s*$/u.test(line) },
  { code: 'watermark', test: (line) => /^(?:\s*[（(]?本章完[）)]?)\s*$/u.test(line) },
  { code: 'author-note', test: (line) => /^(?:作者的话|ps[:：]|PS[:：]|求票|求收藏|求推荐)/u.test(line) },
];

const INLINE_RULES: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /\s*[（(]?\s*本章未完[，,]?\s*请点击下一页继续阅读\s*[）)]?/gu, replacement: '' },
  { pattern: /https?:\/\/\S+/gu, replacement: '' },
  { pattern: /www\.\S+/gu, replacement: '' },
  { pattern: /[（(]?\s*天才一秒记住本站地址\s*[^）)]*[）)]?/gu, replacement: '' },
];

export const isUrlOnlyLine = (line: string): boolean => {
  const trimmed = line.trim();
  return trimmed.length <= 60 && /https?:\/\/|www\.|\.com|\.net|\.org|\.cc/i.test(trimmed);
};

export const cleanLines = (rawLines: string[]): CleanLine[] =>
  rawLines.map((raw, index) => {
    // 段首/段尾的空白（含全角空格 U+3000、不换行空格 U+00A0）一律剥除，
    // 让同一内容不因排版空格产生不同指纹。
    const text = raw.trim();
    if (text.length === 0) {
      return { index, text: '', dropped: false, dropCode: null, inlineRemovedChars: 0 };
    }
    if (isUrlOnlyLine(text)) {
      return { index, text, dropped: true, dropCode: 'url', inlineRemovedChars: 0 };
    }
    const rule = DROP_RULES.find((item) => item.test(text));
    if (rule) {
      return { index, text, dropped: true, dropCode: rule.code, inlineRemovedChars: 0 };
    }
    let replaced = text;
    for (const inline of INLINE_RULES) replaced = replaced.replace(inline.pattern, inline.replacement);
    return {
      index,
      text: replaced,
      dropped: false,
      dropCode: null,
      inlineRemovedChars: countNonWhitespace(text) - countNonWhitespace(replaced),
    };
  });
