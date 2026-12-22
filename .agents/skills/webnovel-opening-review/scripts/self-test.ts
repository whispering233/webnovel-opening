import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AnnotationDraftInput,
  DraftEvidenceInput,
  DraftObservationInput,
} from '../../../../scripts/annotate/draft-schema.ts';
import { countNonWhitespace } from '../../../../scripts/split/text.ts';
import { buildBrief } from './brief.ts';
import { locateQuote } from './locate.ts';
import { formatReportTitle, generateReport, generateReportFromFile } from './report.ts';
import { expectedProducer, readSkillVersion } from './shared.ts';
import {
  validateFile,
  validateSkillDraft,
  type SkillValidationResult,
} from './validate.ts';

type Result = { name: string; ok: boolean; detail: string };

type Draft = AnnotationDraftInput & { observations: DraftObservationInput[] };

const results: Result[] = [];
const roots: string[] = [];

const check = (name: string, condition: boolean, detail = ''): void => {
  results.push({ name, ok: condition, detail });
};

const sha256Text = (text: string): string =>
  createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

const writeJson = (path: string, value: unknown): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};

const quoteFixture = {
  marker: '决定出门',
  fight: '雨夜醒来',
  talk: '遇见旧友',
  trigger: '钟声从远处传来',
  repeated: '钟声',
  missing: '不存在的引文',
};

const text1 = `雨夜醒来时，钟声从远处传来。他看着窗外的灯火，决定出门。${'平静的街道延伸向远方，'.repeat(80)}片刻后，远处的钟声再次响起。`;
const text2 = `第二天清晨，他在广场上遇见旧友。${'晨雾散开，人群渐渐聚集。'.repeat(60)}`;

const fixtureDimensions = [
  {
    id: 'stageMarker',
    label: '阶段标记',
    layer: 'position',
    valueType: 'position',
    cardinality: 'single',
    options: null,
    optionLabels: null,
    range: null,
    refTable: null,
    source: '合成测试',
    isCounterExample: false,
    notes: '合成维度说明',
    reviewGuide: { criterion: '定位首次标记', evidence: '引用首次标记原句', boundary: null },
  },
  {
    id: 'sceneKinds',
    label: '场景类型',
    layer: 'form',
    valueType: 'enum',
    cardinality: 'multi',
    options: ['fight', 'talk'],
    optionLabels: { fight: '战斗', talk: '对话' },
    range: null,
    refTable: null,
    source: '合成测试',
    isCounterExample: false,
    notes: null,
    reviewGuide: { criterion: '按场景归类', evidence: '摘录代表场景句', boundary: '不确定时记低置信' },
  },
  {
    id: 'openingTrigger',
    label: '开篇触发',
    layer: 'plot',
    valueType: 'ref',
    cardinality: 'multi',
    options: null,
    optionLabels: null,
    range: null,
    refTable: 'motif',
    source: '合成测试',
    isCounterExample: false,
    notes: null,
    reviewGuide: { criterion: '匹配触发词表', evidence: '引用触发句', boundary: null },
  },
];

const fixtureParadigms = [
  {
    id: 'quickStart',
    label: '快热型',
    definition: '快速进入冲突。',
    criterion: '首章建立冲突并推进。',
    sourceRefs: ['合成来源'],
    representativeBooks: [],
    isCounterExample: false,
    notes: null,
  },
];

const fixtureMotifs = [
  { id: 'travel', label: '穿越', axis: 'trigger', parentId: null, aliases: ['异界行'], notes: null },
  { id: 'duel', label: '对决', axis: 'event', parentId: null, aliases: [], notes: null },
];

const fixtureAuthors = [
  {
    id: 'test-author-1',
    name: '测试作者',
    aliases: [],
    platformAuthorIds: { 'test-platform': '1' },
    notes: null,
  },
];

const fixturePlatforms = {
  platforms: [
    {
      id: 'test-platform',
      name: '测试平台',
      chargeModel: 'free',
      metricKeys: [],
      syncedAt: null,
      notes: null,
    },
  ],
  boards: [],
};

const buildBook = (input: {
  id: string;
  title: string;
  altTitles?: string[];
  texts: string[];
  includeExisting?: boolean;
  authors?: Array<{ authorId: string; role: 'author' | 'coauthor' | 'editor'; order: number }>;
}): Record<string, unknown> => {
  let cumulative = 0;
  const chapters = input.texts.map((text, index) => {
    const charCount = countNonWhitespace(text);
    cumulative += charCount;
    return {
      index: index + 1,
      title: `第${index + 1}章 合成`,
      charCount,
      charLength: text.length,
      cumulativeCharCount: cumulative,
      sha256: sha256Text(text),
      fileName: `${String(index + 1).padStart(2, '0')}.txt`,
      droppedLines: 0,
      metrics: null,
    };
  });
  const totalCharCount = cumulative;
  const novelSource =
    input.texts.length > 0
      ? {
          acquiredFrom: 'manual',
          acquiredAt: '2026-12-20',
          rawFileName: `${input.id}.txt`,
          rawSha256: 'a'.repeat(64),
          encoding: 'utf-8',
          chapterCount: input.texts.length,
          totalCharCount,
          sampledChapterCount: input.texts.length,
          sampledCharCount: totalCharCount,
          droppedLineCount: 0,
          splitRuleVersion: 'split-test',
          splitPolicy: { dropLeadingLines: 0, excludedLines: [], manualBoundaries: [] },
          notes: null,
        }
      : null;
  const includeExisting = input.includeExisting === true && chapters.length > 0;
  const existingObservation = includeExisting
    ? [
        {
          id: 'obs-existing',
          dimensionId: 'stageMarker',
          fromChapter: 1,
          fromChar: 0,
          fromCumulativeChar: 0,
          toChapter: null,
          toChar: null,
          toCumulativeChar: null,
          value: null,
          state: 'absent',
          note: '旧观测内容',
          confidence: 'medium',
          annotator: 'fixture-old',
          annotatedAt: '2026-01-01',
        },
      ]
    : [];
  const existingEvidence = includeExisting
    ? [
        {
          id: 'ev-existing',
          observationId: 'obs-existing',
          quoteText: '旧引文内容',
          locatorChapter: 1,
          locatorCharStart: 0,
          locatorCharEnd: 5,
          chapterSha256: chapters[0]!.sha256,
          sourceRef: '旧出处',
          quoteKind: 'evidence',
          notes: null,
        },
      ]
    : [];
  return {
    book: {
      id: input.id,
      title: input.title,
      altTitles: input.altTitles ?? [],
      platformId: 'test-platform',
      platformBookId: '1',
      platformCategory: ['合成分类'],
      platformTags: ['禁止标签'],
      status: 'unknown',
      genderChannel: 'unknown',
      wordCount: null,
      publishStartYear: null,
      synopsis: '禁止简介内容',
      importanceTier: 'head',
      includedReason: ['禁止入选理由'],
      sourceKind: 'manual',
      sourceUrl: null,
      createdAt: '2026-12-20',
      updatedAt: '2026-12-20',
      notes: '禁止备注内容',
    },
    authors: input.authors ?? [{ authorId: 'test-author-1', role: 'author', order: 1 }],
    novelSource,
    chapters,
    observations: existingObservation,
    evidences: existingEvidence,
    metrics: [],
  };
};

