import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { scanDist } from './dist.ts';
import { scanMarkdown } from './md.ts';
import { scanSource } from './source.ts';

type CaseResult = { name: string; ok: boolean; detail: string };

const results: CaseResult[] = [];

const check = (name: string, ok: boolean, detail = ''): void => {
  results.push({ name, ok, detail });
};

const root = mkdtempSync(join(tmpdir(), 'gate-self-test-'));

const write = (relative: string, content: string): void => {
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf8');
};

try {
  write('apps/web/src/clean.ts', 'export const ok = 1;\n');
  const cleanSource = scanSource(root);
  check('source 干净样本零命中', cleanSource.hits.length === 0, `hits=${cleanSource.hits.length}`);

  write('apps/web/src/dirty.ts', 'const path = "preprocess-novel";\n');
  const dirtySource = scanSource(root);
  check(
    'source 命中语料路径字面量',
    dirtySource.hits.length === 1 && dirtySource.hits[0]?.literal === 'preprocess-novel',
    JSON.stringify(dirtySource.hits),
  );

  write('apps/web/dist/index.html', '<a href="/webnovel-opening/">home</a>\n');
  check('source 跳过 dist', scanSource(root).hits.length === 1, 'dist 不应被源码扫描计入');
  rmSync(join(root, 'apps/web/src/dirty.ts'));

  const missing = scanDist(root, join(root, 'apps/web/absent'));
  check('dist 目录缺失时 exists=false', missing.exists === false && missing.hits.length === 0);

  write('apps/web/dist/index.html', '<a href="/webnovel-opening/matrix/">m</a>\n');
  check('dist 带 base 的链接通过', scanDist(root).hits.length === 0);

  write('apps/web/dist/index.html', '<a href="/matrix/">m</a>\n');
  check('dist 根绝对链接命中', scanDist(root).hits.length === 1);

  write('apps/web/dist/index.html', '{{obs:probe}}\n');
  const placeholder = scanDist(root);
  check('dist 未解析占位符命中', placeholder.hits.length === 1 && (placeholder.hits[0]?.label ?? '').includes('占位符'));

  const quoted = (length: number): string => '引'.repeat(length);
  write('data/library/review/short.md', `引用「${quoted(39)}」\n`);
  check('md 39 字不命中', scanMarkdown(root).hits.length === 0);

  write('data/library/review/long.md', `引用「${quoted(40)}」\n`);
  check('md 40 字命中', scanMarkdown(root).hits.length === 1);

  write('data/library/books/note.md', `直引 “${quoted(45)}”\n`);
  const booksScan = scanMarkdown(root);
  check('md books 目录同扫', booksScan.hits.length === 2, `hits=${booksScan.hits.length}`);

  const customDir = join(root, 'custom');
  write('custom/x.md', `引用『${quoted(41)}』\n`);
  check('md 可注入目录', scanMarkdown(root, [customDir]).hits.length === 1);
} finally {
  rmSync(root, { recursive: true, force: true });
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
