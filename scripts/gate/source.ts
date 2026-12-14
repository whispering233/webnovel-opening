import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayPath, walkFiles } from './files.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const sourceRoot = join(root, 'apps', 'web');
const SKIP = ['node_modules', '.astro', 'dist'];
const FORBIDDEN = ['raw-novel', 'preprocess-novel'];

type Hit = { file: string; line: number; literal: string };

const scanFile = (file: string): Hit[] =>
  readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .flatMap((text, index) =>
      FORBIDDEN.filter((literal) => text.includes(literal)).map((literal) => ({
        file: displayPath(root, file),
        line: index + 1,
        literal,
      })),
    );

const files = walkFiles(sourceRoot, { skip: SKIP });
const hits = files.flatMap(scanFile);
const lines = [`门禁 source：扫描 ${files.length} 个文件`];
for (const hit of hits) lines.push(`${hit.file}:${hit.line} — 出现语料路径字面量 ${hit.literal}`);
lines.push(hits.length === 0 ? '结论：通过' : `结论：失败（命中 ${hits.length} 处）`);

process.stdout.write(`${lines.join('\n')}\n`);
process.exit(hits.length === 0 ? 0 : 1);