const createRoot = (
  options: {
    dimensions?: unknown;
    book?: unknown;
    texts?: string[];
    writeCorpus?: boolean;
    includeSecondBook?: boolean;
    authorsFile?: unknown;
  } = {},
): { root: string; bookPath: string } => {
  const root = mkdtempSync(join(tmpdir(), 'webnovel-skill-'));
  roots.push(root);
  const texts = options.texts ?? [text1, text2];
  const book =
    options.book ??
    buildBook({
      id: 'test-book',
      title: '合成测试书',
      altTitles: ['第一种叫法'],
      texts,
      includeExisting: true,
    });
  const bookPath = join(root, 'data/library/books/test-book.json');
  writeJson(bookPath, book);
  if (options.includeSecondBook) {
    writeJson(
      join(root, 'data/library/books/test-book-2.json'),
      buildBook({
        id: 'test-book-2',
        title: '第二本测试书',
        altTitles: ['第一种叫法'],
        texts: [text2],
        includeExisting: false,
      }),
    );
  }
  writeJson(join(root, 'data/library/dimensions.json'), options.dimensions ?? fixtureDimensions);
  writeJson(join(root, 'data/library/paradigms.json'), fixtureParadigms);
  writeJson(join(root, 'data/library/motifs.json'), fixtureMotifs);
  writeJson(join(root, 'data/library/authors.json'), options.authorsFile ?? fixtureAuthors);
  writeJson(join(root, 'data/library/platforms.json'), fixturePlatforms);
  if (options.writeCorpus !== false) {
    const corpusDir = join(root, 'data/preprocess-novel/test-book');
    mkdirSync(corpusDir, { recursive: true });
    for (const [index, text] of texts.entries()) {
      writeFileSync(join(corpusDir, `${String(index + 1).padStart(2, '0')}.txt`), text, 'utf8');
    }
  }
  return { root, bookPath };
};

const markerStart = text1.indexOf(quoteFixture.marker);
const markerCumulative = countNonWhitespace(text1.slice(0, markerStart));
const talkStart = text2.indexOf(quoteFixture.talk);
const repeatedSecondStart = text1.lastIndexOf(quoteFixture.repeated);
const chapter1Count = countNonWhitespace(text1);
const budgetForMain = Math.min(2000, Math.floor((chapter1Count + countNonWhitespace(text2)) * 0.03));

const makeEvidence = (input: {
  text: string;
  chapter: number;
  quote: string;
  bookTitle?: string;
}): DraftEvidenceInput => {
  const start = input.text.indexOf(input.quote);
  if (start < 0) throw new Error(`引文未找到：${input.quote}`);
  return {
    quoteText: input.quote,
    locatorChapter: input.chapter,
    locatorCharStart: start,
    locatorCharEnd: start + input.quote.length,
    chapterSha256: sha256Text(input.text),
    sourceRef: `《${input.bookTitle ?? '合成测试书'}》测试作者 · 第 ${input.chapter} 章`,
    quoteKind: 'evidence',
    notes: null,
  };
};

const makeValidDraft = (version: string): Draft => ({
  bookId: 'test-book',
  producer: expectedProducer(version),
  createdAt: '2026-12-20T08:30:00Z',
  observations: [
    {
      dimensionId: 'stageMarker',
      state: 'assessed',
      value: null,
      fromChapter: 1,
      fromChar: markerStart,
      fromCumulativeChar: markerCumulative,
      toChapter: null,
      toChar: null,
      toCumulativeChar: null,
      note: '首次标记',
      confidence: 'high',
      evidences: [makeEvidence({ text: text1, chapter: 1, quote: quoteFixture.marker })],
    },
    {
      dimensionId: 'sceneKinds',
      state: 'assessed',
      value: 'fight',
      note: '战斗场景',
      confidence: 'high',
      evidences: [makeEvidence({ text: text1, chapter: 1, quote: quoteFixture.fight })],
    },
    {
      dimensionId: 'sceneKinds',
      state: 'assessed',
      value: 'talk',
      note: '边界判断：对话场景是否成立',
      confidence: 'low',
      evidences: [makeEvidence({ text: text2, chapter: 2, quote: quoteFixture.talk })],
    },
    {
      dimensionId: 'openingTrigger',
      state: 'assessed',
      value: 'travel',
      note: '触发词条',
      confidence: 'medium',
      evidences: [makeEvidence({ text: text1, chapter: 1, quote: quoteFixture.trigger })],
    },
  ],
});

const largeBlock = (index: number): string => `甲${String(index).padStart(3, '0')}${'乙'.repeat(96)}`;
const largeText = Array.from({ length: 1000 }, (_, index) => largeBlock(index)).join('');

