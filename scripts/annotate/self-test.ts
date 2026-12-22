import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { countNonWhitespace } from '../split/text.ts';
import { loadValidationContext } from './context.ts';
import { runImport, runImportFile } from './store.ts';
import type { AnnotationDraftInput, DraftEvidenceInput, DraftObservationInput } from './draft-schema.ts';
import { validateDraft, type ValidationIssue } from './validate.ts';

type Result = { name: string; ok: boolean; detail: string };
const results: Result[] = [];
const check = (name: string, condition: boolean, detail = ''): void => {
  results.push({ name, ok: condition, detail });
};

const sha256Text = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

const writeJson = (path: string, value: unknown): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};

const dimensions = [
  { id: 'goldenFingerFirst', label: '金手指首现', layer: 'position', valueType: 'position', cardinality: 'single', options: null, optionLabels: null, range: null, refTable: null, source: '测试', isCounterExample: false, notes: null, reviewGuide: null },
  { id: 'suspenseClose', label: '悬念闭合', layer: 'rhythm', valueType: 'position', cardinality: 'single', options: null, optionLabels: null, range: null, refTable: null, source: '测试', isCounterExample: false, notes: null, reviewGuide: null },
  { id: 'incipitFunction', label: '开篇功能', layer: 'form', valueType: 'enum', cardinality: 'single', options: ['coding', 'seducing'], optionLabels: { coding: '编码型', seducing: '诱惑型' }, range: null, refTable: null, source: '测试', isCounterExample: false, notes: null, reviewGuide: null },
  { id: 'openingTrigger', label: '开篇触发', layer: 'plot', valueType: 'ref', cardinality: 'multi', options: null, optionLabels: null, range: null, refTable: 'motif', source: '测试', isCounterExample: false, notes: null, reviewGuide: null },
  { id: 'conflictEscalations', label: '冲突升级次数', layer: 'rhythm', valueType: 'number', cardinality: 'single', options: null, optionLabels: null, range: null, refTable: null, source: '测试', isCounterExample: false, notes: null, reviewGuide: null },
  { id: 'pushEventRatio', label: '推进占比', layer: 'rhythm', valueType: 'ratio', cardinality: 'single', options: null, optionLabels: null, range: null, refTable: null, source: '测试', isCounterExample: false, notes: null, reviewGuide: null },
  { id: 'counterExampleFlags', label: '反例标记', layer: 'paradigm', valueType: 'enum', cardinality: 'multi', options: ['slowBurn'], optionLabels: { slowBurn: '慢热' }, range: null, refTable: null, source: '测试', isCounterExample: true, notes: null, reviewGuide: null },
];

const motifs = [
  { id: 'prisonInvestigation', label: '牢狱破案', axis: 'trigger', parentId: null, aliases: [], notes: null },
  { id: 'marriageRepudiation', label: '退婚', axis: 'event', parentId: null, aliases: [], notes: null },
];

const text1 = `这是第一章的示例文本。示例引文出现在这里。${'填充内容'.repeat(100)}\n第二段继续。`;
const text2 = `第二章正文内容。${'后续文字'.repeat(100)}`;
const quoteStart = text1.indexOf('示例引文');
const quoteEnd = quoteStart + '示例引文'.length;
const chapter1Count = countNonWhitespace(text1);
const chapter2Count = countNonWhitespace(text2);

const makeBook = () => ({
  book: {
    id: 'test-book',
    title: '测试书',
    altTitles: [],
    platformId: 'qidian',
    platformBookId: '',
    platformCategory: [],
    platformTags: [],
    status: 'unknown',
    genderChannel: 'unknown',
    wordCount: null,
    publishStartYear: null,
    synopsis: null,
    importanceTier: 'untiered',
    includedReason: ['自测'],
    sourceKind: 'manual',
    sourceUrl: null,
    createdAt: '2026-12-15',
    updatedAt: '2026-12-15',
    notes: null,
  },
  authors: [],
  novelSource: {
    acquiredFrom: 'manual',
    acquiredAt: '2026-12-15',
    rawFileName: 'test-book.txt',
    rawSha256: 'a'.repeat(64),
    encoding: 'utf-8',
    chapterCount: 2,
    totalCharCount: chapter1Count + chapter2Count,
    sampledChapterCount: 2,
    sampledCharCount: chapter1Count + chapter2Count,
    droppedLineCount: 0,
    splitRuleVersion: 'test',
    splitPolicy: { dropLeadingLines: 0, excludedLines: [], manualBoundaries: [] },
    notes: null,
  },
  chapters: [
    { index: 1, title: '第1章 测试', charCount: chapter1Count, charLength: text1.length, cumulativeCharCount: chapter1Count, sha256: sha256Text(text1), fileName: '01.txt', droppedLines: 0, metrics: null },
    { index: 2, title: '第2章 测试', charCount: chapter2Count, charLength: text2.length, cumulativeCharCount: chapter1Count + chapter2Count, sha256: sha256Text(text2), fileName: '02.txt', droppedLines: 0, metrics: null },
  ],
  observations: [],
  evidences: [],
  metrics: [],
});

