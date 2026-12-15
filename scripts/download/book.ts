import { join } from 'node:path';
import {
  appendAttempt,
  emptyMeta,
  emptyRange,
  readAcquisitionMeta,
  writeAcquisitionMeta,
  type AcquisitionAttempt,
  type AcquisitionMeta,
  type DownloadSource,
} from '../acquisition-meta.ts';
import { countNonWhitespace, decodeBuffer } from '../split/text.ts';
import {
  NUMERAL,
  sha256Bytes,
  sha256Text,
  type PageFetcher,
} from './common.ts';
import { downloadQidian } from './qidian.ts';
import { downloadQishuxia } from './qishuxia.ts';

export type DownloadFileDeps = {
  rawDir: string;
  readText: (path: string) => string | null;
  readBytes: (path: string) => Uint8Array | null;
  writeTextAtomic: (path: string, content: string) => void;
  writeBytesAtomic: (path: string, bytes: Uint8Array) => void;
  now: () => string;
  log: (message: string) => void;
};

export type DownloadProgressEvent = {
  phase: 'preparing' | 'catalog' | 'downloading' | 'writing';
  message: string;
  current: number;
  total: number;
};

export type WebDownloadInput = {
  bookId: string;
  source: 'qidian' | 'qishuxia';
  sourceUrl: string;
  files: DownloadFileDeps;
  fetcher: PageFetcher;
  onProgress?: (event: DownloadProgressEvent) => void;
};

export type ManualDownloadInput = {
  bookId: string;
  filePath: string;
  files: DownloadFileDeps;
};

export type DownloadOutcome = {
  ok: boolean;
  meta: AcquisitionMeta;
  rawPath: string;
  error?: string;
};

const metaPathFor = (files: DownloadFileDeps, bookId: string): string => join(files.rawDir, `${bookId}.meta.json`);
const rawPathFor = (files: DownloadFileDeps, bookId: string): string => join(files.rawDir, `${bookId}.txt`);

const countManualChapters = (text: string): number => {
  const pattern = new RegExp(`^\\s*第\\s*${NUMERAL}\\s*[章节回话]`, 'gmu');
  return [...text.matchAll(pattern)].length;
};

const failOutcome = (input: {
  bookId: string;
  source: DownloadSource;
  sourceUrl: string | null;
  files: DownloadFileDeps;
  action: 'download' | 'import';
  error: string;
}): DownloadOutcome => {
  const { bookId, source, sourceUrl, files, action, error } = input;
  const metaPath = metaPathFor(files, bookId);
  const rawPath = rawPathFor(files, bookId);
  const existing = readAcquisitionMeta(metaPath, files.readText);
  const now = files.now();
  const attempt: AcquisitionAttempt = {
    at: now,
    action,
    source,
    outcome: 'failed',
    status: existing?.status ?? 'unqualified',
    reason: error,
  };
  const meta = existing
    ? appendAttempt(existing, attempt)
    : { ...emptyMeta({ bookId, source, sourceUrl, fetchedAt: now, reason: `下载失败：${error}` }), attempts: [attempt] };
  writeAcquisitionMeta(metaPath, meta, files.writeTextAtomic);
  files.log(`[FAIL] ${error}`);
  return { ok: false, meta, rawPath, error };
};

export const runWebDownload = async (input: WebDownloadInput): Promise<DownloadOutcome> => {
  const { bookId, source, sourceUrl, files, fetcher, onProgress } = input;
  const metaPath = metaPathFor(files, bookId);
  const rawPath = rawPathFor(files, bookId);
  const existing = readAcquisitionMeta(metaPath, files.readText);
  try {
    onProgress?.({ phase: 'preparing', message: '正在准备抓取…', current: 0, total: 0 });
    const result =
      source === 'qidian'
        ? await downloadQidian({ sourceUrl, fetcher, onProgress })
        : await downloadQishuxia({ sourceUrl, fetcher, onProgress });
    if (result.chapters.length === 0) {
      return failOutcome({
        bookId,
        source,
        sourceUrl,
        files,
        action: 'download',
        error: `未获取到免费正文章：${result.range.stoppedAt ?? '未知原因'}`,
      });
    }
    onProgress?.({
      phase: 'writing',
      message: '正在写入本地 raw 与状态文件…',
      current: result.chapters.length,
      total: result.chapters.length,
    });
    const now = files.now();
    const rawSha256 = sha256Text(result.rawText);
    const reason = `已下载 ${result.chapters.length} 章，待切章`;
    const attempt: AcquisitionAttempt = {
      at: now,
      action: 'download',
      source,
      outcome: 'success',
      status: 'unqualified',
      reason,
    };
    const meta: AcquisitionMeta = {
      bookId,
      source,
      sourceUrl,
      fetchedAt: now,
      rawSha256,
      rawFileName: `${bookId}.txt`,
      range: result.range,
      status: 'unqualified',
      reason,
      attempts: [...(existing?.attempts ?? []), attempt],
    };
    files.writeTextAtomic(rawPath, result.rawText);
    writeAcquisitionMeta(metaPath, meta, files.writeTextAtomic);
    files.log(`已写入 ${rawPath}（${result.chapters.length} 章，${result.range.downloadedCharCount} 字；停止：${result.range.stoppedAt ?? '—'}）`);
    return { ok: true, meta, rawPath };
  } catch (error) {
    return failOutcome({
      bookId,
      source,
      sourceUrl,
      files,
      action: 'download',
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

export const runManualImport = (input: ManualDownloadInput): DownloadOutcome => {
  const { bookId, filePath, files } = input;
  const metaPath = metaPathFor(files, bookId);
  const rawPath = rawPathFor(files, bookId);
  const existing = readAcquisitionMeta(metaPath, files.readText);
  try {
    const bytes = files.readBytes(filePath);
    if (bytes === null || bytes.length === 0) {
      return failOutcome({ bookId, source: 'manual', sourceUrl: null, files, action: 'import', error: `导入文件不存在或为空：${filePath}` });
    }
    const decoded = decodeBuffer(bytes);
    const chapterCount = countManualChapters(decoded.text);
    const charCount = countNonWhitespace(decoded.text);
    const now = files.now();
    const rawSha256 = sha256Bytes(bytes);
    const reason = `已导入，待切章`;
    const attempt: AcquisitionAttempt = {
      at: now,
      action: 'import',
      source: 'manual',
      outcome: 'success',
      status: 'unqualified',
      reason,
    };
    const meta: AcquisitionMeta = {
      bookId,
      source: 'manual',
      sourceUrl: null,
      fetchedAt: now,
      rawSha256,
      rawFileName: `${bookId}.txt`,
      range: {
        ...emptyRange(),
        stoppedAt: '人工导入',
        downloadedChapters: chapterCount,
        downloadedCharCount: charCount,
      },
      status: 'unqualified',
      reason,
      attempts: [...(existing?.attempts ?? []), attempt],
    };
    files.writeBytesAtomic(rawPath, bytes);
    writeAcquisitionMeta(metaPath, meta, files.writeTextAtomic);
    files.log(`已导入 ${rawPath}（${chapterCount} 章，${charCount} 字，待切章）`);
    return { ok: true, meta, rawPath };
  } catch (error) {
    return failOutcome({
      bookId,
      source: 'manual',
      sourceUrl: null,
      files,
      action: 'import',
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