const makeLargeDraft = (version: string, stageEvidenceCount: number): Draft => {
  const largeEvidence = (index: number): DraftEvidenceInput => ({
    quoteText: largeBlock(index),
    locatorChapter: 1,
    locatorCharStart: index * 100,
    locatorCharEnd: index * 100 + 100,
    chapterSha256: sha256Text(largeText),
    sourceRef: '《预算样本书》测试作者 · 第 1 章',
    quoteKind: 'evidence',
    notes: null,
  });
  const stageEvidences = Array.from({ length: stageEvidenceCount }, (_, index) => largeEvidence(index));
  return {
    bookId: 'test-book',
    producer: expectedProducer(version),
    createdAt: '2026-12-20T09:00:00Z',
    observations: [
      {
        dimensionId: 'stageMarker',
        state: 'assessed',
        value: null,
        fromChapter: 1,
        fromChar: 0,
        fromCumulativeChar: 0,
        note: '首段标记',
        confidence: 'high',
        evidences: stageEvidences,
      },
      {
        dimensionId: 'sceneKinds',
        state: 'assessed',
        value: 'fight',
        note: '战斗场景',
        confidence: 'high',
        evidences: [largeEvidence(stageEvidenceCount)],
      },
      {
        dimensionId: 'openingTrigger',
        state: 'assessed',
        value: 'travel',
        note: '触发词条',
        confidence: 'medium',
        evidences: [largeEvidence(stageEvidenceCount + 1)],
      },
    ],
  };
};

const failedWith = (
  result: SkillValidationResult,
  pathPattern: RegExp,
  messagePattern: RegExp,
): boolean =>
  !result.ok &&
  result.errors.some((issue) => pathPattern.test(issue.path) && messagePattern.test(issue.message));

const FORBIDDEN_KEYS = new Set([
  'synopsis',
  'platformTags',
  'importanceTier',
  'includedReason',
  'observations',
  'evidences',
]);

const findForbiddenKeys = (value: unknown, path: string[] = []): string[] => {
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => findForbiddenKeys(entry, [...path, String(index)]));
  }
  if (typeof value === 'object' && value !== null) {
    const found: string[] = [];
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key)) found.push([...path, key].join('.'));
      if (key === 'notes' && path.length === 1 && path[0] === 'book') {
        found.push([...path, key].join('.'));
      }
      found.push(...findForbiddenKeys(child, [...path, key]));
    }
    return found;
  }
  return [];
};

const scriptPath = (name: string): string => fileURLToPath(new URL(`./${name}`, import.meta.url));

const runCli = (script: string, args: string[], cwd: string): ReturnType<typeof spawnSync> =>
  spawnSync(process.execPath, [scriptPath(script), ...args], { cwd, encoding: 'utf8' });