const makeRoot = (withCorpus: boolean): { root: string; bookPath: string } => {
  const root = mkdtempSync(join(tmpdir(), 'webnovel-annotate-'));
  writeJson(join(root, 'data/library/books/test-book.json'), makeBook());
  writeJson(join(root, 'data/library/dimensions.json'), dimensions);
  writeJson(join(root, 'data/library/paradigms.json'), []);
  writeJson(join(root, 'data/library/motifs.json'), motifs);
  if (withCorpus) {
    mkdirSync(join(root, 'data/preprocess-novel/test-book'), { recursive: true });
    writeFileSync(join(root, 'data/preprocess-novel/test-book/01.txt'), text1, 'utf8');
    writeFileSync(join(root, 'data/preprocess-novel/test-book/02.txt'), text2, 'utf8');
  }
  return { root, bookPath: join(root, 'data/library/books/test-book.json') };
};

type ValidDraft = AnnotationDraftInput & {
  observations: [
    DraftObservationInput & { evidences: [DraftEvidenceInput] },
    DraftObservationInput,
    DraftObservationInput,
  ];
};

const makeValidDraft = (): ValidDraft => ({
  bookId: 'test-book',
  producer: 'agent-cli/test-0.1',
  createdAt: '2026-12-15T00:00:00Z',
  observations: [
    {
      dimensionId: 'goldenFingerFirst',
      state: 'assessed',
      value: null,
      fromChapter: 1,
      fromChar: quoteStart,
      toChapter: null,
      toChar: null,
      note: '首次出现',
      confidence: 'high',
      annotatedAt: '2026-12-15',
      evidences: [
        {
          quoteText: '示例引文',
          locatorChapter: 1,
          locatorCharStart: quoteStart,
          locatorCharEnd: quoteEnd,
          chapterSha256: sha256Text(text1),
          sourceRef: '测试平台 / 测试作者 / 测试书',
          quoteKind: 'evidence',
          notes: null,
        },
      ],
    },
    {
      dimensionId: 'incipitFunction',
      state: 'assessed',
      value: 'coding',
      confidence: 'medium',
      annotatedAt: '2026-12-15',
    },
    {
      dimensionId: 'suspenseClose',
      state: 'absent',
      value: null,
      fromChapter: null,
      fromChar: null,
      fromCumulativeChar: null,
      toChapter: null,
      toChar: null,
      toCumulativeChar: null,
      confidence: 'low',
      annotatedAt: '2026-12-15',
    },
  ],
}) as ValidDraft;

const hasIssue = (issues: ValidationIssue[] | undefined, path: string, pattern: RegExp): boolean =>
  (issues ?? []).some((issue) => issue.path === path && pattern.test(issue.message));

const expectValidateFailure = (
  name: string,
  result: ReturnType<typeof validateDraft>,
  path: string,
  pattern: RegExp,
): void => {
  check(
    name,
    !result.ok && hasIssue(result.ok ? [] : result.issues, path, pattern),
    result.ok ? '意外成功' : JSON.stringify(result.issues),
  );
};

