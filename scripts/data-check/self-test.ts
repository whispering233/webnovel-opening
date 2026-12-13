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
  expectOk?: boolean;
};

const bookFile = (dir: string) => join(dir, 'books', 'demo-book.json');

const rankFile = (dir: string) => join(dir, 'ranks', 'qidian-monthly-ticket-2026-11.json');

const patchRank = (dir: string, fn: (data: Record<string, JsonValue>) => void) => {
  const file = rankFile(dir);
  const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, JsonValue>;
  fn(data);
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};

const patchAuthors = (dir: string, authors: JsonValue[]) => {
  writeFileSync(join(dir, 'authors.json'), `${JSON.stringify(authors, null, 2)}\n`);
};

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
  {
    name: '悬空 bookId',
    mutate: (dir) => patchRank(dir, (data) => {
      const records = data.records as Array<Record<string, JsonValue>>;
      if (records[0]) records[0].bookId = 'no-such-book';
    }),
    expect: /悬空书/,
  },
  {
    name: '平台书籍 id 重复',
    mutate: (dir) => {
      const source = JSON.parse(readFileSync(bookFile(dir), 'utf8')) as Record<string, JsonValue>;
      const cloned = structuredClone(source);
      const book = cloned.book as Record<string, JsonValue>;
      book.id = 'dup-book';
      book.title = '重复平台 id 的书';
      writeFileSync(join(dir, 'books', 'dup-book.json'), `${JSON.stringify(cloned, null, 2)}\n`);
    },
    expect: /平台书籍 id 重复/,
  },
  {
    name: '跨平台绑定',
    mutate: (dir) => patchBook(dir, (data) => {
      const book = data.book as Record<string, JsonValue>;
      book.platformId = 'fanqie';
    }),
    expect: /跨平台绑定/,
  },
  {
    name: '作者名重复',
    mutate: (dir) => patchAuthors(dir, [
      { id: 'demo-author', name: '同名作者', aliases: [], platformAuthorIds: { qidian: '10000' }, notes: null },
      { id: 'other-author', name: '同名作者', aliases: [], platformAuthorIds: { qidian: '20000' }, notes: null },
    ]),
    expect: /作者名重复/,
  },
  {
    name: '平台作者 id 重复',
    mutate: (dir) => patchAuthors(dir, [
      { id: 'demo-author', name: '甲作者', aliases: [], platformAuthorIds: { qidian: '10000' }, notes: null },
      { id: 'other-author', name: '乙作者', aliases: [], platformAuthorIds: { qidian: '10000' }, notes: null },
    ]),
    expect: /平台作者 id 重复/,
  },
  {
    name: '可绑定但未绑定',
    expectOk: true,
    mutate: (dir) => patchRank(dir, (data) => {
      const records = data.records as Array<Record<string, JsonValue>>;
      if (records[0]) records[0].bookId = null;
    }),
    expect: /可绑定但未绑定/,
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
    const wantsOk = testCase.name === '合法最小样本' || testCase.expectOk === true;
    const passed = wantsOk ? report.ok && matched : !report.ok && matched;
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
