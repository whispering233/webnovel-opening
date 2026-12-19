import { basename, join } from 'node:path';
import {
  appendAttempt,
  emptyMeta,
  readAcquisitionMeta,
  writeAcquisitionMeta,
  type AcquisitionAttempt,
  type AcquisitionMeta,
  type DownloadSource,
} from '../acquisition-meta.ts';
import { runRawCleaning, type RawEncoding } from '../raw/index.ts';
import { sha256Bytes, sha256Text } from './common.ts';
import { DOWNLOAD } from './config.ts';
import { resolveDownloadSource } from './sources.ts';
import {
  DownloadAdapterError,
  type DownloadErrorKind,
  type DownloadNetwork,
  type DownloadProgressEvent,
  type DownloadSourceAdapter,
} from './types.ts';

export type DownloadFileDeps = {
  rawDir: string;
  readText: (path: string) => string | null;
  readBytes: (path: string) => Uint8Array | null;
  writeTextAtomic: (path: string, content: string) => void;
  writeBytesAtomic: (path: string, bytes: Uint8Array) => void;
  now: () => string;
  log: (message: string) => void;
};

export type WebDownloadInput = {
  bookId: string;
  source: string;
  sourceUrl: string;
  files: DownloadFileDeps;
  network: DownloadNetwork;
  forcedEncoding?: RawEncoding | null;
  onProgress?: (event: DownloadProgressEvent) => void;
  downloadAdapters?: DownloadSourceAdapter[];
};

export type ManualDownloadInput = {
  bookId: string;
  filePath: string;
  files: DownloadFileDeps;
  forcedEncoding?: RawEncoding | null;
};

export type ManualBytesInput = {
  bookId: string;
  fileName: string | null;
  bytes: Uint8Array;
  origin: 'upload' | 'import';
  files: DownloadFileDeps;
  forcedEncoding?: RawEncoding | null;
};

export type DownloadOutcome = {
  ok: boolean;
  meta: AcquisitionMeta;
  rawPath: string;
  sourcePath: string;
  error?: string;
  errorKind?: DownloadErrorKind;
  retryAfterSeconds?: number | null;
};

export type CleanSourceOutcome = {
  ok: boolean;
  meta: AcquisitionMeta | null;
  rawPath: string;
  error?: string;
};

export const metaPathFor = (files: DownloadFileDeps, bookId: string): string => join(files.rawDir, `${bookId}.meta.json`);
export const rawPathFor = (files: DownloadFileDeps, bookId: string): string => join(files.rawDir, `${bookId}.txt`);
export const sourcePathFor = (files: DownloadFileDeps, bookId: string): string => join(files.rawDir, `${bookId}.source`);

const readExistingMeta = (files: DownloadFileDeps, bookId: string): AcquisitionMeta | null => {
  try {
    return readAcquisitionMeta(metaPathFor(files, bookId), files.readText);
  } catch {
    return null;
  }
};

const failOutcome = (input: {
  bookId: string;
  source: DownloadSource;
  sourceUrl: string | null;
  files: DownloadFileDeps;
  action: 'download' | 'import';
  error: string;
  existing: AcquisitionMeta | null;
  errorKind?: DownloadErrorKind;
  retryAfterSeconds?: number | null;
}): DownloadOutcome => {
  const { bookId, source, sourceUrl, files, action, error, existing } = input;
  const metaPath = metaPathFor(files, bookId);
  const rawPath = rawPathFor(files, bookId);
  const sourcePath = sourcePathFor(files, bookId);
  const now = files.now();
  const attempt: AcquisitionAttempt = {
    at: now,
    action,
    source,
    outcome: 'failed',
    status: existing?.status ?? 'unqualified',
    reason: error,
  };
  const failureLabel = action === 'import' ? '导入失败' : '获取失败';
  const meta = existing
    ? appendAttempt(existing, attempt)
    : { ...emptyMeta({ bookId, source, sourceUrl, fetchedAt: now, reason: `${failureLabel}：${error}` }), attempts: [attempt] };
  writeAcquisitionMeta(metaPath, meta, files.writeTextAtomic);
  files.log(`[FAIL] ${error}`);
  return {
    ok: false,
    meta,
    rawPath,
    sourcePath,
    error,
    ...(input.errorKind === undefined ? {} : { errorKind: input.errorKind }),
    ...(input.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: input.retryAfterSeconds }),
  };
};

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const runWebDownload = async (input: WebDownloadInput): Promise<DownloadOutcome> => {
  const { bookId, source, sourceUrl, files, network, forcedEncoding, onProgress } = input;
  const metaPath = metaPathFor(files, bookId);
  const rawPath = rawPathFor(files, bookId);
  const sourcePath = sourcePathFor(files, bookId);
  const existing = readExistingMeta(files, bookId);
  try {
    onProgress?.({ phase: 'preparing', message: '正在准备获取正文…' });
    const adapter = resolveDownloadSource(source, input.downloadAdapters);
    const document = await adapter.fetchDocument({ sourceUrl, network, onProgress });
    onProgress?.({ phase: 'cleaning', message: '正在清洗文本…' });
    const cleaned = runRawCleaning({
      bytes: document.bytes,
      source: adapter.id,
      profileId: adapter.cleanProfileId,
      forcedEncoding: forcedEncoding ?? null,
    });
    onProgress?.({ phase: 'writing', message: '正在写入本地文件…' });
    const now = files.now();
    const reason = '已获取并清洗，待切章';
    const attempt: AcquisitionAttempt = {
      at: now,
      action: 'download',
      source: adapter.id,
      outcome: 'success',
      status: 'unqualified',
      reason,
    };
    const meta: AcquisitionMeta = {
      bookId,
      source: adapter.id,
      sourceUrl: document.sourceUrl,
      fetchedAt: now,
      sourceFileName: document.fileName,
      sourceSha256: sha256Bytes(document.bytes),
      rawFileName: `${bookId}.txt`,
      rawSha256: sha256Text(cleaned.text),
      clean: cleaned.report,
      status: 'unqualified',
      reason,
      attempts: [...(existing?.attempts ?? []), attempt],
    };
    files.writeBytesAtomic(sourcePath, document.bytes);
    files.writeTextAtomic(rawPath, cleaned.text);
    writeAcquisitionMeta(metaPath, meta, files.writeTextAtomic);
    files.log(`已写入 ${rawPath}（${cleaned.report.counts.headingNormalized} 个标题规范化；停止：—）`);
    return { ok: true, meta, rawPath, sourcePath };
  } catch (error) {
    return failOutcome({
      bookId,
      source,
      sourceUrl,
      files,
      action: 'download',
      error: errorText(error),
      existing,
      ...(error instanceof DownloadAdapterError ? { errorKind: error.kind, retryAfterSeconds: error.retryAfterSeconds } : {}),
    });
  }
};

