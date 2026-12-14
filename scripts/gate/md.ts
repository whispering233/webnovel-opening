import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayPath, walkFiles } from './files.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIN_QUOTE = 40;

const QUOTE_PAIRS: readonly [string, string][] = [
  ['"', '"'],
  ['“', '”'],
  ['「', '」'],
  ['『', '』'],
];

type Hit = { file: string; line: number; length: number; sample: string };

const escape = (char: string): string => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildPattern = ([open, close]: readonly [string, string]): RegExp =>
  new RegExp(`${escape(open)}([^${escape(close)}]*)${escape(close)}`, 'g');

const lineAt = (text: string, offset: number): number => text.slice(0, offset).split('\n').length;

const scanFile = (file: string): Hit[] => {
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
};

const targets = ['review', 'books']
  .map((name) => join(root, 'data', 'library', name))
  .filter((dir) => existsSync(dir));

const files = targets.flatMap((dir) => walkFiles(dir, { accept: (path) => path.endsWith('.md') }));
const hits = files.flatMap(scanFile);
const lines = [`门禁 md：扫描 ${files.length} 个文件`];
for (const hit of hits) {
  lines.push(`${hit.file}:${hit.line} — 引号内文本 ${hit.length} 字 ≥ ${MIN_QUOTE}：${hit.sample}`);
}
lines.push(hits.length === 0 ? '结论：通过' : `结论：失败（命中 ${hits.length} 处）`);

process.stdout.write(`${lines.join('\n')}\n`);
process.exit(hits.length === 0 ? 0 : 1);
