import { readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export type WalkOptions = {
  accept?: (path: string) => boolean;
  skip?: readonly string[];
};

export const walkFiles = (dir: string, options: WalkOptions = {}): string[] => {
  const { accept = () => true, skip = [] } = options;
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !skip.includes(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name));
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walkFiles(path, options);
    return accept(path) ? [path] : [];
  });
};

export const displayPath = (root: string, path: string): string =>
  relative(root, path).split(sep).join('/');

export const isEntry = (metaUrl: string): boolean => {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  return resolve(entry) === resolve(fileURLToPath(metaUrl));
};
