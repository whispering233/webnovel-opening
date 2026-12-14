import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayPath, isEntry, walkFiles } from './files.ts';

const MIN_QUOTE = 40;

const QUOTE_PAIRS: readonly [string, string][] = [
  ['"', '"'],
  ['“', '”'],
  ['「', '」'],
  ['『', '』'],
];

export type MarkdownHit = { file: string; line: number; length: number; sample: string };

export type MarkdownScan = { files: string[]; hits: MarkdownHit[] };

const escape = (char: string): string => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildPattern = ([open, close]: readonly [string, string]): RegExp =>
  new RegExp(`${escape(open)}([^${escape(close)}]*)${escape(close)}`, 'g');

const lineAt = (text: string, offset: number): number => text.slice(0, offset).split('\n').length;

export const defaultMarkdownDirs = (root: string): string[] => [
  join(root, 'data', 'library', 'review'),
  join(root, 'data', 'library', 'books'),
];

export const scanMarkdown = (
  root: string,
  dirs: readonly string[] = defaultMarkdownDirs(root),
): MarkdownScan => {
  const targets = dirs.filter((dir) => existsSync(dir));
  const files = targets.flatMap((dir) => walkFiles(dir, { accept: (path) => path.endsWith('.md') }));
  const hits = files.flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    return QUOTE_PAIRS.flatMap((pair) =>
      [...text.matchAll(buildPattern(pair))].flatMap((match) => {
        const quoted = [...(match[1] ?? '')];
        if (quoted.length < MIN_QUOTE) return [];
        return [
          {
            file: displayPath(root, file),
            line: lineAt(text, match.index ?? 0),
            length: quoted.length,
            sample: `${quoted.slice(0, 20).join('')}…`,
          },
        ];
      }),
    );
  });
  return { files, hits };
};

export const formatMarkdownScan = (scan: MarkdownScan): string => {
  const lines = [`门禁 md：扫描 ${scan.files.length} 个文件`];
  for (const hit of scan.hits) {
    lines.push(`${hit.file}:${hit.line} — 引号内文本 ${hit.length} 字 ≥ ${MIN_QUOTE}：${hit.sample}`);
  }
  lines.push(scan.hits.length === 0 ? '结论：通过' : `结论：失败（命中 ${scan.hits.length} 处）`);
  return `${lines.join('\n')}\n`;
};

if (isEntry(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const scan = scanMarkdown(root);
  process.stdout.write(formatMarkdownScan(scan));
  process.exit(scan.hits.length === 0 ? 0 : 1);
}
