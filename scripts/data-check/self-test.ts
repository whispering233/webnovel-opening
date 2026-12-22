import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  mode?: 'ci' | 'strict';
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

const patchDimensions = (dir: string, fn: (dims: Array<Record<string, JsonValue>>) => void) => {
  const file = join(dir, 'dimensions.json');
  const dims = JSON.parse(readFileSync(file, 'utf8')) as Array<Record<string, JsonValue>>;
  fn(dims);
  writeFileSync(file, `${JSON.stringify(dims, null, 2)}\n`);
};

const patchMotifs = (dir: string, fn: (motifs: Array<Record<string, JsonValue>>) => void) => {
  const file = join(dir, 'motifs.json');
  const motifs = JSON.parse(readFileSync(file, 'utf8')) as Array<Record<string, JsonValue>>;
  fn(motifs);
  writeFileSync(file, `${JSON.stringify(motifs, null, 2)}\n`);
};

const patchPlatforms = (dir: string, fn: (data: Record<string, JsonValue>) => void) => {
  const file = join(dir, 'platforms.json');
  const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, JsonValue>;
  fn(data);
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};

const writeRankSnapshot = (input: {
  dir: string;
  fileName: string;
  boardId: string;
  periodKey: string | null;
  snapshotDate: string | null;
  recordOverrides: Record<string, JsonValue>;
}) => {
  const baseData = JSON.parse(readFileSync(rankFile(input.dir), 'utf8')) as Record<string, JsonValue>;
  const records = baseData.records as Array<Record<string, JsonValue>>;
  const baseRecord = records[0] ?? {};
  const record: Record<string, JsonValue> = { ...baseRecord, boardId: input.boardId, ...input.recordOverrides };
  const doc = { boardId: input.boardId, periodKey: input.periodKey, snapshotDate: input.snapshotDate, records: [record] };
  writeFileSync(join(input.dir, 'ranks', input.fileName), `${JSON.stringify(doc, null, 2)}\n`);
};

const boardEntry = (over: Record<string, JsonValue>): Record<string, JsonValue> => ({
  id: 'qidian-sales',
  platformId: 'qidian',
  name: '畅销榜',
  boardKind: 'sales',
  genderChannel: 'male',
  periodType: 'month',
  categoryScope: 'all',
  sourceUrlTemplate: null,
  notes: null,
  ...over,
});

const enumDimension = (input: { optionLabels: JsonValue | null }): Record<string, JsonValue> => ({
  id: 'demoEnum',
  label: '示例枚举',
  layer: 'form',
  valueType: 'enum',
  cardinality: 'single',
  options: ['a', 'b'],
  optionLabels: input.optionLabels,
  range: null,
  refTable: null,
  source: 'fixture',
  isCounterExample: false,
  notes: null,
  reviewGuide: { criterion: '按示例选项判定。', evidence: '引能支撑选项的原句。', boundary: null },
});

const setChapters = (dir: string, count: number, charCount: number) => {
  patchBook(dir, (data) => {
    data.chapters = Array.from({ length: count }, (_, i) => ({
      index: i + 1,
      title: `第${i + 1}章 示例`,
      charCount,
      charLength: charCount + 100,
      cumulativeCharCount: charCount * (i + 1),
      sha256: 'a'.repeat(64),
      fileName: `${String(i + 1).padStart(2, '0')}.txt`,
      droppedLines: 0,
      metrics: null,
    }));
    const source = data.novelSource as Record<string, JsonValue>;
    source.acquiredFrom = 'local';
    source.chapterCount = count;
    source.totalCharCount = count * charCount;
    source.sampledChapterCount = count;
    source.sampledCharCount = count * charCount;
  });
};