export const runManualBytesImport = (input: ManualBytesInput): DownloadOutcome => {
  const { bookId, fileName, bytes, origin, files, forcedEncoding } = input;
  const metaPath = metaPathFor(files, bookId);
  const rawPath = rawPathFor(files, bookId);
  const sourcePath = sourcePathFor(files, bookId);
  const existing = readExistingMeta(files, bookId);
  try {
    if (bytes.length === 0) throw new Error(origin === 'upload' ? '上传文件为空' : '导入文件为空');
    if (bytes.length > DOWNLOAD.maxBytes) throw new Error('文件超过 50 MB 上限');
    const cleaned = runRawCleaning({
      bytes,
      source: 'manual',
      profileId: 'generic',
      forcedEncoding: forcedEncoding ?? null,
    });
    const now = files.now();
    const reason = origin === 'upload' ? '已上传，待切章' : '已导入，待切章';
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
      sourceFileName: fileName,
      sourceSha256: sha256Bytes(bytes),
      rawFileName: `${bookId}.txt`,
      rawSha256: sha256Text(cleaned.text),
      clean: cleaned.report,
      status: 'unqualified',
      reason,
      attempts: [...(existing?.attempts ?? []), attempt],
    };
    files.writeBytesAtomic(sourcePath, bytes);
    files.writeTextAtomic(rawPath, cleaned.text);
    writeAcquisitionMeta(metaPath, meta, files.writeTextAtomic);
    files.log(`已${origin === 'upload' ? '上传' : '导入'} ${rawPath}（${cleaned.report.counts.headingNormalized} 个标题规范化，待切章）`);
    return { ok: true, meta, rawPath, sourcePath };
  } catch (error) {
    return failOutcome({
      bookId,
      source: 'manual',
      sourceUrl: null,
      files,
      action: 'import',
      error: errorText(error),
      existing,
    });
  }
};

export const runManualImport = (input: ManualDownloadInput): DownloadOutcome => {
  const { bookId, filePath, files, forcedEncoding } = input;
  const bytes = files.readBytes(filePath);
  if (bytes === null || bytes.length === 0) {
    const existing = readExistingMeta(files, bookId);
    return failOutcome({
      bookId,
      source: 'manual',
      sourceUrl: null,
      files,
      action: 'import',
      error: `导入文件不存在或为空：${filePath}`,
      existing,
    });
  }
  return runManualBytesImport({
    bookId,
    fileName: basename(filePath),
    bytes,
    origin: 'import',
    files,
    forcedEncoding,
  });
};

export const runCleanFromSource = (input: {
  bookId: string;
  files: DownloadFileDeps;
  forcedEncoding?: RawEncoding | null;
}): CleanSourceOutcome => {
  const { bookId, files, forcedEncoding } = input;
  const metaPath = metaPathFor(files, bookId);
  const rawPath = rawPathFor(files, bookId);
  const sourcePath = sourcePathFor(files, bookId);
  try {
    const meta = readAcquisitionMeta(metaPath, files.readText);
    if (!meta) throw new Error(`本地状态不存在：${metaPath}`);
    const bytes = files.readBytes(sourcePath);
    if (bytes === null || bytes.length === 0) throw new Error(`原始文件不存在或为空：${sourcePath}`);
    const cleaned = runRawCleaning({
      bytes,
      source: meta.source,
      profileId: meta.clean?.profileId,
      forcedEncoding: forcedEncoding ?? null,
    });
    const now = files.now();
    const nextMeta: AcquisitionMeta = {
      ...meta,
      rawFileName: `${bookId}.txt`,
      rawSha256: sha256Text(cleaned.text),
      clean: cleaned.report,
      status: 'unqualified',
      reason: '已重新清洗，待切章',
      attempts: meta.attempts,
    };
    files.writeTextAtomic(rawPath, cleaned.text);
    writeAcquisitionMeta(metaPath, nextMeta, files.writeTextAtomic);
    files.log(`已重新清洗 ${rawPath}（规则 ${cleaned.report.ruleVersion}，${now}）`);
    return { ok: true, meta: nextMeta, rawPath };
  } catch (error) {
    const message = errorText(error);
    files.log(`[FAIL] ${message}`);
    return { ok: false, meta: readExistingMeta(files, bookId), rawPath, error: message };
  }
};