const main = (): void => {
  const gitignore = readFileSync(join(process.cwd(), '.gitignore'), 'utf8');
  check('.gitignore 覆盖 .data/ 草稿目录', gitignore.split(/\r?\n/u).some((line) => line.trim() === '.data/'), '');
  const { root, bookPath } = makeRoot(true);
  const bookBefore = readFileSync(bookPath, 'utf8');
  const loaded = loadValidationContext({ root, bookId: 'test-book', now: '2026-12-15T00:00:00Z' });
  check('上下文：加载书目/字典/本机章节样本', loaded.ok, loaded.ok ? '' : JSON.stringify(loaded.issues));

  const validDraft = makeValidDraft();
  const expectedCumulative = countNonWhitespace(text1.slice(0, quoteStart));
  const validResult = runImport({ root, bookId: 'test-book', raw: validDraft, now: '2026-12-15T00:00:00Z' });
  check(
    '合法草稿：接受并保存 pending 草稿（含 producer/draftId）',
    validResult.ok &&
      validResult.draft.status === 'pending' &&
      validResult.draft.producer === 'agent-cli/test-0.1' &&
      validResult.draft.draftId.startsWith('draft-test-book-') &&
      existsSync(validResult.path) &&
      validResult.draft.observations[0]?.fromCumulativeChar === expectedCumulative &&
      validResult.draft.observations[0]?.evidences[0]?.quoteKind === 'evidence' &&
      validResult.path.includes(join('.data', 'annotation-drafts')),
    validResult.ok ? JSON.stringify(validResult.draft) : JSON.stringify(validResult.issues),
  );
  check('合法草稿：不修改事实源书目文件', readFileSync(bookPath, 'utf8') === bookBefore, '');
  const stored = validResult.ok ? JSON.parse(readFileSync(validResult.path, 'utf8')) as { status: string; draftId: string; producer: string; observations: unknown[] } : null;
  const expectedDraftId = validResult.ok ? validResult.draft.draftId : null;
  check(
    '草稿落盘：可重新读取且保持 pending',
    stored !== null && stored.status === 'pending' && stored.draftId === expectedDraftId && stored.producer === 'agent-cli/test-0.1' && stored.observations.length === 3,
    stored === null ? '未生成草稿' : JSON.stringify(stored),
  );

  if (loaded.ok) {
    const unknownDraft = makeValidDraft();
    unknownDraft.observations[0].dimensionId = 'unknownDimension';
    expectValidateFailure(
      '拒绝：未知维度并指出位置',
      validateDraft({ raw: unknownDraft, context: loaded.context }),
      'observations[0].dimensionId',
      /未知维度/,
    );

    const badStateValue = makeValidDraft();
    badStateValue.observations[1].value = 'notAnOption';
    expectValidateFailure(
      '拒绝：非法 state/value 并指出位置',
      validateDraft({ raw: badStateValue, context: loaded.context }),
      'observations[1].value',
      /options/,
    );

    const badAbsent = makeValidDraft();
    badAbsent.observations[2].value = 'shouldBeNull';
    expectValidateFailure(
      '拒绝：absent 携带 value',
      validateDraft({ raw: badAbsent, context: loaded.context }),
      'observations[2].value',
      /必须为 null/,
    );

    const badAxis = {
      ...makeValidDraft(),
      observations: [
        ...makeValidDraft().observations,
        {
          dimensionId: 'openingTrigger',
          state: 'assessed' as const,
          value: 'marriageRepudiation',
          confidence: 'medium' as const,
          annotatedAt: '2026-12-15',
        },
      ],
    };
    expectValidateFailure(
      '拒绝：openingTrigger 引用 axis=event 的 motif 并指出位置',
      validateDraft({ raw: badAxis, context: loaded.context }),
      'observations[3].value',
      /只接受 axis=trigger/,
    );

    const badQuoteLength = makeValidDraft();
    badQuoteLength.observations[0].evidences[0].quoteText = '长'.repeat(101);
    expectValidateFailure(
      '拒绝：引文 >100 字并指出位置',
      validateDraft({ raw: badQuoteLength, context: loaded.context }),
      'observations[0].evidences[0].quoteText',
      /1–100/,
    );

    const badOffset = makeValidDraft();
    badOffset.observations[0].fromChar = text1.length + 1;
    expectValidateFailure(
      '拒绝：文件偏移越界并指出位置',
      validateDraft({ raw: badOffset, context: loaded.context }),
      'observations[0].fromChar',
      /超出.*章长度/,
    );

    const badCumulative = makeValidDraft();
    badCumulative.observations[0].fromCumulativeChar = expectedCumulative + 1;
    expectValidateFailure(
      '拒绝：累计坐标与公式不符并指出位置',
      validateDraft({ raw: badCumulative, context: loaded.context }),
      'observations[0].fromCumulativeChar',
      /累计坐标与公式不符/,
    );

    const badSha = makeValidDraft();
    badSha.observations[0].evidences[0].chapterSha256 = '0'.repeat(64);
    expectValidateFailure(
      '拒绝：chapterSha256 不匹配并指出位置',
      validateDraft({ raw: badSha, context: loaded.context }),
      'observations[0].evidences[0].chapterSha256',
      /事实源不一致/,
    );

    const badQuote = makeValidDraft();
    badQuote.observations[0].evidences[0].quoteText = '原文不匹配';
    expectValidateFailure(
      '拒绝：引文与偏移原文不匹配',
      validateDraft({ raw: badQuote, context: loaded.context }),
      'observations[0].evidences[0].quoteText',
      /原文不匹配/,
    );

    const badUnknownKey = { ...makeValidDraft(), extra: true };
    expectValidateFailure(
      '拒绝：未知字段并指出位置',
      validateDraft({ raw: badUnknownKey, context: loaded.context }),
      'extra',
      /未知字段/,
    );

    const bigBook = structuredClone(loaded.context.bookFile);
    if (bigBook.novelSource) bigBook.novelSource.sampledCharCount = 112000;
    bigBook.evidences = Array.from({ length: 30 }, (_, index) => ({
      id: `ev-${index}`,
      observationId: 'obs-existing',
      quoteText: '旧'.repeat(100),
      locatorChapter: 1,
      locatorCharStart: 0,
      locatorCharEnd: 100,
      chapterSha256: sha256Text(text1),
      sourceRef: '旧证据',
      quoteKind: 'evidence',
      notes: null,
    }));
    const overQuotaDraft = makeValidDraft();
    overQuotaDraft.observations[0].evidences[0].quoteText = text1.slice(0, 1);
    overQuotaDraft.observations[0].evidences[0].locatorCharEnd = 1;
    overQuotaDraft.observations[0].evidences[0].locatorCharStart = 0;
    expectValidateFailure(
      '拒绝：单本引文累计 >3000 字',
      validateDraft({ raw: overQuotaDraft, context: { ...loaded.context, bookFile: bigBook } }),
      'evidences',
      /超过 3000 字/,
    );

    const ratioBook = structuredClone(loaded.context.bookFile);
    if (ratioBook.novelSource) ratioBook.novelSource.sampledCharCount = 100;
    expectValidateFailure(
      '拒绝：单本引文超过正文 3%',
      validateDraft({ raw: makeValidDraft(), context: { ...loaded.context, bookFile: ratioBook } }),
      'evidences',
      /超过 3%/,
    );
  }

  const missingRoot = makeRoot(false);
  const missingBookBefore = readFileSync(missingRoot.bookPath, 'utf8');
  const missingResult = runImport({
    root: missingRoot.root,
    bookId: 'test-book',
    raw: makeValidDraft(),
    now: '2026-12-15T00:00:00Z',
  });
  check(
    '本机缺章节样本：返回可执行提示且不写草稿',
    !missingResult.ok &&
      missingResult.exitCode === 3 &&
      missingResult.issues.some((issue) => issue.message.includes('请先完成切章')) &&
      readFileSync(missingRoot.bookPath, 'utf8') === missingBookBefore &&
      !existsSync(join(missingRoot.root, '.data/annotation-drafts')),
    missingResult.ok ? '意外成功' : JSON.stringify(missingResult.issues),
  );

  const badRoot = makeRoot(true);
  const badDraftPath = join(badRoot.root, 'bad-draft.json');
  writeJson(badDraftPath, { ...makeValidDraft(), producer: '' });
  const badFileResult = runImportFile({ root: badRoot.root, bookId: 'test-book', filePath: badDraftPath, now: '2026-12-15T00:00:00Z' });
  check(
    '校验失败：不写草稿',
    !badFileResult.ok && badFileResult.exitCode === 1 && !existsSync(join(badRoot.root, '.data/annotation-drafts')),
    badFileResult.ok ? '意外成功' : JSON.stringify(badFileResult.issues),
  );

  const cliRoot = makeRoot(true);
  const cliBookBefore = readFileSync(cliRoot.bookPath, 'utf8');
  const cliDraftPath = join(cliRoot.root, 'valid-draft.json');
  writeJson(cliDraftPath, makeValidDraft());
  const cli = spawnSync(process.execPath, ['scripts/annotate/import.ts', '--book', 'test-book', '--file', cliDraftPath, '--root', cliRoot.root], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  const draftFiles = existsSync(join(cliRoot.root, '.data/annotation-drafts'))
    ? readdirSync(join(cliRoot.root, '.data/annotation-drafts')).filter((name) => name.endsWith('.json'))
    : [];
  check(
    'CLI：成功只写 .data/annotation-drafts/ 且不写事实源',
    cli.status === 0 && draftFiles.length === 1 && readFileSync(cliRoot.bookPath, 'utf8') === cliBookBefore && cli.stdout.includes('pending'),
    `status=${cli.status} stdout=${cli.stdout} stderr=${cli.stderr}`,
  );
  const badCliDraftPath = join(cliRoot.root, 'invalid-draft.json');
  writeJson(badCliDraftPath, { ...makeValidDraft(), bookId: 'other-book' });
  const badCli = spawnSync(process.execPath, ['scripts/annotate/import.ts', '--book', 'test-book', '--file', badCliDraftPath, '--root', cliRoot.root], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  const afterBadFiles = existsSync(join(cliRoot.root, '.data/annotation-drafts'))
    ? readdirSync(join(cliRoot.root, '.data/annotation-drafts')).filter((name) => name.endsWith('.json'))
    : [];
  check(
    'CLI：校验失败返回非零且不新增草稿',
    badCli.status !== 0 && badCli.stderr.includes('bookId') && afterBadFiles.length === draftFiles.length,
    `status=${badCli.status} stderr=${badCli.stderr}`,
  );

  for (const cleanupRoot of [root, missingRoot.root, badRoot.root, cliRoot.root]) {
    rmSync(cleanupRoot, { recursive: true, force: true });
  }
};

try {
  main();
} catch (error) {
  results.push({ name: '自测执行', ok: false, detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exitCode = failed.length === 0 ? 0 : 1;