const strictCorpus = (libDir: string): void => {
  const dir = join(dirname(libDir), 'preprocess-novel', 'demo-book');
  mkdirSync(dir, { recursive: true });
  const content = `${'甲'.repeat(120)}示例引文${'乙'.repeat(1876)}${' '.repeat(100)}`;
  const sha = createHash('sha256').update(Buffer.from(content, 'utf8')).digest('hex');
  writeFileSync(join(dir, '01.txt'), content, 'utf8');
  patchBook(libDir, (data) => {
    const chapters = data.chapters as Array<Record<string, JsonValue>>;
    const evidences = data.evidences as Array<Record<string, JsonValue>>;
    if (chapters[0]) chapters[0].sha256 = sha;
    if (evidences[0]) evidences[0].chapterSha256 = sha;
  });
};

const cases: Case[] = [
  { name: '合法最小样本', mutate: () => {}, expect: /结论：通过/ },
  {
    name: 'week 周期榜单合法',
    expectOk: true,
    mutate: (dir) => patchPlatforms(dir, (data) => {
      const boards = data.boards as Array<Record<string, JsonValue>>;
      boards.push(boardEntry({ id: 'qidian-new-book', name: '签约新书榜', boardKind: 'new_book', periodType: 'week' }));
    }),
    expect: /结论：通过/,
  },
  {
    name: 'week 合法 ISO 周 2026-W53',
    expectOk: true,
    mutate: (dir) => {
      patchPlatforms(dir, (data) => {
        const boards = data.boards as Array<Record<string, JsonValue>>;
        boards.push(boardEntry({ id: 'qidian-new-book', name: '签约新书榜', boardKind: 'new_book', periodType: 'week' }));
      });
      writeRankSnapshot({ dir, fileName: 'qidian-new-book-2026-W53.json', boardId: 'qidian-new-book', periodKey: '2026-W53', snapshotDate: null, recordOverrides: {
        periodType: 'week',
        periodKey: '2026-W53',
        sourceKind: 'crawl',
      } });
    },
    expect: /结论：通过/,
  },
  {
    name: 'week 非法 ISO 周 2025-W53',
    mutate: (dir) => {
      patchPlatforms(dir, (data) => {
        const boards = data.boards as Array<Record<string, JsonValue>>;
        boards.push(boardEntry({ id: 'qidian-new-book', name: '签约新书榜', boardKind: 'new_book', periodType: 'week' }));
      });
      writeRankSnapshot({ dir, fileName: 'qidian-new-book-2025-W53.json', boardId: 'qidian-new-book', periodKey: '2025-W53', snapshotDate: null, recordOverrides: {
        periodType: 'week',
        periodKey: '2025-W53',
        sourceKind: 'crawl',
      } });
    },
    expect: /期号格式或日历不合法/,
  },
  {
    name: 'month 期号非法月份',
    mutate: (dir) => patchRank(dir, (data) => {
      data.periodKey = '2026-13';
      const records = data.records as Array<Record<string, JsonValue>>;
      if (records[0]) records[0].periodKey = '2026-13';
    }),
    expect: /期号格式或日历不合法/,
  },
  {
    name: 'day 期号非法日历日',
    mutate: (dir) => {
      patchPlatforms(dir, (data) => {
        const boards = data.boards as Array<Record<string, JsonValue>>;
        boards.push(boardEntry({ id: 'qidian-sales', name: '畅销榜', boardKind: 'sales', periodType: 'day' }));
      });
      writeRankSnapshot({ dir, fileName: 'qidian-sales-2026-02-30.json', boardId: 'qidian-sales', periodKey: '2026-02-30', snapshotDate: null, recordOverrides: {
        periodType: 'day',
        periodKey: '2026-02-30',
        sourceKind: 'crawl',
      } });
    },
    expect: /期号格式或日历不合法/,
  },
  {
    name: '滚动榜无期号快照合法',
    expectOk: true,
    mutate: (dir) => {
      patchPlatforms(dir, (data) => {
        const boards = data.boards as Array<Record<string, JsonValue>>;
        boards.push(boardEntry({ id: 'qidian-new-book', name: '签约新书榜', boardKind: 'new_book', periodType: 'rolling' }));
      });
      writeRankSnapshot({ dir, fileName: 'qidian-new-book-2026-12-15.json', boardId: 'qidian-new-book', periodKey: null, snapshotDate: '2026-12-15', recordOverrides: {
        periodType: 'unknown',
        periodKey: null,
        sourceKind: 'crawl',
      } });
    },
    expect: /结论：通过/,
  },
  {
    name: '滚动榜快照日期与文件键不一致',
    mutate: (dir) => {
      patchPlatforms(dir, (data) => {
        const boards = data.boards as Array<Record<string, JsonValue>>;
        boards.push(boardEntry({ id: 'qidian-new-book', name: '签约新书榜', boardKind: 'new_book', periodType: 'rolling' }));
      });
      writeRankSnapshot({ dir, fileName: 'qidian-new-book-2026-12-16.json', boardId: 'qidian-new-book', periodKey: null, snapshotDate: '2026-12-15', recordOverrides: {
        periodType: 'unknown',
        periodKey: null,
        sourceKind: 'crawl',
      } });
    },
    expect: /快照文件名与内容不一致/,
  },
  {
    name: '无期号快照记录周期非法',
    mutate: (dir) => {
      patchPlatforms(dir, (data) => {
        const boards = data.boards as Array<Record<string, JsonValue>>;
        boards.push(boardEntry({ id: 'qidian-new-book', name: '签约新书榜', boardKind: 'new_book', periodType: 'rolling' }));
      });
      writeRankSnapshot({ dir, fileName: 'qidian-new-book-2026-12-15.json', boardId: 'qidian-new-book', periodKey: null, snapshotDate: '2026-12-15', recordOverrides: {
        periodType: 'month',
        periodKey: '2026-11',
        sourceKind: 'crawl',
      } });
    },
    expect: /无期号快照的记录周期必须为 unknown/,
  },
  {
    name: 'periodKey 与 snapshotDate 必须恰好一个非空',
    mutate: (dir) => patchRank(dir, (data) => {
      data.snapshotDate = '2026-12-15';
    }),
    expect: /periodKey 与 snapshotDate 必须恰好一个非空/,
  },
  {
    name: '榜单 id 重复',
    mutate: (dir) => patchPlatforms(dir, (data) => {
      const boards = data.boards as Array<Record<string, JsonValue>>;
      boards.push(boardEntry({ id: 'qidian-monthly-ticket' }));
    }),
    expect: /榜单 id 重复/,
  },
  {
    name: '榜单唯一键重复',
    mutate: (dir) => patchPlatforms(dir, (data) => {
      const boards = data.boards as Array<Record<string, JsonValue>>;
      boards.push(boardEntry({ id: 'qidian-another-ticket', name: '另一月票榜', boardKind: 'monthly_ticket' }));
    }),
    expect: /榜单唯一键重复/,
  },
  {
    name: 'enum 维度 optionLabels 键集合匹配',
    expectOk: true,
    mutate: (dir) => patchDimensions(dir, (dims) => dims.push(enumDimension({ optionLabels: { a: '甲', b: '乙' } }))),
    expect: /结论：通过/,
  },
  {
    name: 'enum 维度缺少 optionLabels',
    mutate: (dir) => patchDimensions(dir, (dims) => dims.push(enumDimension({ optionLabels: null }))),
    expect: /optionLabels 必填/,
  },
  {
    name: 'enum 维度 optionLabels 键集合不一致',
    mutate: (dir) => patchDimensions(dir, (dims) => dims.push(enumDimension({ optionLabels: { a: '甲', c: '丙' } }))),
    expect: /optionLabels 键集合必须与 options 完全一致/,
  },
  {
    name: '维度缺少 reviewGuide',
    mutate: (dir) => patchDimensions(dir, (dims) => {
      if (dims[0]) dims[0].reviewGuide = null;
    }),
    expect: /reviewGuide/,
  },
  {
    name: 'reviewGuide criterion 为空白',
    mutate: (dir) => patchDimensions(dir, (dims) => {
      const guide = dims[0]?.reviewGuide as Record<string, JsonValue> | null | undefined;
      if (guide) guide.criterion = '   ';
    }),
    expect: /reviewGuide\.criterion/,
  },
  {
    name: '缺少语义必需维度',
    mutate: (dir) => patchDimensions(dir, (dims) => {
      const index = dims.findIndex((dim) => dim.id === 'firstPayoffLoop');
      if (index >= 0) dims.splice(index, 1);
    }),
    expect: /缺少语义必需维度/,
  },
  {
    name: '语义必需维度类型不符',
    mutate: (dir) => patchDimensions(dir, (dims) => {
      const dim = dims.find((entry) => entry.id === 'coreSettingFirst');
      if (dim) dim.cardinality = 'multi';
    }),
    expect: /语义必需维度 coreSettingFirst/,
  },
  {
    name: 'openingTrigger 引用 axis=event 的 motif',
    mutate: (dir) => patchBook(dir, (data) => {
      const observations = data.observations as Array<Record<string, JsonValue>>;
      if (observations[2]) observations[2].dimensionId = 'openingTrigger';
    }),
    expect: /只接受 axis=trigger/,
  },
  {
    name: 'openingEvent 引用 axis=trigger 的 motif',
    mutate: (dir) => {
      patchMotifs(dir, (motifs) => {
        motifs.push({ id: 'transmigration', label: '穿越', axis: 'trigger', parentId: null, aliases: [], notes: null });
      });
      patchBook(dir, (data) => {
        const observations = data.observations as Array<Record<string, JsonValue>>;
        if (observations[2]) observations[2].value = 'transmigration';
      });
    },
    expect: /只接受 axis=event/,
  },
  {
    name: 'rawCleanRuleVersion 可写',
    expectOk: true,
    mutate: (dir) => patchBook(dir, (data) => {
      const source = data.novelSource as Record<string, JsonValue>;
      source.rawCleanRuleVersion = 'raw-clean-v1';
    }),
    expect: /结论：通过/,
  },
  {
    name: 'rawCleanRuleVersion 允许缺省',
    expectOk: true,
    mutate: (dir) => patchBook(dir, (data) => {
      const source = data.novelSource as Record<string, JsonValue>;
      delete source.rawCleanRuleVersion;
    }),
    expect: /结论：通过/,
  },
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
        fromCumulativeChar: 200,
        toChapter: null,
        toChar: null,
        toCumulativeChar: null,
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
  {
    name: '来源归因缺失',
    mutate: (dir) => patchBook(dir, (data) => {
      const book = data.book as Record<string, JsonValue>;
      book.sourceKind = 'api';
      book.sourceUrl = null;
    }),
    expect: /sourceUrl|归因链接/,
  },
  {
    name: 'API 来源带归因链接',
    expectOk: true,
    mutate: (dir) => patchBook(dir, (data) => {
      const book = data.book as Record<string, JsonValue>;
      book.sourceKind = 'api';
      book.sourceUrl = 'https://daosearch.io/books/qidian/1050460263';
    }),
    expect: /结论：通过/,
  },
  {
    name: '指标 period week/current',
    expectOk: true,
    mutate: (dir) => patchBook(dir, (data) => {
      data.metrics = [
        { metricKey: 'monthly_votes', value: 10, unit: null, period: 'week', observedAt: '2026-12-14T00:00:00Z', sourceKind: 'api', sourceUrl: 'https://daosearch.io/books/qidian/1050460263' },
        { metricKey: 'reads', value: 20, unit: null, period: 'current', observedAt: '2026-12-14T00:00:00Z', sourceKind: 'api', sourceUrl: 'https://daosearch.io/books/qidian/1050460263' },
      ];
    }),
    expect: /结论：通过/,
  },
  {
    name: '指标 period 非法',
    mutate: (dir) => patchBook(dir, (data) => {
      data.metrics = [
        { metricKey: 'monthly_votes', value: 10, unit: null, period: 'day', observedAt: '2026-12-14T00:00:00Z', sourceKind: 'api', sourceUrl: null },
      ];
    }),
    expect: /Invalid option|period/,
  },
  {
    name: '样本 30 章且 <100000 合格',
    expectOk: true,
    mutate: (dir) => setChapters(dir, 30, 2000),
    expect: /结论：通过/,
  },
  {
    name: '样本 <30 章且 >=100000 合格',
    expectOk: true,
    mutate: (dir) => setChapters(dir, 20, 5000),
    expect: /结论：通过/,
  },
  {
    name: '样本 30 章且 >112000 失败',
    mutate: (dir) => setChapters(dir, 30, 4000),
    expect: /112000|sample-cap/,
  },
  {
    name: '样本 <30 章且 <100000 失败',
    mutate: (dir) => patchBook(dir, (data) => {
      const source = data.novelSource as Record<string, JsonValue>;
      source.acquiredFrom = 'local';
    }),
    expect: /sample-qualified/,
  },
  {
    name: 'absent 位置字段非空',
    mutate: (dir) => patchBook(dir, (data) => {
      const observations = data.observations as Array<Record<string, JsonValue>>;
      if (observations[1]) {
        observations[1].state = 'absent';
        observations[1].value = null;
        observations[1].fromCumulativeChar = 5;
      }
    }),
    expect: /六个位置字段必须全空/,
  },
  {
    name: '单点缺少累计坐标',
    mutate: (dir) => patchBook(dir, (data) => {
      const observations = data.observations as Array<Record<string, JsonValue>>;
      if (observations[0]) observations[0].fromCumulativeChar = null;
    }),
    expect: /起点位置字段必须成组填写/,
  },
  {
    name: '单点含终点字段',
    mutate: (dir) => patchBook(dir, (data) => {
      const observations = data.observations as Array<Record<string, JsonValue>>;
      if (observations[0]) observations[0].toCumulativeChar = 130;
    }),
    expect: /终点位置字段必须成组填写/,
  },
  {
    name: '累计坐标越界',
    mutate: (dir) => patchBook(dir, (data) => {
      const observations = data.observations as Array<Record<string, JsonValue>>;
      if (observations[0]) observations[0].fromCumulativeChar = 9999;
    }),
    expect: /累计坐标/,
  },
  {
    name: '区间累计坐标倒序',
    mutate: (dir) => patchBook(dir, (data) => {
      const observations = data.observations as Array<Record<string, JsonValue>>;
      if (observations[0]) {
        observations[0].toChapter = 1;
        observations[0].toChar = 200;
        observations[0].toCumulativeChar = 100;
      }
    }),
    expect: /累计坐标顺序错误/,
  },
  {
    name: 'strict 合法样本语料',
    mode: 'strict',
    expectOk: true,
    mutate: (dir) => strictCorpus(dir),
    expect: /结论：通过/,
  },
  {
    name: 'strict 引文偏移不匹配',
    mode: 'strict',
    mutate: (dir) => {
      strictCorpus(dir);
      patchBook(dir, (data) => {
        const evidences = data.evidences as Array<Record<string, JsonValue>>;
        if (evidences[0]) evidences[0].quoteText = '乙乙乙乙';
      });
    },
    expect: /引文与原文偏移不匹配/,
  },
  {
    name: 'strict 累计坐标不符',
    mode: 'strict',
    mutate: (dir) => {
      strictCorpus(dir);
      patchBook(dir, (data) => {
        const observations = data.observations as Array<Record<string, JsonValue>>;
        if (observations[0]) observations[0].fromCumulativeChar = 121;
      });
    },
    expect: /累计坐标应为/,
  },
  {
    name: 'strict 缺少语料目录',
    mode: 'strict',
    mutate: () => {},
    expect: /缺少切章产物目录/,
  },
];

let failed = 0;
for (const testCase of cases) {
  const parent = mkdtempSync(join(tmpdir(), 'data-check-'));
  const dir = join(parent, 'library');
  try {
    cpSync(base, dir, { recursive: true });
    testCase.mutate(dir);
    const report = checkLibrary(dir, testCase.mode ?? 'ci');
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
    rmSync(parent, { recursive: true, force: true });
  }
}

console.log(failed === 0 ? '全部通过' : `${failed} 个用例失败`);
process.exit(failed === 0 ? 0 : 1);
