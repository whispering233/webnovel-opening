import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkLibrary, type JsonValue } from '../../packages/schema/src/check.ts';

const here = dirname(new URL(import.meta.url).pathname).replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1));
const base = join(here, '..', '..', 'packages', 'schema', 'fixtures', 'base');

type Case = {
  name: string;
  mutate: (dir: string) => void;
  expect: RegExp;
};

const bookFile = (dir: string) => join(dir, 'books', 'demo-book.json');

const patchBook = (dir: string, fn: (data: Record<string, JsonValue>) => void) => {
  const file = bookFile(dir);
  const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, JsonValue>;
  fn(data);
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};

const cases: Case[] = [
  { name: '合法最小样本', mutate: () => {}, expect: /结论：通过/ },
  {
    name: '未知键',
    mutate: (dir) => patchBook(dir, (data) => { data.bogus = 1; }),
    expect: /Unrecognized key|bogus/i,
  },
  {
    name: '保留字',
    mutate: (dir) => patchBook(dir, (data) => { data.content = '正文片段'; }),
    expect: /保留字/,
  },
  {
    name: '悬空维度',
    mutate: (dir) => patchBook(dir, (data) => {
      const observations = data.observations as Array<Record<string, JsonValue>>;
      if (observations[0]) observations[0].dimensionId = 'nope';
    }),
    expect: /悬空维度/,
  },
  {
    name: '单值维度重复',
    mutate: (dir) => patchBook(dir, (data) => {
      const observations = data.observations as Array<Record<string, JsonValue>>;
      observations.push({
        id: 'obs-0009',
        dimensionId: 'goldenFingerFirst',
        fromChapter: 1,
        fromChar: 200,
        toChapter: null,
        toChar: null,
        value: null,
        state: 'assessed',
        note: null,
        confidence: 'low',
        annotator: 'fixture',
        annotatedAt: '2026-12-14',
      });
    }),
    expect: /单值维度/,
  },
  {
    name: '引文超长',
    mutate: (dir) => patchBook(dir, (data) => {
      const evidences = data.evidences as Array<Record<string, JsonValue>>;
      if (evidences[0]) evidences[0].quoteText = '字'.repeat(101);
    }),
    expect: /evidences\[0\]\.quoteText/,
  },
];

let failed = 0;
for (const testCase of cases) {
  const dir = mkdtempSync(join(tmpdir(), 'data-check-'));
  try {
    cpSync(base, dir, { recursive: true });
    testCase.mutate(dir);
    const report = checkLibrary(dir, 'ci');
    const text = report.issues.map((issue) => `${issue.path} ${issue.message}`).join('\n');
    const matched = testCase.expect.test(text) || (testCase.expect.test('结论：通过') && report.ok);
    const passed = testCase.name === '合法最小样本' ? report.ok && matched : !report.ok && matched;
    console.log(`${passed ? 'PASS' : 'FAIL'}  ${testCase.name}`);
    if (!passed) {
      failed += 1;
      console.log(`  ok=${report.ok} issues=${report.issues.length}`);
      if (text) console.log(text.split('\n').map((line) => `  ${line}`).join('\n'));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(failed === 0 ? '全部通过' : `${failed} 个用例失败`);
process.exit(failed === 0 ? 0 : 1);
