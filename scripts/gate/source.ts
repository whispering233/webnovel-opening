import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayPath, isEntry, walkFiles } from './files.ts';

const SKIP = ['node_modules', '.astro', 'dist'];
const FORBIDDEN = ['raw-novel', 'preprocess-novel'];

export type SourceHit = { file: string; line: number; literal: string };

export type SourceScan = { files: string[]; hits: SourceHit[] };

export const scanSource = (root: string, sourceRoot = join(root, 'apps', 'web')): SourceScan => {
  const files = walkFiles(sourceRoot, { skip: SKIP });
  const hits = files.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .flatMap((text, index) =>
        FORBIDDEN.filter((literal) => text.includes(literal)).map((literal) => ({
          file: displayPath(root, file),
          line: index + 1,
          literal,
        })),
      ),
  );
  return { files, hits };
};

export const formatSourceScan = (scan: SourceScan): string => {
  const lines = [`门禁 source：扫描 ${scan.files.length} 个文件`];
  for (const hit of scan.hits) lines.push(`${hit.file}:${hit.line} — 出现语料路径字面量 ${hit.literal}`);
  lines.push(scan.hits.length === 0 ? '结论：通过' : `结论：失败（命中 ${scan.hits.length} 处）`);
  return `${lines.join('\n')}\n`;
};

if (isEntry(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const scan = scanSource(root);
  process.stdout.write(formatSourceScan(scan));
  process.exit(scan.hits.length === 0 ? 0 : 1);
}
