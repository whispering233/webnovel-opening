export const RAW_ENCODINGS = ['utf-8', 'gb18030', 'utf-16le'] as const;
export type RawEncoding = (typeof RAW_ENCODINGS)[number];
export type RawDetectedBy = 'bom' | 'utf8-fatal-probe' | 'gb18030-fallback' | 'cli-override';

export type RawDecodedText = {
  text: string;
  encoding: RawEncoding;
  detectedBy: RawDetectedBy;
};

const hasBom = (buf: Uint8Array, bytes: number[]): boolean =>
  bytes.every((byte, index) => buf[index] === byte);

export const decodeRawBuffer = (buf: Uint8Array, forcedEncoding?: RawEncoding | null): RawDecodedText => {
  if (forcedEncoding) {
    if (!RAW_ENCODINGS.includes(forcedEncoding)) {
      throw new Error(`不支持的编码：${String(forcedEncoding)}（只接受 ${RAW_ENCODINGS.join(' / ')}）`);
    }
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

export const normalizeRawText = (text: string): string =>
  text
    .replace(/\r+\n/g, '\n')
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
