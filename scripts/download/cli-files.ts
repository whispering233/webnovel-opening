import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { readFileIfExists, writeFileAtomic } from '../collect/file-io.ts';
import type { DownloadFileDeps } from './book.ts';

const writeBytesAtomic = (path: string, bytes: Uint8Array): void => {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const temp = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(temp, bytes);
    renameSync(temp, path);
  } catch (error) {
    try {
      if (existsSync(temp)) unlinkSync(temp);
    } catch {
      return;
    }
    throw error;
  }
};

export const makeCliDownloadFiles = (): DownloadFileDeps => ({
  rawDir: resolve('data', 'raw-novel'),
  readText: readFileIfExists,
  readBytes: (path) => (existsSync(path) ? readFileSync(path) : null),
  writeTextAtomic: writeFileAtomic,
  writeBytesAtomic,
  now: () => new Date().toISOString(),
  log: (message) => process.stdout.write(`${message}\n`),
});
