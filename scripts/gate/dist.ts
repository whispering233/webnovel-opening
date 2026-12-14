import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayPath, isEntry, walkFiles } from './files.ts';

const RULES: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /\{\{[^{}\r\n]*\}\}/g, label: '未解析的占位符' },
  { pattern: /href="\/(?:books|matrix|review)\//g, label: '未加 base 的根绝对链接' },
];

export type DistHit = { file: string; line: number; label: string; text: string };

export type DistScan = { exists: boolean; files: string[]; hits: DistHit[] };

export const scanDist = (root: string, distRoot = join(root, 'apps', 'web', 'dist')): DistScan => {
  if (!existsSync(distRoot)) return { exists: false, files: [], hits: [] };
  const files = walkFiles(distRoot, { accept: (path) => path.endsWith('.html') });
  const hits = files.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .flatMap((text, index) =>
        RULES.flatMap((rule) =>
          [...text.matchAll(rule.pattern)].map((match) => ({
            file: displayPath(root, file),
            line: index + 1,
            label: rule.label,
            text: match[0],
          })),
        ),
      ),
  );
  return { exists: true, files, hits };
};

export const formatDistScan = (scan: DistScan): string => {
  if (!scan.exists) {
    return '门禁 dist：apps/web/dist 不存在，跳过（先运行 pnpm --filter ./apps/web build）\n';
  }
  const lines = [`门禁 dist：扫描 ${scan.files.length} 个 HTML 文件`];
  for (const hit of scan.hits) lines.push(`${hit.file}:${hit.line} — ${hit.label} ${hit.text}`);
  lines.push(scan.hits.length === 0 ? '结论：通过' : `结论：失败（命中 ${scan.hits.length} 处）`);
  return `${lines.join('\n')}\n`;
};

if (isEntry(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const scan = scanDist(root);
  process.stdout.write(formatDistScan(scan));
  process.exit(scan.exists && scan.hits.length > 0 ? 1 : 0);
}