const main = (): void => {
  const version = readSkillVersion();
  const producer = expectedProducer(version);
  const skillText = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
  check(
    'producer：读取 SKILL.md metadata.version 且 draft:<producer> ≤40 字符',
    version.length > 0 &&
      skillText.includes(`version: "${version}"`) &&
      producer === `webnovel-opening-review/${version}` &&
      `draft:${producer}`.length <= 40,
    `version=${version} producer=${producer} draftLen=${`draft:${producer}`.length}`,
  );

  const mainRoot = createRoot({ includeSecondBook: true });
  const bookBefore = readFileSync(mainRoot.bookPath, 'utf8');
  const briefById = buildBrief({ root: mainRoot.root, query: 'test-book' });
  check('brief：精确 bookId 成功输出', briefById.ok, briefById.ok ? '' : JSON.stringify(briefById.errors));
  if (briefById.ok) {
    const brief = briefById.brief;
    check(
      'brief：动态字典与 reviewGuide 完整（非固定 18）',
      brief.dimensions.length === fixtureDimensions.length &&
        brief.dimensions.length !== 18 &&
        brief.dimensions.every(
          (dim) =>
            dim.reviewGuide !== null &&
            dim.reviewGuide.criterion.trim().length > 0 &&
            dim.reviewGuide.evidence.trim().length > 0,
        ) &&
        brief.skillVersion === version &&
        brief.producer === producer,
      JSON.stringify({ count: brief.dimensions.length, producer: brief.producer }),
    );
    check(
      'brief：书目录白名单投影与词表字段正确',
      brief.book.id === 'test-book' &&
        brief.book.title === '合成测试书' &&
        brief.book.authors.join('、') === '测试作者' &&
        brief.book.platform.name === '测试平台' &&
        brief.book.category.join('、') === '合成分类' &&
        brief.paradigms[0]?.label === '快热型' &&
        brief.motifs.trigger.some((motif) => motif.id === 'travel' && motif.label === '穿越') &&
        brief.motifs.event.some((motif) => motif.id === 'duel' && motif.label === '对决') &&
        brief.chapters.length === 2 &&
        brief.chapters[0]?.path === 'data/preprocess-novel/test-book/01.txt' &&
        brief.chapters[0]?.sha256 === sha256Text(text1) &&
        brief.chapters[1]?.cumulativeCharCount === chapter1Count + countNonWhitespace(text2) &&
        brief.sample.chapterCount === 2 &&
        brief.sample.sampledCharCount === chapter1Count + countNonWhitespace(text2),
      JSON.stringify(brief.book),
    );
    const briefJson = JSON.stringify(brief);
    const forbiddenKeys = findForbiddenKeys(brief);
    const forbiddenValues = [
      '禁止简介',
      '禁止标签',
      '禁止入选理由',
      '禁止备注',
      '旧观测',
      '旧引文',
    ].filter((value) => briefJson.includes(value));
    check(
      'brief：白名单投影不含禁用字段与既有观测/证据',
      forbiddenKeys.length === 0 &&
        forbiddenValues.length === 0 &&
        !('notes' in brief.book) &&
        !('platformTags' in brief.book) &&
        !('synopsis' in brief.book),
      JSON.stringify({ forbiddenKeys, forbiddenValues }),
    );
  }
  const briefByTitle = buildBrief({ root: mainRoot.root, query: '合成测试书' });
  check('brief：精确书名匹配', briefByTitle.ok, briefByTitle.ok ? '' : JSON.stringify(briefByTitle.errors));
  const editorAuthor = {
    id: 'test-editor-1',
    name: '测试编辑',
    aliases: [],
    platformAuthorIds: {},
    notes: null,
  };
  const editorAuthorsFile = [...fixtureAuthors, editorAuthor];
  const editorRoot = createRoot({
    authorsFile: editorAuthorsFile,
    book: buildBook({
      id: 'test-book',
      title: '合成测试书',
      texts: [text1, text2],
      includeExisting: false,
      authors: [
        { authorId: 'test-editor-1', role: 'editor', order: 1 },
        { authorId: 'test-author-1', role: 'author', order: 2 },
      ],
    }),
  });
  const editorBrief = buildBrief({ root: editorRoot.root, query: 'test-book' });
  const editorOnlyRoot = createRoot({
    authorsFile: editorAuthorsFile,
    book: buildBook({
      id: 'test-book',
      title: '合成测试书',
      texts: [text1, text2],
      includeExisting: false,
      authors: [{ authorId: 'test-editor-1', role: 'editor', order: 1 }],
    }),
  });
  const editorOnlyBrief = buildBrief({ root: editorOnlyRoot.root, query: 'test-book' });
  check(
    'brief：作者列表过滤 editor 角色，全 editor 时回退保留',
    editorBrief.ok &&
      editorBrief.brief.book.authors.join('、') === '测试作者' &&
      editorOnlyBrief.ok &&
      editorOnlyBrief.brief.book.authors.join('、') === '测试编辑',
    JSON.stringify({
      filtered: editorBrief.ok ? editorBrief.brief.book.authors : editorBrief.errors,
      fallback: editorOnlyBrief.ok ? editorOnlyBrief.brief.book.authors : editorOnlyBrief.errors,
    }),
  );
  const briefAmbiguous = buildBrief({ root: mainRoot.root, query: '第一种叫法' });
  check(
    'brief：书名别名歧义停止并列出候选',
    !briefAmbiguous.ok &&
      briefAmbiguous.exitCode === 2 &&
      briefAmbiguous.errors.some((issue) => issue.message.includes('多本')) &&
      (briefAmbiguous.candidates ?? []).length === 2 &&
      (briefAmbiguous.candidates ?? []).some((entry) => entry.id === 'test-book') &&
      (briefAmbiguous.candidates ?? []).some((entry) => entry.id === 'test-book-2'),
    briefAmbiguous.ok ? '意外成功' : JSON.stringify(briefAmbiguous.errors),
  );
  const briefNotFound = buildBrief({ root: mainRoot.root, query: '不存在的书名' });
  check(
    'brief：未命中也停止并列出候选',
    !briefNotFound.ok &&
      briefNotFound.exitCode === 2 &&
      briefNotFound.errors.some((issue) => issue.message.includes('当前候选')) &&
      (briefNotFound.candidates ?? []).some((entry) => entry.id === 'test-book'),
    briefNotFound.ok ? '意外成功' : JSON.stringify(briefNotFound.errors),
  );
  const briefCli = runCli('brief.ts', ['--book', 'test-book'], mainRoot.root);
  let briefCliBookId = '';
  try {
    briefCliBookId = (JSON.parse(String(briefCli.stdout ?? '')) as { book?: { id?: string } }).book?.id ?? '';
  } catch {
    briefCliBookId = '';
  }
  check(
    'brief CLI：从 fixture 工作目录运行输出 JSON',
    briefCli.status === 0 && briefCliBookId === 'test-book',
    `status=${String(briefCli.status)} stderr=${String(briefCli.stderr)}`,
  );

  const noGuideDimensions = fixtureDimensions.map((dim, index) =>
    index === 0 ? { ...dim, reviewGuide: null } : dim,
  );
  const noGuideRoot = createRoot({ dimensions: noGuideDimensions });
  const briefNoGuide = buildBrief({ root: noGuideRoot.root, query: 'test-book' });
  check(
    'brief：缺 reviewGuide 明确报错',
    !briefNoGuide.ok &&
      briefNoGuide.errors.some(
        (issue) => issue.path.includes('stageMarker') && /reviewGuide/.test(issue.message),
      ),
    briefNoGuide.ok ? '意外成功' : JSON.stringify(briefNoGuide.errors),
  );
  const missingCorpusRoot = createRoot({ writeCorpus: false });
  const briefMissingCorpus = buildBrief({ root: missingCorpusRoot.root, query: 'test-book' });
  check(
    'brief：本机缺样本给出可执行提示',
    !briefMissingCorpus.ok &&
      briefMissingCorpus.exitCode === 3 &&
      briefMissingCorpus.errors.some((issue) => issue.message.includes('请先完成切章')),
    briefMissingCorpus.ok ? '意外成功' : JSON.stringify(briefMissingCorpus.errors),
  );
  const unsplitRoot = createRoot({
    book: buildBook({ id: 'test-book', title: '合成测试书', altTitles: [], texts: [], includeExisting: false }),
    texts: [],
    writeCorpus: false,
  });
  const briefUnsplit = buildBrief({ root: unsplitRoot.root, query: 'test-book' });
  check(
    'brief：未切章书目明确报错',
    !briefUnsplit.ok &&
      briefUnsplit.exitCode === 3 &&
      briefUnsplit.errors.some((issue) => issue.message.includes('尚无切章事实')),
    briefUnsplit.ok ? '意外成功' : JSON.stringify(briefUnsplit.errors),
  );
  const staleRoot = createRoot();
  writeFileSync(join(staleRoot.root, 'data/preprocess-novel/test-book/01.txt'), `${text1}改动`, 'utf8');
  const briefStale = buildBrief({ root: staleRoot.root, query: 'test-book' });
  check(
    'brief：本机样本与事实源不一致（stale）报错',
    !briefStale.ok &&
      briefStale.exitCode === 3 &&
      briefStale.errors.some(
        (issue) => issue.message.includes('不一致') && issue.code === 'stale-corpus',
      ),
    briefStale.ok ? '意外成功' : JSON.stringify(briefStale.errors),
  );

  const locateUnique = locateQuote({
    root: mainRoot.root,
    bookId: 'test-book',
    chapter: 1,
    quote: quoteFixture.marker,
  });
  check(
    'locate：唯一命中返回偏移、累计坐标与 sha256',
    locateUnique.ok &&
      locateUnique.output.matches.length === 1 &&
      locateUnique.output.matches[0]?.startChar === markerStart &&
      locateUnique.output.matches[0]?.endChar === markerStart + quoteFixture.marker.length &&
      locateUnique.output.matches[0]?.cumulativeChar === markerCumulative &&
      locateUnique.output.sha256 === sha256Text(text1),
    JSON.stringify(locateUnique),
  );
  const locateChapter2 = locateQuote({
    root: mainRoot.root,
    bookId: 'test-book',
    chapter: 2,
    quote: quoteFixture.talk,
  });
  const talkCumulative = chapter1Count + countNonWhitespace(text2.slice(0, talkStart));
  check(
    'locate：跨章累计坐标沿用前一章累计字数',
    locateChapter2.ok &&
      locateChapter2.output.matches.length === 1 &&
      locateChapter2.output.matches[0]?.cumulativeChar === talkCumulative &&
      locateChapter2.output.sha256 === sha256Text(text2),
    JSON.stringify(locateChapter2),
  );
  const locateZero = locateQuote({
    root: mainRoot.root,
    bookId: 'test-book',
    chapter: 1,
    quote: quoteFixture.missing,
  });
  check(
    'locate：零命中非零退出',
    !locateZero.ok &&
      locateZero.exitCode === 1 &&
      locateZero.output?.matches.length === 0 &&
      locateZero.errors.some((issue) => issue.message.includes('未在第 1 章找到')),
    JSON.stringify(locateZero),
  );
  const locateMulti = locateQuote({
    root: mainRoot.root,
    bookId: 'test-book',
    chapter: 1,
    quote: quoteFixture.repeated,
  });
  const repeatedSecondCumulative = countNonWhitespace(text1.slice(0, repeatedSecondStart));
  check(
    'locate：多命中非零退出并列出全部候选',
    !locateMulti.ok &&
      locateMulti.exitCode === 1 &&
      locateMulti.output?.matches.length === 2 &&
      locateMulti.output.matches[1]?.startChar === repeatedSecondStart &&
      locateMulti.output.matches[1]?.cumulativeChar === repeatedSecondCumulative &&
      locateMulti.errors.some((issue) => issue.message.includes('命中 2 处')),
    JSON.stringify(locateMulti),
  );
  const locateOccurrence = locateQuote({
    root: mainRoot.root,
    bookId: 'test-book',
    chapter: 1,
    quote: quoteFixture.repeated,
    occurrence: 2,
  });
  check(
    'locate：--occurrence 选第 N 处',
    locateOccurrence.ok &&
      locateOccurrence.output.matches.length === 1 &&
      locateOccurrence.output.matches[0]?.startChar === repeatedSecondStart &&
      locateOccurrence.output.matches[0]?.cumulativeChar === repeatedSecondCumulative,
    JSON.stringify(locateOccurrence),
  );
  const locateOutOfRange = locateQuote({
    root: mainRoot.root,
    bookId: 'test-book',
    chapter: 1,
    quote: quoteFixture.repeated,
    occurrence: 3,
  });
  check(
    'locate：--occurrence 越界报错',
    !locateOutOfRange.ok &&
      locateOutOfRange.exitCode === 1 &&
      locateOutOfRange.errors.some((issue) => issue.message.includes('超出')),
    JSON.stringify(locateOutOfRange),
  );
  const locateCliMulti = runCli(
    'locate.ts',
    ['--book', 'test-book', '--chapter', '1', '--quote', quoteFixture.repeated],
    mainRoot.root,
  );
  let locateCliCount = -1;
  try {
    locateCliCount = (JSON.parse(String(locateCliMulti.stdout ?? '')) as { matches?: unknown[] }).matches?.length ?? -1;
  } catch {
    locateCliCount = -1;
  }
  check(
    'locate CLI：多命中非零退出但 stdout JSON 列出候选',
    locateCliMulti.status !== 0 &&
      locateCliCount === 2 &&
      String(locateCliMulti.stderr ?? '').includes('--occurrence'),
    `status=${String(locateCliMulti.status)} stderr=${String(locateCliMulti.stderr)}`,
  );
  const locateCliOccurrence = runCli(
    'locate.ts',
    ['--book', 'test-book', '--chapter', '1', '--quote', quoteFixture.repeated, '--occurrence', '2'],
    mainRoot.root,
  );
  check(
    'locate CLI：指定 occurrence 成功选中',
    locateCliOccurrence.status === 0 &&
      String(locateCliOccurrence.stdout ?? '').includes(String(repeatedSecondStart)),
    `status=${String(locateCliOccurrence.status)} stderr=${String(locateCliOccurrence.stderr)}`,
  );

  const validDraft = makeValidDraft(version);
  const validated = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: validDraft,
  });
  check(
    'validate：合法草稿通过并按维度汇总摘要',
    validated.ok &&
      validated.warnings.length === 0 &&
      validated.summary.dimensions === fixtureDimensions.length &&
      validated.summary.assessed === fixtureDimensions.length &&
      validated.summary.absent === 0 &&
      validated.summary.na === 0 &&
      validated.summary.evidences === 4 &&
      validated.summary.quoteChars ===
        [quoteFixture.marker, quoteFixture.fight, quoteFixture.talk, quoteFixture.trigger].reduce(
          (sum, quote) => sum + quote.length,
          0,
        ) &&
      validated.summary.budget === budgetForMain,
    JSON.stringify(validated.ok ? validated.summary : validated.errors),
  );

  const mixedMulti = makeValidDraft(version);
  Object.assign(mixedMulti.observations[2]!, {
    state: 'absent',
    value: null,
    note: '样本内未出现对话场景',
    confidence: 'medium',
    evidences: [],
  });
  const mixedMultiResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: mixedMulti,
  });
  check(
    'validate：multi 维度不得混用 assessed 与 absent/na',
    failedWith(mixedMultiResult, /observations\[2\]\.state/, /不得混用 assessed 与 absent\/na/),
    mixedMultiResult.ok ? '意外成功' : JSON.stringify(mixedMultiResult.errors),
  );

  const coverageStates = makeValidDraft(version);
  coverageStates.observations = [
    coverageStates.observations[0]!,
    {
      dimensionId: 'sceneKinds',
      state: 'absent',
      value: null,
      note: '样本内未见战斗或对话场景',
      confidence: 'medium',
      evidences: [],
    },
    {
      dimensionId: 'openingTrigger',
      state: 'na',
      value: null,
      note: '该书不适用开篇触发',
      confidence: 'medium',
      evidences: [],
    },
  ];
  const coverageStatesResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: coverageStates,
  });
  check(
    'validate：覆盖摘要维度总数=已判定+未出现/未闭合+不适用',
    coverageStatesResult.ok &&
      coverageStatesResult.summary.dimensions === fixtureDimensions.length &&
      coverageStatesResult.summary.assessed === 1 &&
      coverageStatesResult.summary.absent === 1 &&
      coverageStatesResult.summary.na === 1 &&
      coverageStatesResult.summary.dimensions ===
        coverageStatesResult.summary.assessed +
          coverageStatesResult.summary.absent +
          coverageStatesResult.summary.na,
    JSON.stringify(coverageStatesResult.ok ? coverageStatesResult.summary : coverageStatesResult.errors),
  );

  const badSourceRef = makeValidDraft(version);
  badSourceRef.observations[0]!.evidences![0]!.sourceRef = '合成测试书 测试作者 第 1 章';
  const badSourceRefResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: badSourceRef,
  });
  check(
    'validate：sourceRef 宽松格式校验',
    failedWith(
      badSourceRefResult,
      /observations\[0\]\.evidences\[0\]\.sourceRef/,
      /以「《」开头、包含「· 第」并以「章」结尾/,
    ),
    badSourceRefResult.ok ? '意外成功' : JSON.stringify(badSourceRefResult.errors),
  );

  const missingDimension = makeValidDraft(version);
  missingDimension.observations = missingDimension.observations.filter(
    (observation) => observation.dimensionId !== 'openingTrigger',
  );
  const missingDimensionResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: missingDimension,
  });
  check(
    'validate：覆盖缺失维度报错',
    failedWith(missingDimensionResult, /^observations$/, /缺少维度.*openingTrigger/),
    missingDimensionResult.ok ? '意外成功' : JSON.stringify(missingDimensionResult.errors),
  );

  const noEvidenceDraft = makeValidDraft(version);
  noEvidenceDraft.observations[0]!.evidences = [];
  const noEvidenceResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: noEvidenceDraft,
  });
  check(
    'validate：assessed 维度无证据报错（按维度）',
    failedWith(noEvidenceResult, /observations\[0\]\.evidences/, /至少需要 1 条证据/),
    noEvidenceResult.ok ? '意外成功' : JSON.stringify(noEvidenceResult.errors),
  );

  const absentWithPosition = makeValidDraft(version);
  Object.assign(absentWithPosition.observations[0]!, {
    state: 'absent',
    value: null,
    note: '样本内未见',
    evidences: [],
  });
  const absentPositionResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: absentWithPosition,
  });
  check(
    'validate：absent 带位置被核心校验拒绝',
    failedWith(absentPositionResult, /observations\[0\]\.fromChapter/, /六个位置字段必须全空/),
    absentPositionResult.ok ? '意外成功' : JSON.stringify(absentPositionResult.errors),
  );

  const absentWithEvidence = makeValidDraft(version);
  Object.assign(absentWithEvidence.observations[0]!, {
    state: 'absent',
    value: null,
    fromChapter: null,
    fromChar: null,
    fromCumulativeChar: null,
    note: '样本内未见',
  });
  const absentEvidenceResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: absentWithEvidence,
  });
  check(
    'validate：absent 挂证据报错',
    failedWith(absentEvidenceResult, /observations\[0\]\.evidences/, /不得挂证据/),
    absentEvidenceResult.ok ? '意外成功' : JSON.stringify(absentEvidenceResult.errors),
  );

  const absentNoNote = makeValidDraft(version);
  Object.assign(absentNoNote.observations[0]!, {
    state: 'absent',
    value: null,
    fromChapter: null,
    fromChar: null,
    fromCumulativeChar: null,
    note: null,
    evidences: [],
  });
  const absentNoNoteResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: absentNoNote,
  });
  check(
    'validate：absent 无 note 报错',
    failedWith(absentNoNoteResult, /observations\[0\]\.note/, /必须用 note/),
    absentNoNoteResult.ok ? '意外成功' : JSON.stringify(absentNoNoteResult.errors),
  );

  const naNoNote = makeValidDraft(version);
  Object.assign(naNoNote.observations[3]!, {
    state: 'na',
    value: null,
    note: null,
    evidences: [],
  });
  const naNoNoteResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: naNoNote,
  });
  check(
    'validate：na 无 note 报错',
    failedWith(naNoNoteResult, /observations\[3\]\.note/, /state=na/),
    naNoNoteResult.ok ? '意外成功' : JSON.stringify(naNoNoteResult.errors),
  );

  const naWithEvidence = makeValidDraft(version);
  Object.assign(naWithEvidence.observations[3]!, { state: 'na', value: null, note: '不适用原因' });
  const naEvidenceResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: naWithEvidence,
  });
  check(
    'validate：na 挂证据报错',
    failedWith(naEvidenceResult, /observations\[3\]\.evidences/, /不得挂证据/),
    naEvidenceResult.ok ? '意外成功' : JSON.stringify(naEvidenceResult.errors),
  );

  const naWithPosition = makeValidDraft(version);
  Object.assign(naWithPosition.observations[0]!, {
    state: 'na',
    value: null,
    note: '不适用原因',
    evidences: [],
  });
  const naPositionResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: naWithPosition,
  });
  check(
    'validate：na 带位置被核心校验拒绝',
    failedWith(naPositionResult, /observations\[0\]\.fromChapter/, /六个位置字段必须全空/),
    naPositionResult.ok ? '意外成功' : JSON.stringify(naPositionResult.errors),
  );

  const duplicateSingle = makeValidDraft(version);
  const duplicateObservation = structuredClone(duplicateSingle.observations[0]!);
  duplicateObservation.evidences = [];
  duplicateSingle.observations.push(duplicateObservation);
  const duplicateSingleResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: duplicateSingle,
  });
  check(
    'validate：single 维度重复观测报错',
    failedWith(duplicateSingleResult, /observations\[4\]\.dimensionId/, /单值维度 stageMarker 重复/),
    duplicateSingleResult.ok ? '意外成功' : JSON.stringify(duplicateSingleResult.errors),
  );

  const lowNoNote = makeValidDraft(version);
  lowNoNote.observations[2]!.note = null;
  const lowNoNoteResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: lowNoNote,
  });
  check(
    'validate：低置信无 note 报错',
    failedWith(lowNoNoteResult, /observations\[2\]\.note/, /confidence=low/),
    lowNoNoteResult.ok ? '意外成功' : JSON.stringify(lowNoNoteResult.errors),
  );

  const missingCreatedAt = makeValidDraft(version);
  delete missingCreatedAt.createdAt;
  const missingCreatedAtResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: missingCreatedAt,
  });
  check(
    'validate：createdAt 缺失报错',
    failedWith(missingCreatedAtResult, /^createdAt$/, /必填/),
    missingCreatedAtResult.ok ? '意外成功' : JSON.stringify(missingCreatedAtResult.errors),
  );
  const invalidCreatedAt = makeValidDraft(version);
  invalidCreatedAt.createdAt = '2026-12-20T08:30:00+08:00';
  const invalidCreatedAtResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: invalidCreatedAt,
  });
  check(
    'validate：createdAt 非法 UTC 报文报错',
    !invalidCreatedAtResult.ok &&
      invalidCreatedAtResult.errors.some(
        (issue) => issue.path === 'createdAt' && /ISO 8601 UTC/.test(issue.message),
      ),
    invalidCreatedAtResult.ok ? '意外成功' : JSON.stringify(invalidCreatedAtResult.errors),
  );
  const impossibleCreatedAt = makeValidDraft(version);
  impossibleCreatedAt.createdAt = '2026-13-40T99:99:99Z';
  const impossibleCreatedAtResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: impossibleCreatedAt,
  });
  check(
    'validate：createdAt 非法日历时刻报错',
    failedWith(impossibleCreatedAtResult, /^createdAt$/, /合法的 ISO 8601 UTC/),
    impossibleCreatedAtResult.ok ? '意外成功' : JSON.stringify(impossibleCreatedAtResult.errors),
  );

  const duplicateQuote = makeValidDraft(version);
  duplicateQuote.observations[2]!.evidences = [
    structuredClone(duplicateQuote.observations[1]!.evidences![0]!),
  ];
  const duplicateQuoteResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: duplicateQuote,
  });
  check(
    'validate：同一维度引文重复挂载报错',
    failedWith(duplicateQuoteResult, /observations\[2\]\.evidences\[0\]/, /引文重复挂载/),
    duplicateQuoteResult.ok ? '意外成功' : JSON.stringify(duplicateQuoteResult.errors),
  );

  const wrongAxisDraft = makeValidDraft(version);
  wrongAxisDraft.observations[3]!.value = 'duel';
  const wrongAxisResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: wrongAxisDraft,
  });
  check(
    'validate：motif 错轴由共享规则拒绝',
    failedWith(wrongAxisResult, /observations\[3\]\.value/, /只接受 axis=trigger/),
    wrongAxisResult.ok ? '意外成功' : JSON.stringify(wrongAxisResult.errors),
  );

  const noGuideValidated = validateSkillDraft({
    root: noGuideRoot.root,
    bookId: 'test-book',
    raw: makeValidDraft(version),
  });
  check(
    'validate：缺 reviewGuide 报错',
    failedWith(noGuideValidated, /dimensions\.stageMarker\.reviewGuide/, /缺少 reviewGuide/),
    noGuideValidated.ok ? '意外成功' : JSON.stringify(noGuideValidated.errors),
  );

  const wrongProducer = makeValidDraft(version);
  wrongProducer.producer = 'other-agent/1.0.0';
  const wrongProducerResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: wrongProducer,
  });
  check(
    'validate：producer 必须等于约定版本',
    failedWith(wrongProducerResult, /^producer$/, new RegExp(producer.replace('/', '\\/'))),
    wrongProducerResult.ok ? '意外成功' : JSON.stringify(wrongProducerResult.errors),
  );

  const unknownFieldDraft = { ...makeValidDraft(version), extra: true };
  const unknownFieldResult = validateSkillDraft({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: unknownFieldDraft,
  });
  check(
    'validate：未知字段由核心草稿校验拒绝',
    failedWith(unknownFieldResult, /^extra$/, /未知字段/),
    unknownFieldResult.ok ? '意外成功' : JSON.stringify(unknownFieldResult.errors),
  );

  const budgetRoot = createRoot({
    texts: [largeText],
    book: buildBook({
      id: 'test-book',
      title: '预算样本书',
      altTitles: [],
      texts: [largeText],
      includeExisting: false,
    }),
  });
  const budgetResult = validateSkillDraft({
    root: budgetRoot.root,
    bookId: 'test-book',
    raw: makeLargeDraft(version, 21),
  });
  check(
    'validate：引文预算公式给出 warning 而非失败',
    budgetResult.ok &&
      budgetResult.warnings.length === 1 &&
      budgetResult.summary.budget === 2000 &&
      budgetResult.summary.quoteChars === 2300 &&
      budgetResult.warnings[0]?.includes('2000') === true,
    JSON.stringify(budgetResult.ok ? budgetResult : budgetResult.errors),
  );
  const hardLimitResult = validateSkillDraft({
    root: budgetRoot.root,
    bookId: 'test-book',
    raw: makeLargeDraft(version, 32),
  });
  check(
    'validate：引文硬上限由核心校验拒绝',
    failedWith(hardLimitResult, /^evidences$/, /超过 3000 字/),
    hardLimitResult.ok ? '意外成功' : JSON.stringify(hardLimitResult.errors),
  );

  const validDraftPath = join(mainRoot.root, 'valid-draft.json');
  writeJson(validDraftPath, validDraft);
  const validateFileResult = validateFile({
    root: mainRoot.root,
    bookId: 'test-book',
    filePath: validDraftPath,
  });
  check('validate：文件入口与直接校验一致', validateFileResult.ok, validateFileResult.ok ? '' : JSON.stringify(validateFileResult.errors));
  const validateCli = runCli(
    'validate.ts',
    ['--book', 'test-book', '--file', validDraftPath],
    mainRoot.root,
  );
  let validateCliOk = false;
  let validateCliDimensions = 0;
  try {
    const parsed = JSON.parse(String(validateCli.stdout ?? '')) as {
      ok?: boolean;
      summary?: { dimensions?: number };
    };
    validateCliOk = parsed.ok === true;
    validateCliDimensions = parsed.summary?.dimensions ?? 0;
  } catch {
    validateCliOk = false;
  }
  check(
    'validate CLI：输出 JSON 且只读',
    validateCli.status === 0 && validateCliOk && validateCliDimensions === fixtureDimensions.length,
    `status=${String(validateCli.status)} stderr=${String(validateCli.stderr)}`,
  );

  check(
    'report：书名已有书名号时不重复',
    formatReportTitle('《已有书名》') === '《已有书名》' &&
      formatReportTitle('普通书名') === '《普通书名》',
    '',
  );
  const defaultReportPath = join(mainRoot.root, '.data/ai-review/test-book/report.md');
  const directReportA = generateReport({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: makeValidDraft(version),
  });
  const firstDirectReport = existsSync(defaultReportPath)
    ? readFileSync(defaultReportPath, 'utf8')
    : '';
  const directReportB = generateReport({
    root: mainRoot.root,
    bookId: 'test-book',
    raw: makeValidDraft(version),
  });
  const secondDirectReport = existsSync(defaultReportPath)
    ? readFileSync(defaultReportPath, 'utf8')
    : '';
  check(
    'report：合法草稿写入默认路径，两次输出字节一致',
    directReportA.ok &&
      directReportB.ok &&
      directReportA.outputPath === defaultReportPath &&
      directReportB.outputPath === defaultReportPath &&
      directReportA.markdown === directReportB.markdown &&
      firstDirectReport === directReportA.markdown &&
      secondDirectReport === directReportA.markdown,
    directReportA.ok && directReportB.ok ? '' : JSON.stringify([directReportA, directReportB]),
  );
  if (directReportA.ok) {
    const markdown = directReportA.markdown;
    rmSync(defaultReportPath, { force: true });
    const reportCli = runCli(
      'report.ts',
      ['--book', 'test-book', '--file', validDraftPath],
      mainRoot.root,
    );
    const firstDefault = existsSync(defaultReportPath)
      ? readFileSync(defaultReportPath, 'utf8')
      : '';
    rmSync(defaultReportPath, { force: true });
    const reportCliAgain = runCli(
      'report.ts',
      ['--book', 'test-book', '--file', validDraftPath],
      mainRoot.root,
    );
    const secondDefault = existsSync(defaultReportPath)
      ? readFileSync(defaultReportPath, 'utf8')
      : '';
    check(
      'report CLI：默认路径生成且重跑覆盖字节一致',
      reportCli.status === 0 &&
        reportCliAgain.status === 0 &&
        firstDefault === markdown &&
        secondDefault === markdown,
      `status=${String(reportCli.status)}/${String(reportCliAgain.status)} stderr=${String(reportCli.stderr)}`,
    );
    const outsideReportPath = join(mainRoot.root, 'outside-report.md');
    const reportCliOut = runCli(
      'report.ts',
      ['--book', 'test-book', '--file', validDraftPath, '--out', outsideReportPath],
      mainRoot.root,
    );
    check(
      'report CLI：不再接受 --out 参数',
      reportCliOut.status !== 0 &&
        !existsSync(outsideReportPath) &&
        String(reportCliOut.stderr ?? '').includes('未知参数'),
      `status=${String(reportCliOut.status)} stderr=${String(reportCliOut.stderr)}`,
    );
    check(
      'report：固定四节结构与中文显示名/位置/证据正确',
      markdown.startsWith('# 《合成测试书》开头评审报告\n') &&
        markdown.includes('## 审阅范围') &&
        markdown.includes('- 书名：合成测试书') &&
        markdown.includes('- 作者：测试作者') &&
        markdown.includes('- 平台：测试平台') &&
        markdown.includes('- 评审日期：2026-12-20') &&
        markdown.includes(`- Skill 版本：${version}`) &&
        markdown.includes(`- 维度总数：${fixtureDimensions.length}`) &&
        markdown.includes('### 位置') &&
        markdown.includes('#### 阶段标记') &&
        markdown.includes('#### 场景类型') &&
        markdown.includes('#### 开篇触发') &&
        markdown.includes('判定值：战斗') &&
        markdown.includes('判定值：对话') &&
        markdown.includes('判定值：穿越') &&
        markdown.includes(`位置：第 1 章 · 累计第 ${markerCumulative} 字`) &&
        markdown.includes('置信度：低') &&
        markdown.includes('第 1 章「决定出门」——引文为本地阅读副本') &&
        markdown.includes('## 待人工确认') &&
        markdown.includes('低置信：场景类型') &&
        markdown.includes('多值判定：场景类型') &&
        markdown.includes('战斗、对话'),
      markdown.slice(0, 600),
    );
    const reportForbidden = [
      'dimensionId',
      'valueType',
      'cardinality',
      'fromCumulativeChar',
      'locatorCharStart',
      'quoteText',
      'sha256',
      sha256Text(text1),
      'data/library',
      'data/preprocess-novel',
      '.data/',
      '.txt',
      'split-test',
      'splitRuleVersion',
      'synopsis',
      'platformTags',
      '重要性分层',
      '禁止简介',
      '禁止标签',
      '禁止备注',
      '旧观测',
      '旧引文',
      'sourceRef',
    ].filter((token) => markdown.includes(token));
    check(
      'report：不含路径/内部字段名/SHA/规则版本/既有内容',
      reportForbidden.length === 0,
      JSON.stringify(reportForbidden),
    );
  }
  const invalidRoot = createRoot();
  const invalidDraft = makeValidDraft(version);
  invalidDraft.observations = invalidDraft.observations.filter(
    (observation) => observation.dimensionId !== 'openingTrigger',
  );
  const invalidDraftPath = join(invalidRoot.root, 'invalid-draft.json');
  writeJson(invalidDraftPath, invalidDraft);
  const invalidDefaultReportPath = join(invalidRoot.root, '.data/ai-review/test-book/report.md');
  const rejected = generateReportFromFile({
    root: invalidRoot.root,
    bookId: 'test-book',
    filePath: invalidDraftPath,
  });
  const reportCliBad = runCli(
    'report.ts',
    ['--book', 'test-book', '--file', invalidDraftPath],
    invalidRoot.root,
  );
  check(
    'report：非法草稿拒绝生成且不写默认路径',
    !rejected.ok &&
      rejected.exitCode === 1 &&
      reportCliBad.status !== 0 &&
      !existsSync(invalidDefaultReportPath) &&
      !existsSync(join(invalidRoot.root, '.data/ai-review')),
    `status=${String(reportCliBad.status)} stderr=${String(reportCliBad.stderr)}`,
  );

  check(
    '只读/报告脚本不写事实源与待审核草稿目录',
    readFileSync(mainRoot.bookPath, 'utf8') === bookBefore &&
      !existsSync(join(mainRoot.root, '.data/annotation-drafts')),
    '事实源或待审核目录被改动',
  );
};

let fatal: string | null = null;
try {
  main();
} catch (error) {
  fatal = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
for (const root of roots) {
  rmSync(root, { recursive: true, force: true });
}
if (fatal !== null) {
  results.push({ name: '自测执行', ok: false, detail: fatal });
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exitCode = failed.length === 0 ? 0 : 1;
