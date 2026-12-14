import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayPath, walkFiles } from './files.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const distRoot = join(root, 'apps', 'web', 'dist');

const RULES: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /\{\{[^{}\r\n]*\}\}/g, label: '未解析的占位符' },
  { pattern: /href="\/(?:books|matrix|review)\//g, label: '未加 base 的根绝对链接' },
];

const checkDist = (): number => {
  const files = walkFiles(distRoot, { accept: (path) => path.endsWith('.html') });
  const lines = [`门禁 dist：扫描 ${files.length} 个 HTML 文件`];
  let hits = 0;
  for (const file of files) {
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .forEach((text, index) => {
        for (const rule of RULES) {
          for (const match of text.matchAll(rule.pattern)) {
            hits += 1;
            lines.push(`${displayPath(root, file)}:${index + 1} — ${rule.label} ${match[0]}`);
          }
        }
      });
  }
  lines.push(hits === 0 ? '结论：通过' : `结论：失败（命中 ${hits} 处）`);
  process.stdout.write(`${lines.join('\n')}\n`);
  return hits === 0 ? 0 : 1;
};

if (!existsSync(distRoot)) {
  process.stdout.write('门禁 dist：apps/web/dist 不存在，跳过（先运行 pnpm --filter ./apps/web build）\n');
  process.exit(0);
}

process.exit(checkDist());
