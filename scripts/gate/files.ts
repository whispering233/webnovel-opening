import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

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
