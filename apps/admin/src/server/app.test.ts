import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { BookFile, RankRecord } from '@webnovel/schema';
import { createApp } from './app.ts';
import type { Envelope } from './io.ts';
import { sha256Text } from './io.ts';
import { countNonWhitespace } from '../../../../scripts/split/text.ts';
import { DaoSearchError, type DaoSearchBookData } from '../../../../scripts/collect/daosearch.ts';
import { DownloadAdapterError, type DownloadSearchCandidate, type DownloadSourceAdapter } from '../../../../scripts/download/types.ts';

const repoRoot = resolve(fileURLToPath(new URL('../../../../', import.meta.url)));
const PARAGRAPH = '这是用于后台自测的构造文本，不含任何真实作品内容，仅用于验证管线接口。';

const buildRawText = (chapters: number): string => {
  const parts: string[] = [];
  for (let index = 1; index <= chapters; index += 1) {
    parts.push(`第${index}章 测试章节${index}`);
    parts.push(PARAGRAPH.repeat(60));
    parts.push('');
  }
  return parts.join('\n');
};

const baseBook = (id: string): BookFile =>
  ({
    book: {
      id,
      title: '临时后台验收',
      altTitles: [],
      platformId: 'qidian',
      platformBookId: '',
      platformCategory: ['玄幻'],
      platformTags: [],
      status: 'serializing',
      genderChannel: 'male',
      wordCount: null,
      publishStartYear: null,
      synopsis: null,
      importanceTier: 'untiered',
      includedReason: ['后台接口自测'],
      sourceKind: 'manual',
      sourceUrl: null,
      createdAt: '2026-12-15',
      updatedAt: '2026-12-14',
      notes: null,
    },
    authors: [],
    novelSource: null,
    chapters: [],
    observations: [],
    evidences: [],
    metrics: [],
  }) as BookFile;

const baseObservation = (
  id: string,
  dimensionId: string,
  state: 'assessed' | 'absent' | 'na',
): BookFile['observations'][number] => ({
  id,
  dimensionId,
  fromChapter: null,
  fromChar: null,
  fromCumulativeChar: null,
  toChapter: null,
  toChar: null,
  toCumulativeChar: null,
  value: state === 'assessed' ? 'yes' : null,
  state,
  note: null,
  confidence: 'high',
  annotator: 'tester',
  annotatedAt: '2026-12-15',
});

type JsonCall = { status: number; headers: Headers; body: Envelope };

const jsonCall = async (app: ReturnType<typeof createApp>, path: string, init?: RequestInit): Promise<JsonCall> => {
  const response = await app.request(path, init);
  const body = (await response.json()) as Envelope;
  return { status: response.status, headers: response.headers, body };
};

const expectCode = (call: JsonCall, code: string): void => {
  assert.equal(call.body.code, code, `期望 code=${code}，实际 ${call.body.code}：${JSON.stringify(call.body.data)}`);
};

const dataOf = <T>(call: JsonCall): T => {
  assert.equal(call.body.code, '0', JSON.stringify(call.body));
  return call.body.data as T;
};

const assertNoSensitivePayload = (body: unknown, root: string): void => {
  const text = JSON.stringify(body);
  for (const forbidden of [root, '--book', '事实源', '校验']) {
    assert.equal(text.includes(forbidden), false, forbidden);
  }
};

const putJson = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'PUT',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const makeRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'webnovel-admin-'));
  const library = join(root, 'data', 'library');
  mkdirSync(join(library, 'books'), { recursive: true });
  for (const name of ['dimensions.json', 'paradigms.json', 'motifs.json', 'platforms.json', 'authors.json']) {
    const source = join(repoRoot, 'data', 'library', name);
    if (existsSync(source)) writeFileSync(join(library, name), readFileSync(source, 'utf8'), 'utf8');
  }
  return root;
};

test('后台服务与管线 API 集成', async () => {
  const root = makeRoot();
  let fetchError = 'HTTP 429 too many requests';
  const app = createApp({
    root,
    now: () => '2026-12-15T00:00:00Z',
    fetchPage: async () => {
      throw new Error(fetchError);
    },
    sleep: async () => {},
  });
  try {
    writeFileSync(join(root, 'data/library/books/test-book.json'), `${JSON.stringify(baseBook('test-book'), null, 2)}\n`, 'utf8');

    const listBefore = await jsonCall(app, '/api/books');
    expectCode(listBefore, '0');
    const listed = dataOf<Array<Record<string, unknown>>>(listBefore);
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.id, 'test-book');
    assert.equal(listed[0]?.sampleStatus, 'missing');
    assert.equal(typeof listed[0]?.sampleReason, 'string');
    assert.equal(listed[0]?.observationCount, 0);

    const detail = await jsonCall(app, '/api/books/test-book');
    expectCode(detail, '0');
    const mtimeHeader = detail.headers.get('x-file-mtime');
    assert.ok(mtimeHeader && Number.isFinite(Number(mtimeHeader)));

    const edited = baseBook('test-book');
    edited.book.title = '临时后台验收（已编辑）';
    const putOk = await jsonCall(app, '/api/books/test-book', putJson(edited, { 'x-expected-mtime': mtimeHeader as string }));
    expectCode(putOk, '0');
    const putData = dataOf<{ path: string; updatedAt: string; mtimeMs: number }>(putOk);
    assert.ok(putData.path.endsWith(join('books', 'test-book.json')));
    assert.equal(putData.updatedAt, '2026-12-15');

    const conflict = await jsonCall(app, '/api/books/test-book', putJson(edited, { 'x-expected-mtime': '1' }));
    expectCode(conflict, '1006');

    const reservedBook = baseBook('test-book') as unknown as Record<string, unknown>;
    reservedBook.raw = '不得入库';
    const reserved = await jsonCall(app, '/api/books/test-book', putJson(reservedBook));
    expectCode(reserved, '1004');

    const unknownDim = baseBook('test-book');
    unknownDim.observations = [
      {
        id: 'obs-x',
        dimensionId: 'notARealDimension',
        fromChapter: null,
        fromChar: null,
        fromCumulativeChar: null,
        toChapter: null,
        toChar: null,
        toCumulativeChar: null,
        value: null,
        state: 'assessed',
        note: null,
        confidence: 'high',
        annotator: 'tester',
        annotatedAt: '2026-12-15',
      },
    ];
    const unknownDimResult = await jsonCall(app, '/api/books/test-book', putJson(unknownDim));
    expectCode(unknownDimResult, '1005');

    const absentWithValue = baseBook('test-book');
    absentWithValue.observations = [
      {
        id: 'obs-absent',
        dimensionId: 'goldenFingerFirst',
        fromChapter: 1,
        fromChar: 0,
        fromCumulativeChar: 0,
        toChapter: null,
        toChar: null,
        toCumulativeChar: null,
        value: 'shouldBeNull',
        state: 'absent',
        note: null,
        confidence: 'high',
        annotator: 'tester',
        annotatedAt: '2026-12-15',
      },
    ];
    const absentValueResult = await jsonCall(app, '/api/books/test-book', putJson(absentWithValue));
    expectCode(absentValueResult, '1004');

    const wrongAxis = baseBook('test-book');
    wrongAxis.observations = [
      {
        id: 'obs-axis',
        dimensionId: 'openingTrigger',
        fromChapter: null,
        fromChar: null,
        fromCumulativeChar: null,
        toChapter: null,
        toChar: null,
        toCumulativeChar: null,
        value: 'prisonInvestigation',
        state: 'assessed',
        note: null,
        confidence: 'high',
        annotator: 'tester',
        annotatedAt: '2026-12-15',
      },
    ];
    const wrongAxisResult = await jsonCall(app, '/api/books/test-book', putJson(wrongAxis));
    expectCode(wrongAxisResult, '1004');
    assert.ok(JSON.stringify(wrongAxisResult.body.data).includes('axis=trigger'));

    const noAcquisition = await jsonCall(app, '/api/novels/test-book/acquisition');
    expectCode(noAcquisition, '1003');
    assert.equal((noAcquisition.body.data as { hint?: string }).hint, '先下载或上传正文并完成切章。');
    const noReport = await jsonCall(app, '/api/novels/test-book/split/report');
    expectCode(noReport, '1003');
    const noChapter = await jsonCall(app, '/api/novels/test-book/chapter/1');
    expectCode(noChapter, '1003');
    const badChapterNo = await jsonCall(app, '/api/novels/test-book/chapter/31');
    expectCode(badChapterNo, '1001');

    const rawText = buildRawText(30);
    const uploadForm = new FormData();
    uploadForm.set('file', new File([rawText], 'test-book.txt', { type: 'text/plain' }));
    const upload = await jsonCall(app, '/api/novels/test-book/raw', { method: 'POST', body: uploadForm });
    expectCode(upload, '0');
    const uploadData = dataOf<{
      path: string;
      sourcePath: string;
      byteLength: number;
      encoding: string;
      detectedBy: string;
      clean: { ruleVersion: string; profileId: string; counts: { droppedLines: number; inlineRemovedChars: number; headingNormalized: number }; ruleHits: unknown[] };
    }>(upload);
    assert.equal(uploadData.byteLength, Buffer.byteLength(rawText, 'utf8'));
    assert.equal(uploadData.encoding, 'utf-8');
    assert.equal(uploadData.clean.ruleVersion, 'raw-clean-v1');
    assert.equal(uploadData.clean.profileId, 'generic');
    assert.ok(uploadData.path.endsWith(join('raw-novel', 'test-book.txt')));
    assert.ok(uploadData.sourcePath.endsWith(join('raw-novel', 'test-book.source')));
    assert.ok(existsSync(join(root, 'data/raw-novel/test-book.source')));

    const uploadAgainForm = new FormData();
    uploadAgainForm.set('file', new File([rawText], 'test-book.txt', { type: 'text/plain' }));
    const uploadConflict = await jsonCall(app, '/api/novels/test-book/raw', { method: 'POST', body: uploadAgainForm });
    expectCode(uploadConflict, '1006');
    const uploadOverwriteForm = new FormData();
    uploadOverwriteForm.set('file', new File([rawText], 'test-book.txt', { type: 'text/plain' }));
    const uploadOverwrite = await jsonCall(app, '/api/novels/test-book/raw?overwrite=true', { method: 'POST', body: uploadOverwriteForm });
    expectCode(uploadOverwrite, '0');

    const arbitraryNameForm = new FormData();
    arbitraryNameForm.set('file', new File([rawText], '诡秘之主.txt', { type: 'text/plain' }));
    const arbitraryName = await jsonCall(app, '/api/novels/test-book/raw?overwrite=true', { method: 'POST', body: arbitraryNameForm });
    expectCode(arbitraryName, '0');
    assert.equal(dataOf<{ clean: { profileId: string } }>(arbitraryName).clean.profileId, 'generic');

    const acquisition = await jsonCall(app, '/api/novels/test-book/acquisition');
    expectCode(acquisition, '0');
    const acquiredMeta = dataOf<{ status: string; source: string; reason: string; attempts: unknown[] }>(acquisition);
    assert.equal(acquiredMeta.status, 'unqualified');
    assert.equal(acquiredMeta.source, 'manual');
    assert.equal(acquiredMeta.reason, '已上传，待切章');
    assert.ok(acquiredMeta.attempts.length >= 2);

    const rawBeforeFail = readFileSync(join(root, 'data/raw-novel/test-book.txt'), 'utf8');
    const rateLimited = await jsonCall(app, '/api/novels/test-book/download', postJson({ url: 'https://www.qishuxia.com/book/181483/' }));
    expectCode(rateLimited, '1008');
    assert.equal((rateLimited.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 60);
    fetchError = 'network down';
    const unavailable = await jsonCall(app, '/api/novels/test-book/download', postJson({ url: 'https://www.qishuxia.com/book/181483/' }));
    expectCode(unavailable, '1007');
    const unavailableReason = String((unavailable.body.data as { reason?: string }).reason);
    assert.equal(unavailableReason, '打开书籍页失败');
    assert.ok(!/qishuxia|奇书网|network down/iu.test(unavailableReason));
    assert.equal(readFileSync(join(root, 'data/raw-novel/test-book.txt'), 'utf8'), rawBeforeFail);
    expectCode(await jsonCall(app, '/api/novels/test-book/download', postJson({ url: 'https://example.test/book/1/' })), '1001');
    expectCode(await jsonCall(app, '/api/novels/test-book/download', postJson({ source: 'qishuxia' })), '1001');

    const dryRun = await jsonCall(app, '/api/novels/test-book/split', postJson({ dryRun: true }));
    expectCode(dryRun, '0');
    assert.equal(dataOf<{ sampleQualified: boolean }>(dryRun).sampleQualified, true);
    assert.equal(existsSync(join(root, 'data/preprocess-novel/test-book/_report.json')), false);
    const bookBeforeSplit = JSON.parse(readFileSync(join(root, 'data/library/books/test-book.json'), 'utf8')) as BookFile;
    assert.equal(bookBeforeSplit.novelSource, null);

    const exclusions = await jsonCall(app, '/api/novels/test-book/split/exclusions', putJson({ excludedLines: [999], manualBoundaries: [] }));
    expectCode(exclusions, '0');
    const savedPolicy = dataOf<{ policy: { excludedLines: number[] } }>(exclusions);
    assert.deepEqual(savedPolicy.policy.excludedLines, [999]);

    const split = await jsonCall(app, '/api/novels/test-book/split', postJson({}));
    expectCode(split, '0');
    const splitData = dataOf<{ sampleQualified: boolean; failures: string[]; meta: { status: string }; metrics: { policy: { excludedLines: number[] } }; ruleVersion: string }>(split);
    assert.equal(splitData.sampleQualified, true);
    assert.deepEqual(splitData.failures, []);
    assert.equal(splitData.meta.status, 'qualified');
    assert.deepEqual(splitData.metrics.policy.excludedLines, [999]);
    assert.equal(typeof splitData.ruleVersion, 'string');
    assert.equal(existsSync(join(root, 'data/preprocess-novel/test-book/_report.json')), true);

    const report = await jsonCall(app, '/api/novels/test-book/split/report');
    expectCode(report, '0');
    const reportData = dataOf<{ candidates: unknown[]; metrics: Record<string, unknown>; failures: string[]; ruleVersion: string }>(report);
    assert.ok(Array.isArray(reportData.candidates));
    assert.equal(typeof reportData.metrics, 'object');
    assert.deepEqual(reportData.failures, []);

    const chapterResponse = await app.request('/api/novels/test-book/chapter/1');
    assert.equal(chapterResponse.status, 200);
    assert.ok(chapterResponse.headers.get('content-type')?.includes('text/plain'));
    const chapterText = await chapterResponse.text();
    assert.ok(chapterText.startsWith('第1章 测试章节1'));
    const chapterSha = chapterResponse.headers.get('x-chapter-sha256');
    assert.match(chapterSha ?? '', /^[a-f0-9]{64}$/u);

    const bookAfterSplit = dataOf<BookFile>(await jsonCall(app, '/api/books/test-book'));
    assert.equal(bookAfterSplit.novelSource?.sampledChapterCount, 30);
    assert.equal(bookAfterSplit.novelSource?.rawCleanRuleVersion, 'raw-clean-v1');
    assert.equal(bookAfterSplit.novelSource?.encoding, 'utf-8');
    assert.equal(bookAfterSplit.novelSource?.droppedLineCount, 0);
    assert.equal(bookAfterSplit.chapters.length, 30);
    assert.equal(bookAfterSplit.chapters[0]?.sha256, chapterSha);
    assert.ok(bookAfterSplit.chapters[0]?.metrics);

    const chapterOnePath = join(root, 'data/preprocess-novel/test-book/01.txt');
    const chapterOneText = readFileSync(chapterOnePath, 'utf8');
    const quoteText = chapterOneText.slice(0, 20);
    const observationBook = structuredClone(bookAfterSplit);
    observationBook.observations = [
      {
        id: 'obs-0001',
        dimensionId: 'goldenFingerFirst',
        fromChapter: 1,
        fromChar: 0,
        fromCumulativeChar: 0,
        toChapter: null,
        toChar: null,
        toCumulativeChar: null,
        value: null,
        state: 'assessed',
        note: null,
        confidence: 'high',
        annotator: 'tester',
        annotatedAt: '2026-12-15',
      },
    ];
    observationBook.evidences = [
      {
        id: 'ev-0001',
        observationId: 'obs-0001',
        quoteText,
        locatorChapter: 1,
        locatorCharStart: 0,
        locatorCharEnd: quoteText.length,
        chapterSha256: bookAfterSplit.chapters[0]?.sha256 ?? '',
        sourceRef: '起点中文网 / 作者 / 临时后台验收',
        quoteKind: 'evidence',
        notes: null,
      },
    ];
    const mtimeBeforePut = statSync(join(root, 'data/library/books/test-book.json')).mtimeMs;
    const putObservation = await jsonCall(app, '/api/books/test-book', putJson(observationBook, { 'if-match': `"${mtimeBeforePut}"` }));
    expectCode(putObservation, '0');

    const badCumulative = structuredClone(observationBook);
    if (badCumulative.observations[0]) badCumulative.observations[0].fromCumulativeChar = 1;
    const badCumulativeResult = await jsonCall(app, '/api/books/test-book', putJson(badCumulative));
    expectCode(badCumulativeResult, '1004');
    assert.ok(JSON.stringify(badCumulativeResult.body.data).includes('fromCumulativeChar'));

    const badOffset = structuredClone(observationBook);
    if (badOffset.observations[0]) badOffset.observations[0].fromChar = (bookAfterSplit.chapters[0]?.charLength ?? 0) + 1;
    const badOffsetResult = await jsonCall(app, '/api/books/test-book', putJson(badOffset));
    expectCode(badOffsetResult, '1004');

    const longQuote = structuredClone(observationBook);
    if (longQuote.evidences[0]) longQuote.evidences[0].quoteText = '长'.repeat(101);
    const longQuoteResult = await jsonCall(app, '/api/books/test-book', putJson(longQuote));
    expectCode(longQuoteResult, '1004');

    const badPositionState = structuredClone(observationBook);
    if (badPositionState.observations[0]) {
      badPositionState.observations[0].state = 'absent';
      badPositionState.observations[0].value = null;
    }
    const badPositionStateResult = await jsonCall(app, '/api/books/test-book', putJson(badPositionState));
    expectCode(badPositionStateResult, '1004');

    const shaMismatch = structuredClone(observationBook);
    if (shaMismatch.evidences[0]) shaMismatch.evidences[0].chapterSha256 = '0'.repeat(64);
    const shaMismatchResult = await jsonCall(app, '/api/books/test-book', putJson(shaMismatch));
    expectCode(shaMismatchResult, '1004');

    const bookBeforeDraft = readFileSync(join(root, 'data/library/books/test-book.json'), 'utf8');
    const draftsEmpty = await jsonCall(app, '/api/novels/test-book/annotation-drafts');
    expectCode(draftsEmpty, '0');
    assert.deepEqual(dataOf<unknown[]>(draftsEmpty), []);

    const draftPayload = {
      bookId: 'test-book',
      producer: 'agent-cli/test-0.1',
      createdAt: '2026-12-15T00:00:00Z',
      observations: [
        {
          dimensionId: 'goldenFingerFirst',
          state: 'assessed',
          value: null,
          fromChapter: 1,
          fromChar: 0,
          fromCumulativeChar: 0,
          toChapter: null,
          toChar: null,
          toCumulativeChar: null,
          confidence: 'high',
          annotatedAt: '2026-12-15',
          evidences: [
            {
              quoteText,
              locatorChapter: 1,
              locatorCharStart: 0,
              locatorCharEnd: quoteText.length,
              chapterSha256: bookAfterSplit.chapters[0]?.sha256 ?? '',
              sourceRef: '起点中文网 / 作者 / 临时后台验收',
              quoteKind: 'evidence',
              notes: null,
            },
          ],
        },
      ],
    };
    const draftInvalid = structuredClone(draftPayload);
    if (draftInvalid.observations[0]) draftInvalid.observations[0].dimensionId = 'missingDimension';
    const invalidDraftResult = await jsonCall(app, '/api/novels/test-book/annotation-drafts', postJson(draftInvalid));
    expectCode(invalidDraftResult, '1004');
    assert.equal(readFileSync(join(root, 'data/library/books/test-book.json'), 'utf8'), bookBeforeDraft);

    const draftResult = await jsonCall(app, '/api/novels/test-book/annotation-drafts', postJson(draftPayload));
    expectCode(draftResult, '0');
    const savedDraft = dataOf<{ draftId: string; status: string; itemCount: number; warnings: string[] }>(draftResult);
    assert.equal(savedDraft.status, 'pending');
    assert.equal(savedDraft.itemCount, 1);
    assert.ok(savedDraft.draftId.startsWith('draft-test-book-'));
    assert.equal(readFileSync(join(root, 'data/library/books/test-book.json'), 'utf8'), bookBeforeDraft);

    const drafts = await jsonCall(app, '/api/novels/test-book/annotation-drafts');
    expectCode(drafts, '0');
    const summaries = dataOf<Array<{ draftId: string; fileName: string; status: string; itemCount: number }>>(drafts);
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0]?.draftId, savedDraft.draftId);
    assert.equal(summaries[0]?.status, 'pending');
    assert.equal(summaries[0]?.itemCount, 1);

    const noCorpusBook = baseBook('nocorpus');
    noCorpusBook.novelSource = {
      acquiredFrom: 'manual',
      acquiredAt: '2026-12-15',
      rawFileName: 'nocorpus.txt',
      rawSha256: 'a'.repeat(64),
      encoding: 'utf-8',
      chapterCount: 1,
      totalCharCount: 100,
      sampledChapterCount: 1,
      sampledCharCount: 100,
      droppedLineCount: 0,
      splitRuleVersion: 'test',
      splitPolicy: { dropLeadingLines: 0, excludedLines: [], manualBoundaries: [] },
      notes: null,
    };
    noCorpusBook.chapters = [
      {
        index: 1,
        title: '第1章 测试',
        charCount: 100,
        charLength: 110,
        cumulativeCharCount: 100,
        sha256: 'a'.repeat(64),
        fileName: '01.txt',
        droppedLines: 0,
        metrics: null,
      },
    ];
    writeFileSync(join(root, 'data/library/books/nocorpus.json'), `${JSON.stringify(noCorpusBook, null, 2)}\n`, 'utf8');
    const noCorpusPutBook = structuredClone(noCorpusBook);
    noCorpusPutBook.observations = [
      {
        id: 'obs-nc',
        dimensionId: 'goldenFingerFirst',
        fromChapter: 1,
        fromChar: 0,
        fromCumulativeChar: 0,
        toChapter: null,
        toChar: null,
        toCumulativeChar: null,
        value: null,
        state: 'assessed',
        note: null,
        confidence: 'high',
        annotator: 'tester',
        annotatedAt: '2026-12-15',
      },
    ];
    const missesCorpus = await jsonCall(app, '/api/books/nocorpus', putJson(noCorpusPutBook));
    expectCode(missesCorpus, '1003');
    const corpusHint = (missesCorpus.body.data as { hint?: string }).hint ?? '';
    assert.ok(corpusHint.length > 0 && !corpusHint.toLowerCase().includes(['p', 'n', 'p', 'm'].join('')));

    const missingDraft = await jsonCall(app, '/api/novels/nocorpus/annotation-drafts', postJson({ ...draftPayload, bookId: 'nocorpus' }));
    expectCode(missingDraft, '1003');

    const failBook = baseBook('failbook');
    writeFileSync(join(root, 'data/library/books/failbook.json'), `${JSON.stringify(failBook, null, 2)}\n`, 'utf8');
    const failRaw = '第1章 太短\n只有一点内容\n';
    const failForm = new FormData();
    failForm.set('file', new File([failRaw], 'failbook.txt', { type: 'text/plain' }));
    expectCode(await jsonCall(app, '/api/novels/failbook/raw', { method: 'POST', body: failForm }), '0');
    const failedSplit = await jsonCall(app, '/api/novels/failbook/split', postJson({}));
    expectCode(failedSplit, '0');
    const failedSplitData = dataOf<{ sampleQualified: boolean; failures: string[]; meta: { status: string } }>(failedSplit);
    assert.equal(failedSplitData.sampleQualified, false);
    assert.ok(failedSplitData.failures.length > 0);
    assert.equal(failedSplitData.meta.status, 'unqualified');
    const failBookAfter = JSON.parse(readFileSync(join(root, 'data/library/books/failbook.json'), 'utf8')) as BookFile;
    assert.equal(failBookAfter.novelSource, null);
    assert.equal(failBookAfter.chapters.length, 0);

    const check = await jsonCall(app, '/api/check');
    expectCode(check, '0');
    const checkData = dataOf<Record<string, { ok: boolean; items: unknown[] }>>(check);
    for (const key of ['schema', 'references', 'quotes', 'fingerprints', 'coordinates', 'sampleStatus', 'corpus']) {
      assert.ok(checkData[key], `缺少 check section: ${key}`);
      assert.equal(typeof checkData[key]?.ok, 'boolean');
      assert.ok(Array.isArray(checkData[key]?.items));
    }
    assert.equal(checkData.corpus?.ok, false);
    assert.ok(checkData.corpus?.items.some((item) => JSON.stringify(item).includes('nocorpus')));

    const filtered = await jsonCall(app, '/api/books?platform=qidian&tier=untiered&q=已编辑');
    expectCode(filtered, '0');
    const filteredBooks = dataOf<Array<{ id: string; sampleStatus: string }>>(filtered);
    assert.equal(filteredBooks.length, 1);
    assert.equal(filteredBooks[0]?.id, 'test-book');
    assert.equal(filteredBooks[0]?.sampleStatus, 'qualified');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('POST /novels/:id/download 使用 qishuxia 适配器下载整本 TXT 并清洗', async () => {
  const root = makeRoot();
  try {
    const book = baseBook('derive-book');
    writeFileSync(join(root, 'data/library/books/derive-book.json'), `${JSON.stringify(book, null, 2)}\n`, 'utf8');
    const bookPage = '<html><body><a href="/modules/article/txtarticle.php?id=181483" class="red btn-dl">TXT下载</a></body></html>';
    const fileBytes = new TextEncoder().encode(
      '\uFEFF 1 第1章 测试章节1\r\r\n正文第一段。\r\n最快更新阅读，请访问 请收藏本站阅读最新小说!\r\n第2章 测试章节2\r\n正文第二段。\r\n',
    );
    const pageRequests: string[] = [];
    const downloadRequests: Array<{ url: string; pageUrl?: string }> = [];
    let failBytes = false;
    const app = createApp({
      root,
      now: () => '2026-12-15T00:00:00Z',
      fetchPage: async (url: string) => {
        pageRequests.push(url);
        return bookPage;
      },
      fetchBytes: async (request: { url: string; pageUrl?: string }) => {
        downloadRequests.push(request);
        if (failBytes) throw new Error('download failed');
        return { bytes: fileBytes, fileName: '测试书.txt' };
      },
    });

    const capabilities = dataOf<{ searchable: boolean }>(await jsonCall(app, '/api/download-capabilities'));
    assert.deepEqual(capabilities, { searchable: true });

    const success = await jsonCall(
      app,
      '/api/novels/derive-book/download',
      postJson({ source: 'ignored', url: 'https://www.qishuxia.com/book/181483/' }),
    );
    expectCode(success, '0');
    const meta = dataOf<{
      source: string;
      sourceUrl: string;
      sourceFileName: string;
      sourceSha256: string;
      rawSha256: string;
      clean: { ruleVersion: string; profileId: string; counts: { droppedLines: number; headingNormalized: number } };
      status: string;
      reason: string;
      attempts: unknown[];
    }>(success);
    assert.equal(meta.source, 'qishuxia');
    assert.equal(meta.sourceUrl, 'https://www.qishuxia.com/book/181483/');
    assert.equal(meta.sourceFileName, '测试书.txt');
    assert.match(meta.sourceSha256, /^[a-f0-9]{64}$/u);
    assert.match(meta.rawSha256, /^[a-f0-9]{64}$/u);
    assert.equal(meta.clean.ruleVersion, 'raw-clean-v1');
    assert.equal(meta.clean.profileId, 'qishuxia');
    assert.equal(meta.clean.counts.droppedLines, 1);
    assert.equal(meta.clean.counts.headingNormalized, 1);
    assert.equal(meta.status, 'unqualified');
    assert.ok(pageRequests.includes('https://www.qishuxia.com/book/181483/'));
    assert.deepEqual(downloadRequests, [
      {
        url: 'https://www.qishuxia.com/modules/article/txtarticle.php?id=181483',
        pageUrl: 'https://www.qishuxia.com/book/181483/',
      },
    ]);
    const sourcePath = join(root, 'data/raw-novel/derive-book.source');
    const rawPath = join(root, 'data/raw-novel/derive-book.txt');
    assert.ok(readFileSync(sourcePath).equals(Buffer.from(fileBytes)));
    const rawBefore = readFileSync(rawPath, 'utf8');
    assert.ok(rawBefore.startsWith('第1章 测试章节1\n正文第一段。\n第2章 测试章节2\n正文第二段。\n'));
    assert.ok(!rawBefore.includes('最快更新阅读'));

    failBytes = true;
    const failed = await jsonCall(
      app,
      '/api/novels/derive-book/download',
      postJson({ url: 'https://www.qishuxia.com/book/181483/' }),
    );
    expectCode(failed, '1007');
    assert.equal(readFileSync(rawPath, 'utf8'), rawBefore);
    const failedMeta = JSON.parse(readFileSync(join(root, 'data/raw-novel/derive-book.meta.json'), 'utf8')) as {
      attempts: unknown[];
      rawSha256: string;
    };
    assert.ok(failedMeta.attempts.length >= 2);
    assert.equal(failedMeta.rawSha256, meta.rawSha256);
    const failedReason = String((failed.body.data as { reason?: string }).reason);
    assert.equal(failedReason, '下载整本 TXT 失败');
    assert.ok(!/qishuxia|奇书网/iu.test(failedReason));
    const failedProgress = dataOf<{ active: boolean; phase: string; message: string }>(
      await jsonCall(app, '/api/novels/derive-book/download/progress'),
    );
    assert.equal(failedProgress.active, false);
    assert.equal(failedProgress.phase, 'failed');
    assert.equal(failedProgress.message, '下载失败：下载整本 TXT 失败');

    const requestCount = pageRequests.length;
    expectCode(
      await jsonCall(app, '/api/novels/derive-book/download', postJson({ url: 'https://www.qidian.com/book/1050460263/' })),
      '1001',
    );
    expectCode(await jsonCall(app, '/api/novels/derive-book/download', postJson({})), '1001');
    expectCode(await jsonCall(app, '/api/novels/derive-book/download', postJson({ url: 'https://example.test/' })), '1001');
    assert.equal(pageRequests.length, requestCount);
    const oldSources = await app.request('/api/download-sources');
    assert.equal(oldSources.status, 404);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('GET /novels/:id/download/progress 返回下载/清洗阶段', async () => {
  const root = makeRoot();
  try {
    const book = baseBook('progress-book');
    writeFileSync(join(root, 'data/library/books/progress-book.json'), `${JSON.stringify(book, null, 2)}\n`, 'utf8');
    const bookPage = '<html><body><a href="/modules/article/txtarticle.php?id=181483">TXT下载</a></body></html>';
    let markStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fileBytes = new TextEncoder().encode('第1章 测试\n正文\n');
    const app = createApp({
      root,
      now: () => '2026-12-15T00:00:00Z',
      fetchPage: async () => bookPage,
      fetchBytes: async () => {
        markStarted();
        await gate;
        return { bytes: fileBytes, fileName: '进度书.txt' };
      },
    });

    const idle = dataOf<{ active: boolean; phase: string; message: string }>(
      await jsonCall(app, '/api/novels/progress-book/download/progress'),
    );
    assert.equal(idle.active, false);
    assert.equal(idle.phase, 'idle');
    assert.equal(idle.message, '当前没有进行中的下载。');

    const pending = jsonCall(
      app,
      '/api/novels/progress-book/download',
      postJson({ url: 'https://www.qishuxia.com/book/181483/' }),
    );
    await started;
    const during = dataOf<{ active: boolean; phase: string; message: string }>(
      await jsonCall(app, '/api/novels/progress-book/download/progress'),
    );
    assert.equal(during.active, true);
    assert.equal(during.phase, 'downloading');
    assert.equal('source' in during, false);
    assert.ok(during.message.includes('下载'));
    assert.ok(!/qishuxia|奇书网/iu.test(during.message));

    release();
    expectCode(await pending, '0');
    const after = dataOf<{ active: boolean; phase: string; message: string }>(
      await jsonCall(app, '/api/novels/progress-book/download/progress'),
    );
    assert.equal(after.active, false);
    assert.equal(after.phase, 'done');
    assert.equal(after.message, '下载并清洗完成');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('下载接口在书籍页打开失败时重试一次', async () => {
  const root = makeRoot();
  try {
    writeFileSync(join(root, 'data/library/books/retry-book.json'), `${JSON.stringify(baseBook('retry-book'), null, 2)}\n`, 'utf8');
    const bookPage = '<html><body><a href="/modules/article/txtarticle.php?id=346186">TXT下载</a></body></html>';
    let pageCalls = 0;
    let alwaysFail = false;
    const app = createApp({
      root,
      now: () => '2026-12-15T00:00:00Z',
      fetchPage: async () => {
        pageCalls += 1;
        if (alwaysFail || pageCalls === 1) throw new Error('浏览器超时（30000 ms）');
        return bookPage;
      },
      fetchBytes: async () => ({ bytes: new TextEncoder().encode('第1章 测试\n正文\n'), fileName: '重试书.txt' }),
    });
    const success = await jsonCall(app, '/api/novels/retry-book/download', postJson({ url: 'https://www.qishuxia.com/book/346186/' }));
    expectCode(success, '0');
    assert.equal(dataOf<{ source: string }>(success).source, 'qishuxia');
    assert.equal(pageCalls, 2);

    alwaysFail = true;
    pageCalls = 0;
    const failed = await jsonCall(app, '/api/novels/retry-book/download', postJson({ url: 'https://www.qishuxia.com/book/346186/' }));
    expectCode(failed, '1007');
    assert.equal(pageCalls, 2);
    const reason = String((failed.body.data as { reason?: string }).reason);
    assert.equal(reason, '打开书籍页超时，请稍后重试');
    assert.ok(!/qishuxia|奇书网|https?:/iu.test(reason));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('后台正文获取文案恢复为下载整本 TXT 口径', () => {
  const sources = new Map(
    [
      'apps/admin/src/web/pages/NovelPage.tsx',
      'apps/admin/src/web/components/novels/DownloadSearchPanel.tsx',
      'apps/admin/src/web/components/ErrorNotice.tsx',
      'apps/admin/src/web/components/StatusBadge.tsx',
      'apps/admin/src/web/pages/CheckPage.tsx',
      'apps/admin/src/web/pages/AnnotatePage.tsx',
    ].map((relative) => [relative, readFileSync(join(repoRoot, relative), 'utf8')]),
  );
  const all = [...sources.values()].join('\n');
  for (const legacy of [
    '搜索可获取版本',
    '获取所选版本',
    '确认获取所选版本',
    '确认获取并清洗',
    '获取并清洗完成',
    '先上传原文或获取正文',
    '上传或获取正文',
    '获取失败，请重试获取正文或上传原文',
    '经真实无头浏览器获取并清洗',
    '优先按书名搜索可获取的正文版本',
    '确认获取成功后将替换',
    '上传或获取正文、切章并校对',
    '获取/导入成功不等于',
    '重新获取不会得到相同章节',
    "const downloadLabel = meta !== null ? '重新获取正文' : '获取正文';",
  ]) {
    assert.equal(all.includes(legacy), false, legacy);
  }
  const novelPage = sources.get('apps/admin/src/web/pages/NovelPage.tsx') ?? '';
  const searchPanel = sources.get('apps/admin/src/web/components/novels/DownloadSearchPanel.tsx') ?? '';
  const errorNotice = sources.get('apps/admin/src/web/components/ErrorNotice.tsx') ?? '';
  const statusBadge = sources.get('apps/admin/src/web/components/StatusBadge.tsx') ?? '';
  const checkPage = sources.get('apps/admin/src/web/pages/CheckPage.tsx') ?? '';
  const annotatePage = sources.get('apps/admin/src/web/pages/AnnotatePage.tsx') ?? '';
  assert.ok(novelPage.includes("const downloadLabel = meta !== null ? '重新下载整本 TXT' : '下载整本 TXT';"));
  assert.ok(novelPage.includes("'1003': '先上传原文或下载整本 TXT，并完成切章后再试。'"));
  assert.ok(novelPage.includes('优先按书名搜索可下载的整本 TXT 候选，确认后再下载并自动清洗'));
  assert.ok(novelPage.includes('在这里上传或下载正文、切章并校对'));
  assert.ok(novelPage.includes('下载/导入成功不等于样本合格'));
  assert.ok(searchPanel.includes('搜索可下载版本'));
  assert.ok(searchPanel.includes('下载所选版本'));
  assert.ok(searchPanel.includes('title="确认下载所选版本"'));
  assert.ok(searchPanel.includes('okText="确认下载并清洗"'));
  assert.ok(searchPanel.includes('确认下载成功后将替换'));
  assert.ok(errorNotice.includes("'先上传或下载正文并完成切章。'"));
  assert.ok(statusBadge.includes('下载失败，请重试下载或上传 TXT。'));
  assert.ok(statusBadge.includes('上传或下载 TXT'));
  assert.ok(statusBadge.includes('先上传或下载正文并切章'));
  assert.ok(checkPage.includes('下载失败，请重试下载或上传 TXT。'));
  assert.ok(annotatePage.includes('请先上传原文并完成切章'));
  for (const siteName of ['年后小说网', 'nhf2tj', 'qishuxia', '奇书网']) {
    assert.equal(all.includes(siteName), false, siteName);
  }
  for (const relative of [
    'apps/admin/src/server/app.ts',
    'apps/admin/src/server/book-validation.ts',
    'apps/admin/src/server/check-service.ts',
    'apps/admin/src/server/download-reason.ts',
    'apps/admin/src/server/download-search.ts',
    'apps/admin/src/server/split-service.ts',
  ]) {
    const source = readFileSync(join(repoRoot, relative), 'utf8');
    assert.equal(source.toLowerCase().includes('nhf2tj'), false, relative);
    assert.equal(source.includes('年后小说网'), false, relative);
  }
});

test('榜单查询与采集 API', async () => {
  const root = makeRoot();
  const fixture = readFileSync(join(repoRoot, 'scripts', 'collect', 'fixtures', 'qidian-rank-page.html'), 'utf8');
  const now = () => '2026-12-15T00:00:00Z';
  try {
    const app = createApp({ root, now, sleep: async () => {}, fetchPage: async () => fixture });
    const empty = dataOf<{
      boards: Array<{ id: string }>;
      platforms: Array<{ id: string; syncedAt: string | null }>;
      boardId: string;
      periodKey: string | null;
      periods: string[];
      records: RankRecord[];
      books: Array<{ id: string; title: string; sourceUrl: string | null }>;
    }>(await jsonCall(app, '/api/ranks'));
    assert.equal(empty.boards[0]?.id, 'qidian-monthly-ticket');
    assert.ok(empty.platforms.some((platform) => platform.id === 'qidian'));
    assert.equal(empty.periodKey, null);
    assert.deepEqual(empty.periods, []);
    assert.deepEqual(empty.records, []);
    assert.deepEqual(empty.books, []);
    expectCode(await jsonCall(app, '/api/ranks/history?q='), '1001');

    const collectBody = { boardId: 'qidian-monthly-ticket', period: '2026-11' };
    expectCode(await jsonCall(app, '/api/ranks/collect', postJson({ ...collectBody, period: '2026-12' })), '1001');
    expectCode(await jsonCall(app, '/api/ranks/collect', postJson({ ...collectBody, boardId: 'nope' })), '1001');
    expectCode(await jsonCall(app, '/api/ranks/collect', postJson({ ...collectBody, period: '2026-13' })), '1001');
    const written = dataOf<{ boardId: string; periodKey: string; status: string; recordCount: number }>(
      await jsonCall(app, '/api/ranks/collect', postJson(collectBody)),
    );
    assert.deepEqual(written, { boardId: 'qidian-monthly-ticket', periodKey: '2026-11', snapshotDate: null, status: 'written', recordCount: 2 });
    const unchanged = dataOf<{ status: string; recordCount: number }>(await jsonCall(app, '/api/ranks/collect', postJson(collectBody)));
    assert.equal(unchanged.status, 'unchanged');
    const rankFile = join(root, 'data', 'library', 'ranks', 'qidian-monthly-ticket-2026-11.json');
    const stored = JSON.parse(readFileSync(rankFile, 'utf8')) as { records: RankRecord[] };
    assert.equal(stored.records.length, 2);
    assert.equal(new Set(stored.records.map((record) => record.capturedAt)).size, 1);

    const oneRecordHtml = fixture.slice(0, fixture.indexOf('<li data-rid="2"')) + '</ul></div></div></div></body></html>';
    const shrinkApp = createApp({ root, now, sleep: async () => {}, fetchPage: async () => oneRecordHtml });
    const refused = await jsonCall(shrinkApp, '/api/ranks/collect', postJson(collectBody));
    expectCode(refused, '1006');
    const refusedData = refused.body.data as { kind?: string; reasons?: string[]; periodKey?: string };
    assert.equal(refusedData.kind, 'shrink-refusal');
    assert.equal(refusedData.periodKey, '2026-11');
    assert.ok((refusedData.reasons?.length ?? 0) > 0);
    assert.equal(JSON.parse(readFileSync(rankFile, 'utf8')).records.length, 2);
    const confirmed = dataOf<{ status: string; recordCount: number }>(
      await jsonCall(shrinkApp, '/api/ranks/collect', postJson({ ...collectBody, confirmShrink: true })),
    );
    assert.equal(confirmed.status, 'written');
    assert.equal(confirmed.recordCount, 1);

    const brokenApp = createApp({
      root,
      now,
      sleep: async () => {},
      fetchPage: async () => '<html><head><title>2026年11月</title></head><body></body></html>',
    });
    expectCode(await jsonCall(brokenApp, '/api/ranks/collect', postJson({ ...collectBody, period: '2026-10' })), '1007');
    const rateLimited = createApp({
      root,
      now,
      sleep: async () => {},
      fetchPage: async () => {
        throw new Error('HTTP 429 too many requests');
      },
    });
    const limited = await jsonCall(rateLimited, '/api/ranks/collect', postJson({ ...collectBody, period: '2026-10' }));
    expectCode(limited, '1008');
    assert.equal((limited.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 60);

    let markEntered: () => void = () => {};
    let releaseFetch: () => void = () => {};
    const entered = new Promise<void>((resolve) => {
      markEntered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      releaseFetch = resolve;
    });
    const busyRoot = makeRoot();
    const busyApp = createApp({
      root: busyRoot,
      now,
      sleep: async () => {},
      fetchPage: async () => {
        markEntered();
        await gate;
        return fixture;
      },
    });
    const first = busyApp.request('/api/ranks/collect', postJson(collectBody));
    await entered;
    const busy = await jsonCall(busyApp, '/api/ranks/collect', postJson({ ...collectBody, period: '2026-10' }));
    expectCode(busy, '1006');
    assert.equal((busy.body.data as { kind?: string }).kind, 'collect-busy');
    releaseFetch();
    const firstBody = (await (await first).json()) as Envelope;
    assert.equal(firstBody.code, '0');
    rmSync(busyRoot, { recursive: true, force: true });

    const salesData = dataOf<{ boardId: string; periodKey: string | null; snapshotDate: string | null; status: string; recordCount: number }>(
      await jsonCall(app, '/api/ranks/collect', postJson({ boardId: 'qidian-sales' })),
    );
    assert.deepEqual(salesData, {
      boardId: 'qidian-sales',
      periodKey: null,
      snapshotDate: '2026-12-15',
      status: 'written',
      recordCount: 2,
    });
    const salesRankPath = join(root, 'data/library/ranks/qidian-sales-2026-12-15.json');
    const salesStored = JSON.parse(readFileSync(salesRankPath, 'utf8')) as {
      boardId: string;
      periodKey: string | null;
      snapshotDate: string | null;
      records: RankRecord[];
    };
    assert.equal(salesStored.periodKey, null);
    assert.equal(salesStored.snapshotDate, '2026-12-15');
    assert.equal(salesStored.records.every((record) => record.periodType === 'unknown' && record.periodKey === null), true);
    expectCode(await jsonCall(app, '/api/ranks/collect', postJson({ boardId: 'qidian-sales', period: '2026-12-15' })), '1001');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('番茄总榜采集 API（DaoSearch）', async () => {
  const root = makeRoot();
  const entry = (position: number, id: string, title = `番茄书${position}`): Record<string, unknown> => ({
    position,
    book: {
      source: 'fanqie',
      source_book_id: id,
      url: `https://daosearch.io/fanqie/book/${id}/slug`,
      title: { zh: title },
      author: { zh: `番茄作者${position}` },
      genre: { zh: '玄幻' },
      status: 'ongoing',
    },
  });
  let currentNow = '2026-12-19T04:00:00Z';
  let entries = [entry(1, '1001'), entry(2, '1002'), entry(3, '1003')];
  const calls: string[] = [];
  const env = {
    DAO_SEARCH_API_KEY: 'test-key',
    DAO_SEARCH_USER_AGENT: 'admin-test/1.0',
    DAO_SEARCH_BASE_URL: 'https://daosearch.test/api/v1',
  };
  const httpGet = async (url: string) => {
    calls.push(url);
    return {
      status: 200,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'etag' ? '"fanqie-e1"' : null),
      },
      text: async () => JSON.stringify({ data: { entries, refreshed_at: '2026-12-19T04:00:00Z' }, page: { number: 1, next_url: null } }),
    };
  };
  try {
    const app = createApp({ root, now: () => currentNow, env, httpGet });
    const view = dataOf<{
      boards: Array<{ id: string; platformId: string; collectible: boolean; periodType: string }>;
    }>(await jsonCall(app, '/api/ranks?board=fanqie-reading'));
    const fanqieBoards = view.boards.filter((board) => board.platformId === 'fanqie');
    assert.deepEqual(
      fanqieBoards.map((board) => board.id).sort(),
      ['fanqie-completed', 'fanqie-following', 'fanqie-new-book', 'fanqie-reading'],
    );
    assert.ok(fanqieBoards.every((board) => board.collectible && board.periodType === 'rolling'));

    const written = dataOf<{ boardId: string; periodKey: string | null; snapshotDate: string | null; status: string; recordCount: number }>(
      await jsonCall(app, '/api/ranks/collect', postJson({ boardId: 'fanqie-reading' })),
    );
    assert.deepEqual(written, {
      boardId: 'fanqie-reading',
      periodKey: null,
      snapshotDate: '2026-12-19',
      status: 'written',
      recordCount: 3,
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0], 'https://daosearch.test/api/v1/fanqie/rankings/reading?channel=0');
    const rankPath = join(root, 'data/library/ranks/fanqie-reading-2026-12-19.json');
    const stored = JSON.parse(readFileSync(rankPath, 'utf8')) as { records: RankRecord[] };
    assert.equal(stored.records.length, 3);
    assert.ok(stored.records.every((record) => record.sourceKind === 'api' && record.periodKey === null && record.platformAuthorId === null));
    assert.equal(stored.records[0]?.platformBookId, '1001');
    assert.equal(stored.records[0]?.platformTitle, '番茄书1');
    assert.equal(stored.records[0]?.platformAuthorName, '番茄作者1');
    assert.deepEqual(stored.records[0]?.platformCategory, ['玄幻']);
    assert.equal(stored.records[0]?.sourceUrl, 'https://daosearch.io/fanqie/book/1001/slug');
    assert.equal(stored.records[0]?.metricKey, null);
    assert.ok(existsSync(join(root, '.data/daosearch/fanqie-rankings-reading-0.json')));

    const second = dataOf<{ status: string; recordCount: number }>(
      await jsonCall(app, '/api/ranks/collect', postJson({ boardId: 'fanqie-reading' })),
    );
    assert.equal(second.status, 'unchanged');
    assert.equal(second.recordCount, 3);
    assert.equal(calls.length, 1);
    expectCode(await jsonCall(app, '/api/ranks/collect', postJson({ boardId: 'fanqie-reading', period: '2026-12-18' })), '1001');

    currentNow = '2026-12-19T05:00:00Z';
    entries = [entry(1, '1001')];
    const refused = await jsonCall(app, '/api/ranks/collect', postJson({ boardId: 'fanqie-reading' }));
    expectCode(refused, '1006');
    assert.equal((refused.body.data as { kind?: string }).kind, 'shrink-refusal');
    const confirmed = dataOf<{ status: string; recordCount: number }>(
      await jsonCall(app, '/api/ranks/collect', postJson({ boardId: 'fanqie-reading', confirmShrink: true })),
    );
    assert.equal(confirmed.status, 'written');
    assert.equal(confirmed.recordCount, 1);
    assert.equal(calls.length, 2);

    const missingRoot = makeRoot();
    try {
      let missingCalls = 0;
      const missingApp = createApp({
        root: missingRoot,
        now: () => currentNow,
        env: { DAO_SEARCH_API_KEY: '', DAO_SEARCH_USER_AGENT: 'admin-test/1.0' },
        httpGet: async () => {
          missingCalls += 1;
          throw new Error('不应请求外部 API');
        },
      });
      const missing = await jsonCall(missingApp, '/api/ranks/collect', postJson({ boardId: 'fanqie-reading' }));
      expectCode(missing, '1007');
      assert.ok(String((missing.body.data as { reason?: string }).reason).includes('DAO_SEARCH_API_KEY'));
      assert.equal(missingCalls, 0);
    } finally {
      rmSync(missingRoot, { recursive: true, force: true });
    }

    const rateRoot = makeRoot();
    try {
      const rateApp = createApp({
        root: rateRoot,
        now: () => '2026-12-19T04:00:00Z',
        env,
        httpGet: async () => ({
          status: 429,
          headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '12' : null) },
          text: async () => 'slow down',
        }),
      });
      const limited = await jsonCall(rateApp, '/api/ranks/collect', postJson({ boardId: 'fanqie-reading' }));
      expectCode(limited, '1008');
      assert.equal((limited.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 12);
    } finally {
      rmSync(rateRoot, { recursive: true, force: true });
    }

    const rateNoHeaderRoot = makeRoot();
    try {
      const rateNoHeaderApp = createApp({
        root: rateNoHeaderRoot,
        now: () => '2026-12-19T04:00:00Z',
        env,
        httpGet: async () => ({
          status: 429,
          headers: { get: () => null },
          text: async () => 'slow down',
        }),
      });
      const limited = await jsonCall(rateNoHeaderApp, '/api/ranks/collect', postJson({ boardId: 'fanqie-reading' }));
      expectCode(limited, '1008');
      assert.equal((limited.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 60);
    } finally {
      rmSync(rateNoHeaderRoot, { recursive: true, force: true });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('榜单快照查询与按书历史', async () => {
  const root = makeRoot();
  const ranksDir = join(root, 'data', 'library', 'ranks');
  mkdirSync(ranksDir, { recursive: true });
  const rec = (over: Partial<RankRecord>): RankRecord => ({
    boardId: 'qidian-monthly-ticket',
    platformBookId: '1050460263',
    bookId: null,
    platformTitle: '神宠供应商',
    platformAuthorId: '400116550',
    platformAuthorName: '轻泉流响',
    platformCategory: ['轻小说', '原生幻想'],
    platformStatus: 'serializing',
    periodType: 'month',
    periodKey: '2026-11',
    rank: 1,
    rankBucket: null,
    metricKey: null,
    metricValue: null,
    capturedAt: '2026-12-14T00:00:00Z',
    sourceKind: 'crawl',
    sourceUrl: null,
    ...over,
  });
  const writeRank = (periodKey: string, records: RankRecord[]): void => {
    writeFileSync(
      join(ranksDir, `qidian-monthly-ticket-${periodKey}.json`),
      `${JSON.stringify({ boardId: 'qidian-monthly-ticket', periodKey, records }, null, 2)}\n`,
      'utf8',
    );
  };
  writeRank('2026-10', [rec({ periodKey: '2026-10', rank: 18, bookId: 'shen-chong' })]);
  writeRank('2026-11', [
    rec({ rank: 1, bookId: 'shen-chong' }),
    rec({ rank: 1, sourceKind: 'api', platformTitle: '神宠供应商', capturedAt: '2026-12-15T00:00:00Z', bookId: 'shen-chong' }),
    rec({ rank: 2, platformBookId: '999', platformTitle: '另一本书', platformAuthorId: '777', platformAuthorName: '另一作者', platformCategory: [] }),
  ]);
  const book = baseBook('shen-chong');
  book.book.title = '神宠供应商';
  book.book.platformBookId = '1050460263';
  book.book.sourceUrl = 'https://daosearch.io/qidian/book/1050460263';
  writeFileSync(join(root, 'data/library/books/shen-chong.json'), `${JSON.stringify(book, null, 2)}\n`, 'utf8');
  try {
    const app = createApp({ root, now: () => '2026-12-15T00:00:00Z' });
    const snapshot = dataOf<{
      boardId: string;
      periodKey: string | null;
      periods: string[];
      records: RankRecord[];
      books: Array<{ id: string; title: string; sourceUrl: string | null }>;
    }>(await jsonCall(app, '/api/ranks?board=qidian-monthly-ticket&period=2026-11'));
    assert.deepEqual(snapshot.periods, ['2026-10', '2026-11']);
    assert.equal(snapshot.periodKey, '2026-11');
    assert.equal(snapshot.records.length, 3);
    assert.equal(snapshot.records[0]?.sourceKind, 'api');
    assert.equal(snapshot.records.filter((record) => record.platformBookId === '1050460263').length, 2);
    assert.deepEqual(snapshot.books, [
      { id: 'shen-chong', title: '神宠供应商', sourceUrl: 'https://daosearch.io/qidian/book/1050460263' },
    ]);
    const filtered = dataOf<{ records: RankRecord[] }>(
      await jsonCall(app, '/api/ranks?q=' + encodeURIComponent('另一')),
    ).records;
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0]?.platformBookId, '999');

    const history = dataOf<{
      matchedBooks: number;
      truncated: boolean;
      books: Array<{
        platformId: string;
        platformBookId: string;
        bookId: string | null;
        platformTitle: string | null;
        sourceUrl: string | null;
        records: RankRecord[];
      }>;
    }>(await jsonCall(app, '/api/ranks/history?q=' + encodeURIComponent('神宠')));
    assert.equal(history.matchedBooks, 1);
    assert.equal(history.truncated, false);
    assert.equal(history.books[0]?.bookId, 'shen-chong');
    assert.equal(history.books[0]?.sourceUrl, 'https://daosearch.io/qidian/book/1050460263');
    assert.equal(history.books[0]?.records.length, 3);
    assert.equal(history.books[0]?.records[0]?.periodKey, '2026-11');
    const byId = dataOf<{ matchedBooks: number }>(await jsonCall(app, '/api/ranks/history?q=999'));
    assert.equal(byId.matchedBooks, 1);
    const byAuthor = dataOf<{ matchedBooks: number }>(await jsonCall(app, '/api/ranks/history?q=' + encodeURIComponent('轻泉')));
    assert.equal(byAuthor.matchedBooks, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('按书历史 50 本截断', async () => {
  const root = makeRoot();
  const ranksDir = join(root, 'data', 'library', 'ranks');
  mkdirSync(ranksDir, { recursive: true });
  const records: RankRecord[] = Array.from({ length: 51 }, (_, index) => ({
    boardId: 'qidian-monthly-ticket',
    platformBookId: String(1000 + index),
    bookId: null,
    platformTitle: '同名书',
    platformAuthorId: '1',
    platformAuthorName: '作者',
    platformCategory: [],
    platformStatus: 'serializing',
    periodType: 'month',
    periodKey: '2026-11',
    rank: index + 1,
    rankBucket: null,
    metricKey: null,
    metricValue: null,
    capturedAt: '2026-12-14T00:00:00Z',
    sourceKind: 'crawl',
    sourceUrl: null,
  }));
  writeFileSync(
    join(ranksDir, 'qidian-monthly-ticket-2026-11.json'),
    `${JSON.stringify({ boardId: 'qidian-monthly-ticket', periodKey: '2026-11', records }, null, 2)}\n`,
    'utf8',
  );
  try {
    const app = createApp({ root, now: () => '2026-12-15T00:00:00Z' });
    const history = dataOf<{ matchedBooks: number; truncated: boolean; books: unknown[] }>(
      await jsonCall(app, '/api/ranks/history?q=' + encodeURIComponent('同名书')),
    );
    assert.equal(history.matchedBooks, 51);
    assert.equal(history.truncated, true);
    assert.equal(history.books.length, 50);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('多榜读侧能力与按书历史榜单筛选', async () => {
  const root = makeRoot();
  const library = join(root, 'data', 'library');
  const platformsPath = join(library, 'platforms.json');
  const platformsDoc = JSON.parse(readFileSync(platformsPath, 'utf8')) as { boards: Array<Record<string, unknown>> };
  const template = platformsDoc.boards.find((board) => board.id === 'qidian-monthly-ticket')?.sourceUrlTemplate;
  assert.equal(typeof template, 'string');
  const falooBoard = platformsDoc.boards.find((board) => board.id === 'faloo-monthly-tickets');
  assert.ok(falooBoard);
  falooBoard.sourceUrlTemplate = template;
  writeFileSync(platformsPath, `${JSON.stringify(platformsDoc, null, 2)}\n`, 'utf8');
  const ranksDir = join(library, 'ranks');
  mkdirSync(ranksDir, { recursive: true });
  const record = (boardId: string, periodKey: string, over: Partial<RankRecord>): RankRecord => ({
    boardId,
    platformBookId: 'A1',
    bookId: null,
    platformTitle: '甲书',
    platformAuthorId: '1',
    platformAuthorName: '甲作者',
    platformCategory: [],
    platformStatus: 'serializing',
    periodType: 'month',
    periodKey,
    rank: 1,
    rankBucket: null,
    metricKey: null,
    metricValue: null,
    capturedAt: '2026-12-14T00:00:00Z',
    sourceKind: 'crawl',
    sourceUrl: null,
    ...over,
  });
  const writeRank = (boardId: string, periodKey: string, records: RankRecord[]): void => {
    writeFileSync(
      join(ranksDir, `${boardId}-${periodKey}.json`),
      `${JSON.stringify({ boardId, periodKey, records }, null, 2)}\n`,
      'utf8',
    );
  };
  writeRank('qidian-monthly-ticket', '2026-10', [record('qidian-monthly-ticket', '2026-10', { rank: 18 })]);
  writeRank('qidian-monthly-ticket', '2026-11', [
    record('qidian-monthly-ticket', '2026-11', { rank: 1, sourceKind: 'crawl' }),
    record('qidian-monthly-ticket', '2026-11', { rank: 1, sourceKind: 'api', capturedAt: '2026-12-15T00:00:00Z' }),
    record('qidian-monthly-ticket', '2026-11', { platformBookId: 'B1', platformTitle: '乙书', rank: 2 }),
  ]);
  writeRank('qidian-sales', '2026-11', [record('qidian-sales', '2026-11', { rank: 5 })]);
  try {
    let fetchCalls = 0;
    const app = createApp({
      root,
      now: () => '2026-12-15T00:00:00Z',
      fetchPage: async () => {
        fetchCalls += 1;
        throw new Error('不应请求外部页面');
      },
    });
    const ranks = dataOf<{ boards: Array<{ id: string; periodType: string; collectible: boolean }> }>(
      await jsonCall(app, '/api/ranks?board=qidian-monthly-ticket'),
    );
    assert.equal(ranks.boards.find((board) => board.id === 'qidian-monthly-ticket')?.collectible, true);
    assert.equal(ranks.boards.find((board) => board.id === 'qidian-new-book')?.periodType, 'rolling');
    assert.equal(ranks.boards.find((board) => board.id === 'qidian-new-book')?.collectible, true);
    assert.equal(ranks.boards.find((board) => board.id === 'qidian-sales')?.collectible, true);
    assert.equal(ranks.boards.find((board) => board.id === 'faloo-monthly-tickets')?.collectible, false);
    expectCode(await jsonCall(app, '/api/ranks/collect', postJson({ boardId: 'faloo-monthly-tickets', period: '2026-11' })), '1001');
    assert.equal(fetchCalls, 0);

    type BoardMeta = { id: string; platformId: string; platformName: string; name: string; periodType: string; periods: string[] };
    type HistoryData = {
      matchedBooks: number;
      truncated: boolean;
      boards: BoardMeta[];
      books: Array<{ platformBookId: string; records: RankRecord[] }>;
    };
    const all = dataOf<HistoryData>(await jsonCall(app, '/api/ranks/history?q=' + encodeURIComponent('书')));
    assert.equal(all.matchedBooks, 2);
    assert.equal(all.truncated, false);
    assert.equal(all.boards.find((board) => board.id === 'qidian-monthly-ticket')?.platformName, '起点中文网');
    assert.deepEqual(all.boards.find((board) => board.id === 'qidian-monthly-ticket')?.periods, ['2026-10', '2026-11']);
    assert.deepEqual(all.boards.find((board) => board.id === 'qidian-sales')?.periods, ['2026-11']);
    const bookA = all.books.find((book) => book.platformBookId === 'A1');
    assert.deepEqual(
      bookA?.records.map((entry) => `${entry.periodKey}|${entry.boardId}|${entry.rank}|${entry.sourceKind}`),
      [
        '2026-11|qidian-monthly-ticket|1|api',
        '2026-11|qidian-monthly-ticket|1|crawl',
        '2026-11|qidian-sales|5|crawl',
        '2026-10|qidian-monthly-ticket|18|crawl',
      ],
    );
    const filtered = dataOf<HistoryData>(
      await jsonCall(app, '/api/ranks/history?q=' + encodeURIComponent('书') + '&board=qidian-sales'),
    );
    assert.equal(filtered.matchedBooks, 1);
    assert.equal(filtered.books[0]?.platformBookId, 'A1');
    assert.equal(filtered.books[0]?.records.length, 1);
    assert.equal(filtered.books[0]?.records[0]?.rank, 5);
    assert.deepEqual(filtered.boards.find((board) => board.id === 'qidian-monthly-ticket')?.periods, ['2026-10', '2026-11']);
    const onlyB = dataOf<HistoryData>(await jsonCall(app, '/api/ranks/history?q=' + encodeURIComponent('乙')));
    assert.equal(onlyB.matchedBooks, 1);
    assert.deepEqual(onlyB.boards.find((board) => board.id === 'qidian-monthly-ticket')?.periods, ['2026-10', '2026-11']);
    expectCode(await jsonCall(app, '/api/ranks/history?q=' + encodeURIComponent('甲') + '&board=nope'), '1001');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('从榜单生成书目 API 与 bookId 回填', async () => {
  const root = makeRoot();
  const ranksDir = join(root, 'data', 'library', 'ranks');
  mkdirSync(ranksDir, { recursive: true });
  const rec = (over: Partial<RankRecord>): RankRecord => ({
    boardId: 'qidian-monthly-ticket',
    platformBookId: '1050460263',
    bookId: null,
    platformTitle: '神宠供应商',
    platformAuthorId: '400116550',
    platformAuthorName: '轻泉流响',
    platformCategory: ['轻小说', '原生幻想'],
    platformStatus: 'serializing',
    periodType: 'month',
    periodKey: '2026-11',
    rank: 1,
    rankBucket: null,
    metricKey: null,
    metricValue: null,
    capturedAt: '2026-12-14T00:00:00Z',
    sourceKind: 'crawl',
    sourceUrl: null,
    ...over,
  });
  const writeRank = (periodKey: string, records: RankRecord[]): void => {
    writeFileSync(
      join(ranksDir, `qidian-monthly-ticket-${periodKey}.json`),
      `${JSON.stringify({ boardId: 'qidian-monthly-ticket', periodKey, records }, null, 2)}\n`,
      'utf8',
    );
  };
  writeRank('2026-10', [rec({ periodKey: '2026-10', rank: 18 })]);
  writeRank('2026-11', [
    rec({ rank: 1 }),
    rec({ rank: 2, platformBookId: '999', platformTitle: '另一本书', platformAuthorId: '777', platformAuthorName: '另一作者', platformCategory: [] }),
    rec({ rank: 3, platformBookId: '888', platformTitle: '第三本', platformAuthorId: '666', platformAuthorName: '第三作者', platformCategory: [] }),
  ]);
  try {
    const app = createApp({ root, now: () => '2026-12-15T00:00:00Z' });
    const payload = {
      items: [
        { platformId: 'qidian', platformBookId: '1050460263' },
        { platformId: 'qidian', platformBookId: '999', slug: 'custom-book' },
        { platformId: 'qidian', platformBookId: 'missing' },
        { platformId: 'nope', platformBookId: '1' },
        { platformId: 'qidian', platformBookId: '888', slug: 'Bad Slug' },
        { platformId: 'qidian', platformBookId: '888', slug: 'custom-book' },
      ],
    };
    const generated = dataOf<{
      results: Array<{ platformBookId: string; platformId: string; slug: string; status: string; code?: string; periodKey?: string; authorId?: string }>;
    }>(await jsonCall(app, '/api/books/from-rank', postJson(payload)));
    assert.equal(generated.results.length, 6);
    assert.equal(generated.results[0]?.status, 'created');
    assert.equal(generated.results[0]?.slug, 'qidian-1050460263');
    assert.equal(generated.results[0]?.periodKey, '2026-11');
    assert.equal(generated.results[0]?.authorId, 'qidian-a400116550');
    assert.equal(generated.results[1]?.status, 'created');
    assert.equal(generated.results[1]?.slug, 'custom-book');
    assert.equal(generated.results[2]?.status, 'failed');
    assert.equal(generated.results[2]?.code, '1002');
    assert.equal(generated.results[3]?.status, 'failed');
    assert.equal(generated.results[3]?.code, '1001');
    assert.equal(generated.results[4]?.status, 'failed');
    assert.equal(generated.results[4]?.code, '1001');
    assert.equal(generated.results[5]?.status, 'failed');
    assert.equal(generated.results[5]?.code, '1001');

    const bookDoc = JSON.parse(readFileSync(join(root, 'data/library/books/qidian-1050460263.json'), 'utf8')) as BookFile;
    assert.equal(bookDoc.book.title, '神宠供应商');
    assert.equal(bookDoc.book.importanceTier, 'untiered');
    assert.deepEqual(bookDoc.book.includedReason, ['由榜单快照生成，待确认']);
    assert.equal(bookDoc.authors[0]?.authorId, 'qidian-a400116550');
    const oct = JSON.parse(readFileSync(join(ranksDir, 'qidian-monthly-ticket-2026-10.json'), 'utf8')) as { records: RankRecord[] };
    const nov = JSON.parse(readFileSync(join(ranksDir, 'qidian-monthly-ticket-2026-11.json'), 'utf8')) as { records: RankRecord[] };
    assert.equal(oct.records[0]?.bookId, 'qidian-1050460263');
    assert.equal(nov.records.find((record) => record.platformBookId === '1050460263')?.bookId, 'qidian-1050460263');
    assert.equal(nov.records.find((record) => record.platformBookId === '999')?.bookId, 'custom-book');
    assert.equal(nov.records.find((record) => record.platformBookId === '888')?.bookId, null);

    const octUnlinked = JSON.parse(readFileSync(join(ranksDir, 'qidian-monthly-ticket-2026-10.json'), 'utf8')) as { records: RankRecord[] };
    octUnlinked.records[0] = { ...octUnlinked.records[0]!, bookId: null };
    writeFileSync(join(ranksDir, 'qidian-monthly-ticket-2026-10.json'), `${JSON.stringify(octUnlinked, null, 2)}\n`, 'utf8');
    const checkBefore = dataOf<Record<string, { items: Array<{ message: string }> }>>(await jsonCall(app, '/api/check'));
    assert.ok(checkBefore.references?.items.some((item) => item.message.includes('可绑定但未绑定')));
    assert.equal(checkBefore.schema?.items.some((item) => item.message.includes('可绑定但未绑定')), false);

    const linked = dataOf<{
      results: Array<{ status: string; slug: string; periodKey?: string; authorId?: string; reason?: string }>;
    }>(
      await jsonCall(app, '/api/books/from-rank', postJson({ items: [{ platformId: 'qidian', platformBookId: '1050460263', slug: 'another-slug' }] })),
    );
    assert.equal(linked.results[0]?.status, 'linked');
    assert.equal(linked.results[0]?.slug, 'qidian-1050460263');
    assert.equal(linked.results[0]?.periodKey, '2026-11');
    assert.equal(linked.results[0]?.authorId, undefined);
    assert.equal(existsSync(join(root, 'data/library/books/another-slug.json')), false);
    const octAfter = JSON.parse(readFileSync(join(ranksDir, 'qidian-monthly-ticket-2026-10.json'), 'utf8')) as { records: RankRecord[] };
    assert.equal(octAfter.records[0]?.bookId, 'qidian-1050460263');

    const slugConflict = dataOf<{ results: Array<{ status: string; reason?: string }> }>(
      await jsonCall(app, '/api/books/from-rank', postJson({ items: [{ platformId: 'qidian', platformBookId: '888', slug: 'custom-book' }] })),
    );
    assert.equal(slugConflict.results[0]?.status, 'skipped');
    assert.ok(slugConflict.results[0]?.reason?.includes('custom-book'));

    const view = dataOf<{ records: RankRecord[]; books: Array<{ id: string; title: string; sourceUrl: string | null }> }>(
      await jsonCall(app, '/api/ranks?period=2026-11'),
    );
    assert.equal(view.records.find((record) => record.platformBookId === '1050460263')?.bookId, 'qidian-1050460263');
    assert.ok(view.books.some((book) => book.id === 'qidian-1050460263' && book.title === '神宠供应商'));
    expectCode(await jsonCall(app, '/api/books/from-rank', postJson({ items: [] })), '1001');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('从榜单生成书目：滚动榜字段与作者待补', async () => {
  const root = makeRoot();
  const ranksDir = join(root, 'data/library/ranks');
  mkdirSync(ranksDir, { recursive: true });
  const record = (title: string): RankRecord => ({
    boardId: 'fanqie-reading',
    platformBookId: '1001',
    bookId: null,
    platformTitle: title,
    platformAuthorId: null,
    platformAuthorName: '番茄作者',
    platformCategory: ['玄幻'],
    platformStatus: 'serializing',
    periodType: 'unknown',
    periodKey: null,
    rank: 1,
    rankBucket: null,
    metricKey: null,
    metricValue: null,
    capturedAt: '2026-12-19T04:00:00Z',
    sourceKind: 'api',
    sourceUrl: 'https://daosearch.io/fanqie/book/1001/slug',
  });
  writeFileSync(
    join(ranksDir, 'fanqie-reading-2026-12-18.json'),
    `${JSON.stringify({ boardId: 'fanqie-reading', periodKey: null, snapshotDate: '2026-12-18', records: [record('旧书名')] }, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(
    join(ranksDir, 'fanqie-reading-2026-12-19.json'),
    `${JSON.stringify({ boardId: 'fanqie-reading', periodKey: null, snapshotDate: '2026-12-19', records: [record('新书名')] }, null, 2)}\n`,
    'utf8',
  );
  try {
    const app = createApp({ root, now: () => '2026-12-19T12:00:00Z' });
    const generated = dataOf<{
      results: Array<{
        platformBookId: string;
        platformId: string;
        slug: string;
        status: string;
        periodKey?: string | null;
        snapshotDate?: string | null;
        authorId?: string;
      }>;
    }>(await jsonCall(app, '/api/books/from-rank', postJson({ items: [{ platformId: 'fanqie', platformBookId: '1001' }] })));
    const created = generated.results[0];
    assert.equal(created?.status, 'created');
    assert.equal(created?.slug, 'fanqie-1001');
    assert.equal(created?.periodKey, null);
    assert.equal(created?.snapshotDate, '2026-12-19');
    assert.equal(created?.authorId, undefined);
    const book = JSON.parse(readFileSync(join(root, 'data/library/books/fanqie-1001.json'), 'utf8')) as BookFile;
    assert.equal(book.book.title, '新书名');
    assert.equal(book.book.sourceKind, 'api');
    assert.deepEqual(book.authors, []);
    assert.ok(book.book.notes?.includes('作者待补'));
    expectCode(await jsonCall(app, '/api/books/fanqie-1001'), '0');

    const linked = dataOf<{
      results: Array<{ status: string; slug: string; periodKey?: string | null; snapshotDate?: string | null; authorId?: string }>;
    }>(await jsonCall(app, '/api/books/from-rank', postJson({ items: [{ platformId: 'fanqie', platformBookId: '1001', slug: 'fanqie-other' }] })));
    assert.equal(linked.results[0]?.status, 'linked');
    assert.equal(linked.results[0]?.slug, 'fanqie-1001');
    assert.equal(linked.results[0]?.periodKey, null);
    assert.equal(linked.results[0]?.snapshotDate, '2026-12-19');
    assert.equal(linked.results[0]?.authorId, undefined);
    assert.equal(existsSync(join(root, 'data/library/books/fanqie-other.json')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('来源同步与单书 enrich API', async () => {
  const root = makeRoot();
  writeFileSync(join(root, '.env.local'), 'DAO_SEARCH_API_KEY=test-key\nDAO_SEARCH_USER_AGENT=admin-test/1.0\n', 'utf8');
  const now = () => '2026-12-15T00:00:00Z';
  let sourceCalls = 0;
  let seenAuthorization = '';
  let seenUserAgent = '';
  const httpGet = async (_url: string, headers: Record<string, string>) => {
    sourceCalls += 1;
    seenAuthorization = headers.Authorization ?? '';
    seenUserAgent = headers['User-Agent'] ?? '';
    return {
      status: 200,
      headers: { get: () => null },
      text: async () =>
        JSON.stringify({
          data: [{ source: 'qidian', name_zh: '起点中文网', metrics: [{ key: 'monthly_votes', period: 'month' }] }],
        }),
    };
  };
  try {
    const app = createApp({ root, now, env: {}, httpGet });
    const synced = dataOf<{
      platformCount: number;
      written: boolean;
      fromCache: boolean;
      platforms: Array<{ id: string; name: string; syncedAt: string | null }>;
    }>(await jsonCall(app, '/api/sources/sync', postJson({})));
    assert.equal(sourceCalls, 1);
    assert.equal(seenAuthorization, 'Bearer test-key');
    assert.equal(seenUserAgent, 'admin-test/1.0');
    assert.equal(synced.written, true);
    assert.equal(synced.fromCache, false);
    assert.equal(synced.platforms.find((platform) => platform.id === 'qidian')?.syncedAt, now());
    const platformsDoc = JSON.parse(readFileSync(join(root, 'data/library/platforms.json'), 'utf8')) as {
      boards: Array<{ id: string }>;
    };
    assert.equal(platformsDoc.boards[0]?.id, 'qidian-monthly-ticket');

    const cached = dataOf<{ fromCache: boolean; written: boolean }>(await jsonCall(app, '/api/sources/sync', postJson({})));
    assert.equal(cached.fromCache, true);
    assert.equal(cached.written, false);
    assert.equal(sourceCalls, 1);

    const limitedApp = createApp({
      root,
      now: () => '2026-12-17T00:00:00Z',
      env: {},
      httpGet: async () => ({
        status: 429,
        headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '12' : null) },
        text: async () => 'slow down',
      }),
    });
    const limited = await jsonCall(limitedApp, '/api/sources/sync', postJson({}));
    expectCode(limited, '1008');
    assert.equal((limited.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 12);

    const missingRoot = makeRoot();
    try {
      const missingApp = createApp({ root: missingRoot, now, env: {} });
      expectCode(await jsonCall(missingApp, '/api/sources/sync', postJson({})), '1007');
    } finally {
      rmSync(missingRoot, { recursive: true, force: true });
    }

    const enrichBook = baseBook('test-enrich');
    enrichBook.book.platformBookId = '1050460263';
    enrichBook.authors = [{ authorId: 'qidian-a400116550', role: 'author', order: 1 }];
    writeFileSync(join(root, 'data/library/books/test-enrich.json'), `${JSON.stringify(enrichBook, null, 2)}\n`, 'utf8');
    writeFileSync(
      join(root, 'data/library/authors.json'),
      `${JSON.stringify([
        {
          id: 'qidian-a400116550',
          name: '轻泉流响',
          aliases: [],
          platformAuthorIds: { qidian: '400116550' },
          notes: null,
        },
      ], null, 2)}\n`,
      'utf8',
    );
    const apiBook: DaoSearchBookData = {
      source: 'qidian',
      source_book_id: '1050460263',
      url: 'https://daosearch.io/qidian/book/1050460263',
      source_url: 'https://www.qidian.com/book/1050460263/',
      title: { zh: '神宠供应商' },
      author: { zh: '轻泉流响' },
      synopsis_zh: '简介',
      genre: { zh: '轻小说' },
      subgenre: { zh: '原生幻想' },
      tags: [{ zh: '御兽流' }],
      facets: [],
      status: 'ongoing',
      word_count: 1089486,
      chapter_count: 317,
      latest_chapter: null,
      refreshed_at: '2026-12-14T09:15:05Z',
      released: { date: '2026-08-31' },
      metrics: [{ key: 'monthly_votes', value: 30898, period: 'month' }],
      other_names: [{ name: null, name_translated: 'Corpse Retriever', kind: 'english', last_seen_at: null }],
    };
    const enrichApp = createApp({
      root,
      now,
      env: {},
      fetchBook: async () => apiBook,
      fetchOfficial: async () => null,
    });
    const enriched = dataOf<{ bookId: string; authorId: string; changed: boolean; warnings: string[] }>(
      await jsonCall(enrichApp, '/api/books/test-enrich/enrich', postJson({})),
    );
    assert.equal(enriched.bookId, 'test-enrich');
    assert.equal(enriched.changed, true);
    assert.ok(Array.isArray(enriched.warnings));
    const saved = JSON.parse(readFileSync(join(root, 'data/library/books/test-enrich.json'), 'utf8')) as BookFile;
    assert.equal(saved.book.sourceUrl, apiBook.url);
    assert.equal(saved.book.wordCount, 1089486);
    assert.equal(saved.book.title, '临时后台验收');
    assert.ok(saved.book.altTitles.includes('Corpse Retriever'));
    const again = dataOf<{ changed: boolean }>(await jsonCall(enrichApp, '/api/books/test-enrich/enrich', postJson({})));
    assert.equal(again.changed, false);

    expectCode(await jsonCall(enrichApp, '/api/books/nope/enrich', postJson({})), '1002');
    const externalApp = createApp({
      root,
      now,
      env: {},
      fetchBook: async () => {
        throw new DaoSearchError('DaoSearch HTTP 500：boom', 500);
      },
      fetchOfficial: async () => null,
    });
    expectCode(await jsonCall(externalApp, '/api/books/test-enrich/enrich', postJson({})), '1007');
    const rateApp = createApp({
      root,
      now,
      env: {},
      fetchBook: async () => {
        throw new DaoSearchError('DaoSearch HTTP 429：slow', 429, 30);
      },
      fetchOfficial: async () => null,
    });
    const rateResult = await jsonCall(rateApp, '/api/books/test-enrich/enrich', postJson({}));
    expectCode(rateResult, '1008');
    assert.equal((rateResult.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 30);
    writeFileSync(join(root, 'data/library/books/bad-book.json'), '{}\n', 'utf8');
    expectCode(await jsonCall(enrichApp, '/api/books/bad-book/enrich', postJson({})), '1004');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('GET /books 汇总 assessedDimensionCount', async () => {
  const root = makeRoot();
  try {
    const dimensions = JSON.parse(readFileSync(join(root, 'data/library/dimensions.json'), 'utf8')) as Array<{ id: string }>;
    assert.equal(dimensions.length, 18);
    const empty = baseBook('empty-count');
    const mixed = baseBook('mixed-count');
    mixed.observations = [
      baseObservation('obs-1', dimensions[0]!.id, 'assessed'),
      baseObservation('obs-2', dimensions[0]!.id, 'absent'),
      baseObservation('obs-3', dimensions[1]!.id, 'na'),
    ];
    const states = ['assessed', 'absent', 'na'] as const;
    const full = baseBook('full-count');
    full.observations = dimensions.map((dimension, index) =>
      baseObservation(`obs-full-${index + 1}`, dimension.id, states[index % 3] ?? 'assessed'),
    );
    for (const [name, book] of [
      ['empty-count', empty],
      ['mixed-count', mixed],
      ['full-count', full],
    ] as const) {
      writeFileSync(join(root, 'data/library/books', `${name}.json`), `${JSON.stringify(book, null, 2)}\n`, 'utf8');
    }
    const app = createApp({ root, now: () => '2026-12-15T00:00:00Z' });
    const listed = dataOf<Array<Record<string, unknown>>>(await jsonCall(app, '/api/books'));
    const byId = new Map(listed.map((item) => [String(item.id), item]));
    assert.equal(byId.get('empty-count')?.assessedDimensionCount, 0);
    assert.equal(byId.get('mixed-count')?.assessedDimensionCount, 2);
    assert.equal(byId.get('mixed-count')?.observationCount, 3);
    assert.equal(byId.get('full-count')?.assessedDimensionCount, 18);
    assert.equal(byId.get('full-count')?.observationCount, 18);
    assert.equal(typeof byId.get('empty-count')?.sampleStatus, 'string');
    assert.equal(typeof byId.get('empty-count')?.sampleReason, 'string');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('GET /books 派生 sampleStage 六态', async () => {
  const root = makeRoot();
  try {
    const rawDir = join(root, 'data', 'raw-novel');
    mkdirSync(rawDir, { recursive: true });
    const writeBook = (id: string): void => {
      writeFileSync(join(root, 'data/library/books', `${id}.json`), `${JSON.stringify(baseBook(id), null, 2)}\n`, 'utf8');
    };
    const writeMeta = (id: string, status: 'qualified' | 'unqualified', reason: string, attempts: unknown[] = []): void => {
      writeFileSync(
        join(rawDir, `${id}.meta.json`),
        JSON.stringify({
          bookId: id,
          source: 'manual',
          sourceUrl: null,
          fetchedAt: '2026-12-15T00:00:00Z',
          sourceFileName: null,
          sourceSha256: null,
          rawFileName: null,
          rawSha256: null,
          clean: null,
          status,
          reason,
          attempts,
        }),
        'utf8',
      );
    };
    writeBook('stage-missing');
    writeBook('stage-invalid');
    writeFileSync(join(rawDir, 'stage-invalid.meta.json'), '{', 'utf8');
    writeBook('stage-qualified');
    writeMeta('stage-qualified', 'qualified', '样本合格（30 章 / 60000 字），切章判据全部通过');
    const pendingReasons = ['已下载并清洗，待切章', '已获取并清洗，待切章', '已上传，待切章', '已导入，待切章', '已重新清洗，待切章'];
    pendingReasons.forEach((reason, index) => {
      const id = `stage-pending-${index + 1}`;
      writeBook(id);
      writeMeta(
        id,
        'unqualified',
        reason,
        index === 0
          ? [{ at: '2026-12-15T00:00:00Z', action: 'download', source: 'qishuxia', outcome: 'failed', status: 'unqualified', reason: '下载失败：重试失败' }]
          : [],
      );
    });
    writeBook('stage-split-1');
    writeMeta('stage-split-1', 'unqualified', '切章判据未通过：median: 100 (1500–10000)');
    writeBook('stage-split-2');
    writeMeta('stage-split-2', 'unqualified', '写回事实源校验失败：不合法');
    writeBook('stage-failed');
    writeMeta('stage-failed', 'unqualified', '下载失败：EPERM, Permission denied');

    const app = createApp({ root, now: () => '2026-12-15T00:00:00Z' });
    const call = await jsonCall(app, '/api/books');
    const books = dataOf<Array<{ id: string; sampleStatus: string; sampleReason: string; sampleStage: string }>>(call);
    const byId = new Map(books.map((book) => [book.id, book]));
    assert.equal(byId.get('stage-missing')?.sampleStage, 'missing');
    assert.equal(byId.get('stage-missing')?.sampleStatus, 'missing');
    assert.equal(byId.get('stage-invalid')?.sampleStage, 'invalid');
    assert.equal(byId.get('stage-invalid')?.sampleStatus, 'unqualified');
    assert.equal(byId.get('stage-invalid')?.sampleReason.startsWith('本地获取状态解析失败：'), true);
    assert.equal(byId.get('stage-qualified')?.sampleStage, 'qualified');
    assert.equal(byId.get('stage-qualified')?.sampleStatus, 'qualified');
    for (let index = 1; index <= pendingReasons.length; index += 1) {
      assert.equal(byId.get(`stage-pending-${index}`)?.sampleStage, 'pending_split');
      assert.equal(byId.get(`stage-pending-${index}`)?.sampleStatus, 'unqualified');
    }
    assert.equal(byId.get('stage-split-1')?.sampleStage, 'split_failed');
    assert.equal(byId.get('stage-split-2')?.sampleStage, 'split_failed');
    assert.equal(byId.get('stage-failed')?.sampleStage, 'failed');
    assert.equal(byId.get('stage-failed')?.sampleReason, '下载失败：EPERM, Permission denied');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('后台空态与提示文案不含命令行指令', () => {
  const cliToken = ['p', 'n', 'p', 'm'].join('');
  const booksPage = readFileSync(join(repoRoot, 'apps/admin/src/web/pages/BooksPage.tsx'), 'utf8');
  assert.ok(booksPage.includes('去榜单页'));
  assert.ok(booksPage.includes('to="/ranks"'));
  assert.equal(booksPage.toLowerCase().includes(cliToken), false);
  const novelPage = readFileSync(join(repoRoot, 'apps/admin/src/web/pages/NovelPage.tsx'), 'utf8');
  assert.ok(novelPage.includes("code === '1003'"));
  const removedNoticeTexts = [['尚无', '本机获取状态'].join(''), ['尚无', '切章报告'].join(''), ['重新', '切章'].join('')];
  for (const text of removedNoticeTexts) {
    assert.equal(novelPage.includes(text), false);
  }
  assert.equal(novelPage.toLowerCase().includes(cliToken), false);
  for (const relative of [
    'apps/admin/src/server/app.ts',
    'apps/admin/src/server/book-validation.ts',
    'apps/admin/src/server/check-service.ts',
    'apps/admin/src/server/split-service.ts',
    'apps/admin/src/web/pages/AnnotatePage.tsx',
    'apps/admin/src/web/pages/CheckPage.tsx',
    'apps/admin/src/web/components/annotate/DraftQueuePane.tsx',
    'apps/admin/src/web/annotate/model.ts',
    'scripts/annotate/context.ts',
    'scripts/annotate/validate.ts',
  ]) {
    const source = readFileSync(join(repoRoot, relative), 'utf8');
    assert.equal(source.toLowerCase().includes(cliToken), false, relative);
  }
});

test('单书评述读写与校验', async () => {
  const root = makeRoot();
  try {
    const book = baseBook('commentary-book');
    book.observations = [baseObservation('obs-0001', 'goldenFingerFirst', 'assessed')];
    writeFileSync(join(root, 'data/library/books/commentary-book.json'), `${JSON.stringify(book, null, 2)}\n`, 'utf8');
    const app = createApp({ root, now: () => '2026-12-15T00:00:00Z' });
    const commentaryFile = join(root, 'data/library/books/commentary-book.md');

    expectCode(await jsonCall(app, '/api/books/nope/commentary'), '1002');

    const initial = await jsonCall(app, '/api/books/commentary-book/commentary');
    expectCode(initial, '0');
    assert.deepEqual(dataOf(initial), { bookId: 'commentary-book', markdown: '' });
    assert.equal(initial.headers.get('x-file-mtime'), null);

    expectCode(await jsonCall(app, '/api/books/commentary-book/commentary', putJson({ markdown: 1 })), '1001');
    expectCode(await jsonCall(app, '/api/books/commentary-book/commentary', putJson([])), '1001');

    const valid = '评述正文\n\n{{obs:obs-0001}} / {{book:commentary-book}} / {{dim:goldenFingerFirst}}\n';
    const created = await jsonCall(app, '/api/books/commentary-book/commentary', putJson({ markdown: valid }, { 'if-none-match': '*' }));
    expectCode(created, '0');
    const createdData = dataOf<{ path: string; updatedAt: string; mtimeMs: number }>(created);
    assert.ok(createdData.path.endsWith(join('books', 'commentary-book.md')));
    assert.equal(typeof createdData.mtimeMs, 'number');
    assert.equal(readFileSync(commentaryFile, 'utf8'), valid);

    const readBack = await jsonCall(app, '/api/books/commentary-book/commentary');
    expectCode(readBack, '0');
    assert.deepEqual(dataOf(readBack), { bookId: 'commentary-book', markdown: valid });
    const mtimeHeader = readBack.headers.get('x-file-mtime');
    assert.ok(mtimeHeader);
    assert.ok(readBack.headers.get('etag'));

    const createRace = await jsonCall(app, '/api/books/commentary-book/commentary', putJson({ markdown: 'new' }, { 'if-none-match': '*' }));
    expectCode(createRace, '1006');
    const raceData = createRace.body.data as { expectedMtime?: unknown; currentMtime?: unknown };
    assert.equal(raceData.expectedMtime, null);
    assert.equal(typeof raceData.currentMtime, 'number');

    expectCode(
      await jsonCall(app, '/api/books/commentary-book/commentary', putJson({ markdown: 'new' }, { 'x-expected-mtime': '1' })),
      '1006',
    );

    const rejectedCases = [
      '{{obs:missing}}',
      '{{book:missing}}',
      '{{dim:missing}}',
      '{{foo:bar}}',
      '{{obs:}}',
      '未闭合 {{obs:obs-0001',
      '```\n{{obs:obs-0001}}\n```',
      '`{{obs:obs-0001}}`',
      `「${'一'.repeat(40)}」`,
      `“${'一'.repeat(40)}”`,
      `"${'一'.repeat(40)}"`,
      `『${'一'.repeat(40)}』`,
    ];
    for (const markdown of rejectedCases) {
      expectCode(await jsonCall(app, '/api/books/commentary-book/commentary', putJson({ markdown })), '1004');
    }
    assert.equal(readFileSync(commentaryFile, 'utf8'), valid);

    const updated = await jsonCall(
      app,
      '/api/books/commentary-book/commentary',
      putJson({ markdown: '更新后的评述' }, { 'x-expected-mtime': mtimeHeader as string }),
    );
    expectCode(updated, '0');
    assert.equal(readFileSync(commentaryFile, 'utf8'), '更新后的评述');

    const cleared = await jsonCall(app, '/api/books/commentary-book/commentary', putJson({ markdown: '  \n\t' }));
    expectCode(cleared, '0');
    assert.equal(dataOf<{ mtimeMs: null }>(cleared).mtimeMs, null);
    assert.equal(existsSync(commentaryFile), false);

    const clearedAgain = await jsonCall(app, '/api/books/commentary-book/commentary', putJson({ markdown: '' }));
    expectCode(clearedAgain, '0');
    assert.equal(dataOf<{ mtimeMs: null }>(clearedAgain).mtimeMs, null);

    const afterClear = await jsonCall(app, '/api/books/commentary-book/commentary');
    expectCode(afterClear, '0');
    assert.equal(afterClear.headers.get('x-file-mtime'), null);
    assert.deepEqual(dataOf(afterClear), { bookId: 'commentary-book', markdown: '' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('下载搜索 API 与限流/单飞', async () => {
  const root = makeRoot();
  try {
    const authors = [
      { id: 'qidian-a3780268', name: '纯洁滴小龙', aliases: [], platformAuthorIds: { qidian: '3780268' }, notes: null },
    ];
    writeFileSync(join(root, 'data/library/authors.json'), `${JSON.stringify(authors, null, 2)}\n`, 'utf8');
    const book = baseBook('search-book');
    book.book.title = '捞尸人';
    book.authors = [{ authorId: 'qidian-a3780268', role: 'author', order: 1 }];
    writeFileSync(join(root, 'data/library/books/search-book.json'), `${JSON.stringify(book, null, 2)}\n`, 'utf8');
    const booksBefore = readdirSync(join(root, 'data/library/books')).sort();
    const fixture = `<ul class="txt-list txt-list-row5">
<li><span class="s1">[科幻灵异]</span><span class="s2"><a href="https://www.qishuxia.com/book/49375/">捞尸人</a></span><span class="s3"><a href="/book/49375/1.html">完本感言</a></span><span class="s4">纯洁滴小龙</span><span class="s5">03-26</span></li>
<li><span class="s1">[其他小说]</span><span class="s2"><a href="/book/344011/">捞尸人</a></span><span class="s3"><a href="/book/344011/2.html">第195章 大结局</a></span><span class="s4">歌舞未央</span><span class="s5">01-18</span></li>
<li><span class="s1">[都市言情]</span><span class="s2"><a href="/book/53192/">别的书名</a></span><span class="s3"></span><span class="s4">纯洁滴小龙</span><span class="s5"></span></li>
</ul>`;
    let currentNow = '2026-12-15T00:00:00Z';
    let nextHtml = fixture;
    let searchError: Error | null = null;
    let searchCalls = 0;
    const app = createApp({
      root,
      now: () => currentNow,
      searchForm: async (input) => {
        searchCalls += 1;
        assert.equal(input.pageUrl, 'https://www.qishuxia.com/');
        assert.equal(input.fieldName, 'searchkey');
        if (searchError) throw searchError;
        return nextHtml;
      },
    });

    const capabilities = dataOf<{ searchable: boolean }>(await jsonCall(app, '/api/download-capabilities'));
    assert.deepEqual(capabilities, { searchable: true });

    const found = await jsonCall(app, '/api/novels/search-book/download/search', postJson({ source: 'ignored', query: ' 捞尸人 ' }));
    expectCode(found, '0');
    const foundData = dataOf<{
      query: string;
      target: { title: string; authors: string[] };
      candidates: Array<Record<string, unknown>>;
      cooldownSeconds: number;
      partial: boolean;
    }>(found);
    assert.equal('source' in foundData, false);
    assert.equal(foundData.query, '捞尸人');
    assert.deepEqual(foundData.target, { title: '捞尸人', authors: ['纯洁滴小龙'] });
    assert.equal(foundData.candidates.length, 3);
    assert.equal(foundData.cooldownSeconds, 30);
    assert.equal(foundData.partial, false);
    assert.equal(foundData.candidates[0]?.key, 'qishuxia:49375');
    assert.equal(foundData.candidates[0]?.sourceLabel, '奇书网');
    assert.equal(foundData.candidates[0]?.titleMatch, true);
    assert.equal(foundData.candidates[0]?.authorMatch, true);
    assert.equal(foundData.candidates[0]?.bookUrl, 'https://www.qishuxia.com/book/49375/');
    assert.equal(foundData.candidates[0]?.category, '科幻灵异');
    assert.equal(foundData.candidates[0]?.updatedAt, '03-26');
    assert.equal(foundData.candidates[1]?.key, 'qishuxia:344011');
    assert.equal(foundData.candidates[1]?.sourceLabel, '奇书网');
    assert.equal(foundData.candidates[1]?.titleMatch, true);
    assert.equal(foundData.candidates[1]?.authorMatch, false);
    assert.equal(foundData.candidates[2]?.key, 'qishuxia:53192');
    assert.equal(foundData.candidates[2]?.titleMatch, false);
    assert.equal(foundData.candidates[2]?.authorMatch, true);
    assert.equal(searchCalls, 1);

    const cooldownNow = await jsonCall(app, '/api/novels/search-book/download/search', postJson({ query: '捞尸人' }));
    expectCode(cooldownNow, '1008');
    assert.equal((cooldownNow.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 30);
    currentNow = '2026-12-15T00:00:10Z';
    const cooldownMid = await jsonCall(app, '/api/novels/search-book/download/search', postJson({ query: '捞尸人' }));
    expectCode(cooldownMid, '1008');
    assert.equal((cooldownMid.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 20);
    assert.equal(searchCalls, 1);

    currentNow = '2026-12-15T00:00:30Z';
    nextHtml = '<ul class="txt-list txt-list-row5"></ul>';
    const empty = await jsonCall(app, '/api/novels/search-book/download/search', postJson({ query: '不存在' }));
    expectCode(empty, '0');
    const emptyData = dataOf<{ candidates: unknown[]; cooldownSeconds: number; partial: boolean }>(empty);
    assert.deepEqual(emptyData.candidates, []);
    assert.equal(emptyData.cooldownSeconds, 30);
    assert.equal(emptyData.partial, false);

    currentNow = '2026-12-15T00:01:00Z';
    searchError = new Error('browser failed https://www.qishuxia.com/');
    const unavailable = await jsonCall(app, '/api/novels/search-book/download/search', postJson({ query: '捞尸人' }));
    expectCode(unavailable, '1007');
    const unavailableReason = String((unavailable.body.data as { reason?: string }).reason);
    assert.equal(unavailableReason, '搜索页加载失败');
    assert.ok(!/qishuxia|奇书网|https?:/iu.test(unavailableReason));
    searchError = null;

    currentNow = '2026-12-15T00:01:30Z';
    nextHtml = '<html><body>两次搜索的间隔时间不得少于 30 秒</body></html>';
    const siteRateLimit = await jsonCall(app, '/api/novels/search-book/download/search', postJson({ query: '捞尸人' }));
    expectCode(siteRateLimit, '1008');
    assert.equal((siteRateLimit.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 30);

    currentNow = '2026-12-15T00:02:00Z';
    nextHtml = '<html><body>no list</body></html>';
    const broken = await jsonCall(app, '/api/novels/search-book/download/search', postJson({ query: '捞尸人' }));
    expectCode(broken, '1007');
    assert.equal(String((broken.body.data as { reason?: string }).reason), '搜索结果页缺少结果列表');

    expectCode(await jsonCall(app, '/api/novels/missing/download/search', postJson({ query: 'x' })), '1002');
    expectCode(await jsonCall(app, '/api/novels/search-book/download/search', postJson({ query: '  ' })), '1001');
    expectCode(await jsonCall(app, '/api/novels/search-book/download/search', postJson({})), '1001');
    expectCode(await jsonCall(app, '/api/novels/search-book/download/search', postJson([])), '1001');

    let enteredResolve: () => void = () => {};
    const entered = new Promise<void>((resolve) => {
      enteredResolve = resolve;
    });
    let releaseSearch: (html: string) => void = () => {};
    const pendingSearch = new Promise<string>((resolve) => {
      releaseSearch = resolve;
    });
    let slowCalls = 0;
    const slowApp = createApp({
      root,
      now: () => '2026-12-15T00:04:00Z',
      searchForm: async () => {
        slowCalls += 1;
        enteredResolve();
        return pendingSearch;
      },
    });
    const firstPromise = jsonCall(slowApp, '/api/novels/search-book/download/search', postJson({ query: '捞尸人' }));
    await entered;
    const busy = await jsonCall(slowApp, '/api/novels/search-book/download/search', postJson({ query: '捞尸人' }));
    expectCode(busy, '1008');
    assert.equal((busy.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 30);
    assert.equal(slowCalls, 1);
    releaseSearch('<ul class="txt-list txt-list-row5"></ul>');
    const firstDone = await firstPromise;
    expectCode(firstDone, '0');

    assert.deepEqual(readdirSync(join(root, 'data/library/books')).sort(), booksBefore);
    assert.equal(existsSync(join(root, 'data/raw-novel')), false);
    assert.equal(existsSync(join(root, '.data')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('下载搜索多源聚合、部分失败与 URL 路由', async () => {
  const root = makeRoot();
  try {
    writeFileSync(join(root, 'data/library/books/multi-book.json'), `${JSON.stringify(baseBook('multi-book'), null, 2)}\n`, 'utf8');
    let currentNow = '2026-12-15T00:00:00Z';
    let alphaMode: 'ok' | 'fail' | 'rate' = 'ok';
    let betaMode: 'ok' | 'fail' | 'rate' = 'ok';
    const calls: string[] = [];
    const candidate = (bookId: string, title: string, author: string): DownloadSearchCandidate => ({
      bookId,
      bookUrl: `https://example.test/book/${bookId}/`,
      title,
      author,
      category: '',
      latestChapter: '',
      updatedAt: '',
    });
    const baseAdapter = (
      id: string,
      label: string,
      cooldownMs: number,
      search: DownloadSourceAdapter['search'],
    ): DownloadSourceAdapter => ({
      id,
      label,
      cleanProfileId: 'generic',
      searchCooldownMs: cooldownMs,
      matchUrl: (url) => url.startsWith(`https://${id}.example/`),
      fetchDocument: async ({ sourceUrl }) => ({ bytes: new TextEncoder().encode('第1章 测试\n正文\n'), fileName: null, sourceUrl }),
      ...(search === undefined ? {} : { search }),
    });
    const alpha = baseAdapter('alpha', '来源甲', 5_000, async () => {
      calls.push('alpha');
      if (alphaMode === 'fail') throw new DownloadAdapterError('unavailable', '来源甲暂时不可用');
      if (alphaMode === 'rate') throw new DownloadAdapterError('rate-limit', '搜索触发限流，请稍后重试', { retryAfterSeconds: 7 });
      return [candidate('1', '临时后台验收', '作者甲'), candidate('2', '另一本', '作者乙')];
    });
    const beta = baseAdapter('beta', '来源乙', 30_000, async () => {
      calls.push('beta');
      if (betaMode === 'fail') throw new DownloadAdapterError('unavailable', '来源乙暂时不可用');
      if (betaMode === 'rate') throw new DownloadAdapterError('rate-limit', '搜索触发限流，请稍后重试', { retryAfterSeconds: 9 });
      return [candidate('1', '临时后台验收', '作者甲'), candidate('3', '第三本', '作者丙')];
    });
    const app = createApp({ root, now: () => currentNow, downloadAdapters: [alpha, beta] });

    const capabilities = dataOf<{ searchable: boolean }>(await jsonCall(app, '/api/download-capabilities'));
    assert.deepEqual(capabilities, { searchable: true });

    const first = await jsonCall(app, '/api/novels/multi-book/download/search', postJson({ query: '临时后台验收' }));
    expectCode(first, '0');
    const firstData = dataOf<{ candidates: Array<Record<string, unknown>>; cooldownSeconds: number; partial: boolean }>(first);
    assert.equal(firstData.partial, false);
    assert.equal(firstData.cooldownSeconds, 5);
    assert.equal(firstData.candidates.length, 4);
    assert.deepEqual(firstData.candidates.map((candidateRow) => candidateRow.key), ['alpha:1', 'beta:1', 'alpha:2', 'beta:3']);
    assert.deepEqual(firstData.candidates.map((candidateRow) => candidateRow.sourceLabel), ['来源甲', '来源乙', '来源甲', '来源乙']);
    assert.equal(firstData.candidates[0]?.titleMatch, true);
    assert.equal(firstData.candidates[1]?.titleMatch, true);
    assert.equal(firstData.candidates[2]?.titleMatch, false);
    assert.deepEqual(calls, ['alpha', 'beta']);

    const allCooling = await jsonCall(app, '/api/novels/multi-book/download/search', postJson({ query: '临时后台验收' }));
    expectCode(allCooling, '1008');
    assert.equal((allCooling.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 5);

    currentNow = '2026-12-15T00:00:05Z';
    const partial = await jsonCall(app, '/api/novels/multi-book/download/search', postJson({ query: '临时后台验收' }));
    expectCode(partial, '0');
    const partialData = dataOf<{ candidates: Array<Record<string, unknown>>; cooldownSeconds: number; partial: boolean }>(partial);
    assert.equal(partialData.partial, true);
    assert.equal(partialData.cooldownSeconds, 5);
    assert.deepEqual(partialData.candidates.map((candidateRow) => candidateRow.key), ['alpha:1', 'alpha:2']);
    assert.deepEqual(calls, ['alpha', 'beta', 'alpha']);

    currentNow = '2026-12-15T00:00:10Z';
    alphaMode = 'fail';
    const failed = await jsonCall(app, '/api/novels/multi-book/download/search', postJson({ query: '临时后台验收' }));
    expectCode(failed, '1007');
    const failedReason = String((failed.body.data as { reason?: string }).reason);
    assert.equal(failedReason, '暂时不可用');
    assert.ok(!/来源甲|来源乙|alpha|beta/iu.test(failedReason));
    assert.deepEqual(calls, ['alpha', 'beta', 'alpha', 'alpha']);
    const failedCooling = await jsonCall(app, '/api/novels/multi-book/download/search', postJson({ query: '临时后台验收' }));
    expectCode(failedCooling, '1008');
    assert.equal((failedCooling.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 5);

    currentNow = '2026-12-15T00:00:15Z';
    alphaMode = 'rate';
    const rateLimited = await jsonCall(app, '/api/novels/multi-book/download/search', postJson({ query: '临时后台验收' }));
    expectCode(rateLimited, '1008');
    assert.equal((rateLimited.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 7);

    currentNow = '2026-12-15T00:00:25Z';
    alphaMode = 'ok';
    betaMode = 'ok';
    const partialAgain = await jsonCall(app, '/api/novels/multi-book/download/search', postJson({ query: '临时后台验收' }));
    expectCode(partialAgain, '0');
    const partialAgainData = dataOf<{ candidates: Array<Record<string, unknown>>; cooldownSeconds: number; partial: boolean }>(partialAgain);
    assert.equal(partialAgainData.partial, true);
    assert.equal(partialAgainData.cooldownSeconds, 5);
    assert.deepEqual(partialAgainData.candidates.map((candidateRow) => candidateRow.key), ['alpha:1', 'alpha:2']);

    const downloaded = await jsonCall(app, '/api/novels/multi-book/download', postJson({ url: 'https://alpha.example/book/1' }));
    expectCode(downloaded, '0');
    assert.equal(dataOf<{ source: string }>(downloaded).source, 'alpha');
    expectCode(await jsonCall(app, '/api/novels/multi-book/download', postJson({ url: 'https://unknown.example/book/1' })), '1001');

    const noSearchApp = createApp({ root, now: () => currentNow, downloadAdapters: [] });
    assert.deepEqual(dataOf<{ searchable: boolean }>(await jsonCall(noSearchApp, '/api/download-capabilities')), { searchable: false });
    expectCode(await jsonCall(noSearchApp, '/api/novels/multi-book/download/search', postJson({ query: 'x' })), '1001');
    expectCode(await jsonCall(noSearchApp, '/api/novels/multi-book/download', postJson({ url: 'https://alpha.example/book/1' })), '1001');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('下载原因展示层脱敏', async () => {
  const root = makeRoot();
  try {
    const book = baseBook('legacy-reason');
    writeFileSync(join(root, 'data/library/books/legacy-reason.json'), `${JSON.stringify(book, null, 2)}\n`, 'utf8');
    const meta = {
      bookId: 'legacy-reason',
      source: 'qishuxia',
      sourceUrl: 'https://www.qishuxia.com/book/1/',
      fetchedAt: '2026-12-15T00:00:00Z',
      sourceFileName: null,
      sourceSha256: null,
      rawFileName: null,
      rawSha256: null,
      clean: null,
      status: 'unqualified',
      reason: '下载失败：qishuxia 书籍页没有找到 TXT 下载链接',
      attempts: [
        {
          at: '2026-12-15T00:00:00Z',
          action: 'download',
          source: 'qishuxia',
          outcome: 'failed',
          status: 'unqualified',
          reason: '下载失败：奇书网 搜索触发限流',
        },
      ],
    };
    mkdirSync(join(root, 'data/raw-novel'), { recursive: true });
    writeFileSync(join(root, 'data/raw-novel/legacy-reason.meta.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
    const app = createApp({ root, now: () => '2026-12-15T00:00:00Z' });
    const books = dataOf<Array<{ id: string; sampleReason: string }>>(await jsonCall(app, '/api/books'));
    const row = books.find((entry) => entry.id === 'legacy-reason');
    assert.ok(row);
    assert.equal(row.sampleReason, '下载失败：书籍页没有找到 TXT 下载链接');
    assert.ok(!/qishuxia|奇书网/iu.test(row.sampleReason));
    const acquisition = dataOf<{ source: string; sourceUrl: string; reason: string; attempts: Array<{ reason: string }> }>(
      await jsonCall(app, '/api/novels/legacy-reason/acquisition'),
    );
    assert.equal(acquisition.source, 'qishuxia');
    assert.equal(acquisition.sourceUrl, 'https://www.qishuxia.com/book/1/');
    assert.equal(acquisition.reason, '下载失败：书籍页没有找到 TXT 下载链接');
    assert.equal(acquisition.attempts[0]?.reason, '下载失败：搜索触发限流');
    const check = await jsonCall(app, '/api/check');
    expectCode(check, '0');
    const checkData = dataOf<Record<string, { ok: boolean; items: Array<{ message: string }> }>>(check);
    const messages = checkData.sampleStatus?.items.map((item) => item.message).join('\n') ?? '';
    assert.ok(messages.includes('sampleStatus=unqualified：下载失败：书籍页没有找到 TXT 下载链接'));
    assert.ok(!/qishuxia|奇书网/iu.test(messages));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('DELETE /books/:id 删除书目并解绑、Markdown 引用阻断', async () => {
  const root = makeRoot();
  try {
    const library = join(root, 'data/library');
    mkdirSync(join(library, 'ranks'), { recursive: true });
    mkdirSync(join(library, 'review'), { recursive: true });
    mkdirSync(join(root, 'data/raw-novel'), { recursive: true });
    mkdirSync(join(root, 'data/preprocess-novel/del-book'), { recursive: true });
    mkdirSync(join(root, '.data/split-policies'), { recursive: true });
    mkdirSync(join(root, '.data/annotation-drafts'), { recursive: true });
    mkdirSync(join(root, '.data/ai-review/del-book'), { recursive: true });
    mkdirSync(join(root, '.data/ai-review/other-book'), { recursive: true });

    const book = baseBook('del-book');
    book.book.platformBookId = '1010868264';
    book.observations = [baseObservation('obs-del', 'goldenFingerFirst', 'assessed')];
    writeFileSync(join(library, 'books/del-book.json'), `${JSON.stringify(book, null, 2)}\n`, 'utf8');
    writeFileSync(join(library, 'books/del-book.md'), '这是一段评述。\n', 'utf8');
    const authorsBefore = readFileSync(join(library, 'authors.json'), 'utf8');
    const record = (over: Partial<RankRecord>): RankRecord => ({
      boardId: 'qidian-monthly-ticket',
      platformBookId: '1010868264',
      bookId: 'del-book',
      platformTitle: '待删除',
      platformAuthorId: '1',
      platformAuthorName: '作者',
      platformCategory: [],
      platformStatus: 'completed',
      periodType: 'month',
      periodKey: '2026-11',
      rank: 1,
      rankBucket: null,
      metricKey: null,
      metricValue: null,
      capturedAt: '2026-12-15T00:00:00Z',
      sourceKind: 'crawl',
      sourceUrl: null,
      ...over,
    });
    const rankPath = join(library, 'ranks/qidian-monthly-ticket-2026-11.json');
    const rankDoc = (records: RankRecord[]): string =>
      `${JSON.stringify({ boardId: 'qidian-monthly-ticket', periodKey: '2026-11', records }, null, 2)}\n`;
    writeFileSync(rankPath, rankDoc([record({}), record({ platformBookId: '999', bookId: null, rank: 2, platformTitle: '其他书' })]), 'utf8');
    const localFiles = [
      join(root, 'data/raw-novel/del-book.source'),
      join(root, 'data/raw-novel/del-book.txt'),
      join(root, 'data/raw-novel/del-book.meta.json'),
      join(root, 'data/preprocess-novel/del-book/01.txt'),
      join(root, '.data/split-policies/del-book.json'),
    ];
    for (const file of localFiles) writeFileSync(file, 'local', 'utf8');
    const delDraftPath = join(root, '.data/annotation-drafts/draft-del.json');
    writeFileSync(delDraftPath, JSON.stringify({ draftId: 'draft-del', bookId: 'del-book' }), 'utf8');
    writeFileSync(join(root, '.data/annotation-drafts/draft-other.json'), JSON.stringify({ draftId: 'draft-other', bookId: 'other-book' }), 'utf8');
    const aiReviewDraftPath = join(root, '.data/ai-review/del-book/draft.json');
    const otherAiReviewPath = join(root, '.data/ai-review/other-book/draft.json');
    writeFileSync(aiReviewDraftPath, JSON.stringify({ bookId: 'del-book' }), 'utf8');
    writeFileSync(otherAiReviewPath, JSON.stringify({ bookId: 'other-book' }), 'utf8');
    writeFileSync(
      join(library, 'review/index.md'),
      '正文引用 {{ book : del-book }} 与 {{obs:obs-del}}\n\n`{{book:del-book}}`\n\n```\n{{book:del-book}}\n```\n',
      'utf8',
    );

    const app = createApp({ root, now: () => '2026-12-18T00:00:00Z' });
    const blocked = await jsonCall(app, '/api/books/del-book', { method: 'DELETE' });
    expectCode(blocked, '1005');
    const refs = (blocked.body.data as { references?: Array<{ path: string; line: number; reference: string }> }).references ?? [];
    assert.equal(refs.length, 2);
    assert.equal(refs[0]?.path, 'data/library/review/index.md');
    assert.equal(refs[0]?.line, 1);
    assert.deepEqual(
      refs.map((item) => item.reference),
      ['{{ book : del-book }}', '{{obs:obs-del}}'],
    );
    assert.equal(existsSync(join(library, 'books/del-book.json')), true);
    assert.equal(existsSync(join(library, 'books/del-book.md')), true);
    for (const file of localFiles) assert.equal(existsSync(file), true, file);
    assert.equal(existsSync(delDraftPath), true);
    assert.equal(existsSync(aiReviewDraftPath), true);
    assert.equal(existsSync(otherAiReviewPath), true);
    const blockedRank = JSON.parse(readFileSync(rankPath, 'utf8')) as { records: RankRecord[] };
    assert.equal(blockedRank.records[0]?.bookId, 'del-book');

    writeFileSync(join(library, 'review/index.md'), '仅代码内引用：\n\n`{{book:del-book}}`\n\n```\n{{obs:obs-del}}\n```\n', 'utf8');
    const deleted = await jsonCall(app, '/api/books/del-book', { method: 'DELETE' });
    expectCode(deleted, '0');
    assert.deepEqual(dataOf(deleted), { bookId: 'del-book', unboundRankRecords: 1, commentaryRemoved: true });
    assert.equal(existsSync(join(library, 'books/del-book.json')), false);
    assert.equal(existsSync(join(library, 'books/del-book.md')), false);
    for (const file of localFiles) assert.equal(existsSync(file), false, file);
    assert.equal(existsSync(delDraftPath), false);
    assert.equal(existsSync(join(root, 'data/preprocess-novel/del-book')), false);
    assert.equal(existsSync(aiReviewDraftPath), false);
    assert.equal(existsSync(join(root, '.data/ai-review/del-book')), false);
    assert.equal(existsSync(otherAiReviewPath), true);
    assert.equal(existsSync(join(root, '.data/annotation-drafts/draft-other.json')), true);
    assert.equal(readFileSync(join(library, 'authors.json'), 'utf8'), authorsBefore);
    const afterRank = JSON.parse(readFileSync(rankPath, 'utf8')) as { records: RankRecord[] };
    assert.equal(afterRank.records[0]?.bookId, null);
    assert.equal(afterRank.records[1]?.bookId, null);
    assert.equal(afterRank.records[0]?.platformBookId, '1010868264');
    const listAfter = dataOf<Array<{ id: string }>>(await jsonCall(app, '/api/books'));
    assert.equal(listAfter.some((item) => item.id === 'del-book'), false);
    const checkAfter = dataOf<Record<string, { items: Array<{ message: string }> }>>(await jsonCall(app, '/api/check'));
    for (const section of Object.values(checkAfter)) {
      assert.equal(section.items.some((item) => item.message.includes('悬空书') || item.message.includes('del-book')), false);
    }
    expectCode(await jsonCall(app, '/api/books/del-book', { method: 'DELETE' }), '1002');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('AI 评审草稿扫描与导入接口', async () => {
  const root = makeRoot();
  try {
    const library = join(root, 'data/library');
    const chapterText = PARAGRAPH.repeat(30);
    const chapterCount = countNonWhitespace(chapterText);
    const chapterSha = sha256Text(chapterText);
    const aiDir = (id: string): string => join(root, '.data/ai-review', id);

    const writeCorpusBook = (id: string): void => {
      const book = baseBook(id);
      book.novelSource = {
        acquiredFrom: 'manual',
        acquiredAt: '2026-12-15',
        rawFileName: `${id}.txt`,
        rawSha256: 'b'.repeat(64),
        encoding: 'utf-8',
        chapterCount: 1,
        totalCharCount: chapterCount,
        sampledChapterCount: 1,
        sampledCharCount: chapterCount,
        droppedLineCount: 0,
        rawCleanRuleVersion: 'raw-clean-v1',
        splitRuleVersion: 'test',
        splitPolicy: { dropLeadingLines: 0, excludedLines: [], manualBoundaries: [] },
        notes: null,
      };
      book.chapters = [
        {
          index: 1,
          title: '第1章 测试',
          charCount: chapterCount,
          charLength: chapterText.length,
          cumulativeCharCount: chapterCount,
          sha256: chapterSha,
          fileName: '01.txt',
          droppedLines: 0,
          metrics: null,
        },
      ];
      writeFileSync(join(library, 'books', `${id}.json`), `${JSON.stringify(book, null, 2)}\n`, 'utf8');
      const corpusDir = join(root, 'data/preprocess-novel', id);
      mkdirSync(corpusDir, { recursive: true });
      writeFileSync(join(corpusDir, '01.txt'), chapterText, 'utf8');
    };

    const absentObservation = {
      dimensionId: 'openingTrigger',
      state: 'absent',
      value: null,
      fromChapter: null,
      fromChar: null,
      fromCumulativeChar: null,
      toChapter: null,
      toChar: null,
      toCumulativeChar: null,
      confidence: 'high',
      annotatedAt: '2026-12-20',
      evidences: [],
    };
    const makeAiDraft = (id: string): Record<string, unknown> => ({
      bookId: id,
      producer: 'webnovel-opening-review/0.1.0',
      createdAt: '2026-12-20T08:00:00Z',
      observations: [
        {
          dimensionId: 'goldenFingerFirst',
          state: 'assessed',
          value: null,
          fromChapter: 1,
          fromChar: 0,
          fromCumulativeChar: 0,
          toChapter: null,
          toChar: null,
          toCumulativeChar: null,
          confidence: 'high',
          annotatedAt: '2026-12-20',
          evidences: [
            {
              quoteText: chapterText.slice(0, 20),
              locatorChapter: 1,
              locatorCharStart: 0,
              locatorCharEnd: 20,
              chapterSha256: chapterSha,
              sourceRef: '《临时后台验收》作者 · 第 1 章',
              quoteKind: 'evidence',
              notes: null,
            },
          ],
        },
        absentObservation,
        absentObservation,
      ],
    });

    const app = createApp({ root, now: () => '2026-12-20T00:00:00Z' });
    const aiGet = (id: string): Promise<JsonCall> => jsonCall(app, `/api/novels/${id}/ai-review`);
    const aiImport = (id: string): Promise<JsonCall> =>
      jsonCall(app, `/api/novels/${id}/ai-review/import`, { method: 'POST' });

    const invalidIds = ['Bad_ID', 'a'.repeat(41), 'AI-BOOK', '../x', '../../data'];
    for (const invalidId of invalidIds) {
      const encoded = encodeURIComponent(invalidId);
      expectCode(await jsonCall(app, `/api/novels/${encoded}/ai-review`), '1001');
      expectCode(await jsonCall(app, `/api/novels/${encoded}/ai-review/import`, { method: 'POST' }), '1001');
    }
    expectCode(await jsonCall(app, '/api/novels/..%2F..%2Fdata/ai-review'), '1001');
    expectCode(await jsonCall(app, '/api/novels/..%2F..%2Fdata/ai-review/import', { method: 'POST' }), '1001');
    assert.equal(existsSync(join(root, '.data/ai-review')), false);
    assert.equal(existsSync(join(root, '.data/annotation-drafts')), false);

    const missingSummary = await aiGet('ai-book');
    expectCode(missingSummary, '0');
    assert.deepEqual(dataOf(missingSummary), {
      available: false,
      unreadable: false,
      createdAt: null,
      itemCount: 0,
      dimensionCount: 0,
      hasReport: false,
    });
    assert.equal(JSON.stringify(missingSummary.body).includes(root), false);

    const missingDraftImport = await aiImport('ai-book');
    expectCode(missingDraftImport, '1002');
    assert.deepEqual(missingDraftImport.body.data, { message: '未找到可导入的草稿或书目' });
    assertNoSensitivePayload(missingDraftImport.body, root);

    writeCorpusBook('ai-book');
    mkdirSync(aiDir('ai-book'), { recursive: true });
    const draftPath = join(aiDir('ai-book'), 'draft.json');
    const reportPath = join(aiDir('ai-book'), 'report.md');

    writeFileSync(draftPath, '{bad', 'utf8');
    const unreadableSummary = await aiGet('ai-book');
    expectCode(unreadableSummary, '0');
    assert.deepEqual(dataOf(unreadableSummary), {
      available: false,
      unreadable: true,
      createdAt: null,
      itemCount: 0,
      dimensionCount: 0,
      hasReport: false,
    });
    const unreadableImport = await aiImport('ai-book');
    expectCode(unreadableImport, '1004');
    const unreadableText = JSON.stringify(unreadableImport.body);
    assert.equal(unreadableText.includes(root), false);
    assert.equal(unreadableText.includes('draft.json'), false);
    assertNoSensitivePayload(unreadableImport.body, root);

    writeFileSync(draftPath, '[]', 'utf8');
    assert.equal(dataOf<{ unreadable: boolean }>(await aiGet('ai-book')).unreadable, true);
    expectCode(await aiImport('ai-book'), '1004');

    mkdirSync(aiDir('ai-partial'), { recursive: true });
    writeFileSync(join(aiDir('ai-partial'), 'draft.json'), '{}', 'utf8');
    assert.deepEqual(dataOf(await aiGet('ai-partial')), {
      available: true,
      unreadable: false,
      createdAt: null,
      itemCount: 0,
      dimensionCount: 0,
      hasReport: false,
    });

    const bookPath = join(library, 'books/ai-book.json');
    const bookBefore = readFileSync(bookPath, 'utf8');
    writeFileSync(draftPath, JSON.stringify({ ...makeAiDraft('ai-book'), extraField: true }), 'utf8');
    const unknownFieldImport = await aiImport('ai-book');
    expectCode(unknownFieldImport, '1004');
    assert.ok(JSON.stringify(unknownFieldImport.body.data).includes('未知字段'));
    assertNoSensitivePayload(unknownFieldImport.body, root);
    assert.equal(readFileSync(bookPath, 'utf8'), bookBefore);

    writeFileSync(draftPath, JSON.stringify({ ...makeAiDraft('ai-book'), bookId: 'other-book' }), 'utf8');
    const bookMismatchImport = await aiImport('ai-book');
    expectCode(bookMismatchImport, '1004');
    assertNoSensitivePayload(bookMismatchImport.body, root);
    assert.equal(JSON.stringify(bookMismatchImport.body).includes('当前书目'), true);
    assert.equal(readFileSync(bookPath, 'utf8'), bookBefore);

    writeFileSync(join(library, 'books/ai-schema.json'), '{"book":{}}', 'utf8');
    mkdirSync(aiDir('ai-schema'), { recursive: true });
    writeFileSync(join(aiDir('ai-schema'), 'draft.json'), JSON.stringify(makeAiDraft('ai-schema')), 'utf8');
    const schemaImport = await aiImport('ai-schema');
    expectCode(schemaImport, '1004');
    assertNoSensitivePayload(schemaImport.body, root);
    const schemaData = schemaImport.body.data as { message: string; issues: Array<{ path: string; message: string }> };
    assert.equal(schemaData.message, 'AI 评审草稿未通过检查');
    assert.ok(schemaData.issues.length > 0);
    for (const issue of schemaData.issues) {
      assert.equal(issue.path.includes(root), false);
      assert.equal(issue.path.includes('\\'), false);
      assert.equal(issue.path.includes('/'), false);
      assert.equal(issue.message.includes('校验'), false);
    }

    mkdirSync(aiDir('ghost-book'), { recursive: true });
    writeFileSync(join(aiDir('ghost-book'), 'draft.json'), JSON.stringify(makeAiDraft('ghost-book')), 'utf8');
    const ghostImport = await aiImport('ghost-book');
    expectCode(ghostImport, '1002');
    assert.deepEqual(ghostImport.body.data, { message: '未找到可导入的草稿或书目' });
    assertNoSensitivePayload(ghostImport.body, root);

    writeCorpusBook('ai-nocorpus');
    rmSync(join(root, 'data/preprocess-novel/ai-nocorpus'), { recursive: true, force: true });
    mkdirSync(aiDir('ai-nocorpus'), { recursive: true });
    writeFileSync(join(aiDir('ai-nocorpus'), 'draft.json'), JSON.stringify(makeAiDraft('ai-nocorpus')), 'utf8');
    const missingCorpusImport = await aiImport('ai-nocorpus');
    expectCode(missingCorpusImport, '1003');
    assert.deepEqual(missingCorpusImport.body.data, { message: '该书切章样本缺失或与当前数据不一致，请先完成切章。' });
    assertNoSensitivePayload(missingCorpusImport.body, root);

    writeCorpusBook('ai-stale');
    writeFileSync(join(root, 'data/preprocess-novel/ai-stale/01.txt'), `${chapterText}改动`, 'utf8');
    mkdirSync(aiDir('ai-stale'), { recursive: true });
    writeFileSync(join(aiDir('ai-stale'), 'draft.json'), JSON.stringify(makeAiDraft('ai-stale')), 'utf8');
    const staleImport = await aiImport('ai-stale');
    expectCode(staleImport, '1003');
    assert.deepEqual(staleImport.body.data, { message: '该书切章样本缺失或与当前数据不一致，请先完成切章。' });
    assertNoSensitivePayload(staleImport.body, root);

    writeFileSync(draftPath, JSON.stringify(makeAiDraft('ai-book')), 'utf8');
    writeFileSync(reportPath, '# 评审报告\n', 'utf8');
    const availableSummary = await aiGet('ai-book');
    expectCode(availableSummary, '0');
    assert.deepEqual(dataOf(availableSummary), {
      available: true,
      unreadable: false,
      createdAt: '2026-12-20T08:00:00Z',
      itemCount: 3,
      dimensionCount: 2,
      hasReport: true,
    });
    const summaryText = JSON.stringify(availableSummary.body);
    assert.equal(summaryText.includes(root), false);
    assert.equal(summaryText.includes('draft.json'), false);
    assert.equal(summaryText.includes('report.md'), false);
    assert.equal(summaryText.includes('.data'), false);

    const imported = await aiImport('ai-book');
    expectCode(imported, '0');
    const importData = dataOf<{ draftId: string; status: string; itemCount: number; warnings: string[] }>(imported);
    assert.equal(importData.status, 'pending');
    assert.equal(importData.itemCount, 3);
    assert.ok(importData.draftId.startsWith('draft-ai-book-'));
    assert.ok(existsSync(join(root, '.data/annotation-drafts', `${importData.draftId}.json`)));
    assert.equal(readFileSync(bookPath, 'utf8'), bookBefore);
    const queued = dataOf<Array<{ draftId: string }>>(await jsonCall(app, '/api/novels/ai-book/annotation-drafts'));
    assert.ok(queued.some((draft) => draft.draftId === importData.draftId));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('草稿审核页提供 AI 评审草稿扫描与导入入口', () => {
  const draftsPage = readFileSync(join(repoRoot, 'apps/admin/src/web/pages/DraftsPage.tsx'), 'utf8');
  const queuePane = readFileSync(join(repoRoot, 'apps/admin/src/web/components/annotate/DraftQueuePane.tsx'), 'utf8');
  const apiSource = readFileSync(join(repoRoot, 'apps/admin/src/web/api.ts'), 'utf8');
  for (const label of ['扫描 AI 草稿', '导入待审核', '刷新队列', '发现 AI 评审草稿', '未发现 AI 评审草稿', '未知时间']) {
    assert.ok(queuePane.includes(label), label);
  }
  assert.ok(draftsPage.includes('getAiReview'));
  assert.ok(draftsPage.includes('importAiReview'));
  assert.ok(draftsPage.includes('createDraftsWorkflow'));
  assert.ok(queuePane.includes('aiReviewViewState'));
  assert.ok(queuePane.includes('aiReviewImportErrorText'));
  assert.ok(apiSource.includes('export type AiReviewSummary'));
  assert.ok(apiSource.includes('/ai-review/import'));
  for (const source of [draftsPage, queuePane]) {
    assert.equal(source.includes('事实源'), false);
    assert.equal(source.includes('校验'), false);
  }
});

test('PUT /books 自动绑定、换键清理与失败重试', async () => {
  const root = makeRoot();
  try {
    const library = join(root, 'data/library');
    mkdirSync(join(library, 'ranks'), { recursive: true });
    const makeBook = (id: string, platformBookId: string, title = '绑定测试'): BookFile => {
      const file = baseBook(id);
      file.book.platformBookId = platformBookId;
      file.book.title = title;
      return file;
    };
    const writeBook = (id: string, platformBookId: string, title = '绑定测试'): void => {
      writeFileSync(join(library, 'books', `${id}.json`), `${JSON.stringify(makeBook(id, platformBookId, title), null, 2)}\n`, 'utf8');
    };
    writeBook('bind-book', '1050460263');
    writeBook('dup-a', '777');
    writeBook('dup-b', '777');
    const rankPath = join(library, 'ranks/qidian-monthly-ticket-2026-11.json');
    const record = (over: Partial<RankRecord> & Pick<RankRecord, 'platformBookId' | 'rank'>): RankRecord => ({
      boardId: 'qidian-monthly-ticket',
      bookId: null,
      platformTitle: `书-${over.platformBookId}`,
      platformAuthorId: null,
      platformAuthorName: '作者',
      platformCategory: [],
      platformStatus: 'serializing',
      periodType: 'month',
      periodKey: '2026-11',
      rankBucket: null,
      metricKey: null,
      metricValue: null,
      capturedAt: '2026-12-14T00:00:00Z',
      sourceKind: 'crawl',
      sourceUrl: null,
      ...over,
    });
    const writeRank = (records: RankRecord[]): void => {
      writeFileSync(
        rankPath,
        `${JSON.stringify({ boardId: 'qidian-monthly-ticket', periodKey: '2026-11', snapshotDate: null, records }, null, 2)}\n`,
        'utf8',
      );
    };
    const readRank = (): RankRecord[] => (JSON.parse(readFileSync(rankPath, 'utf8')) as { records: RankRecord[] }).records;
    writeRank([
      record({ platformBookId: '1050460263', rank: 1 }),
      record({ platformBookId: '999', rank: 2 }),
      record({ platformBookId: '888', bookId: 'other-owner', rank: 3 }),
      record({ platformBookId: '777', rank: 4 }),
    ]);
    const app = createApp({ root, now: () => '2026-12-15T00:00:00Z' });
    const firstBook = makeBook('bind-book', '1050460263');
    const first = await jsonCall(app, '/api/books/bind-book', putJson(firstBook));
    const firstData = dataOf<{ boundRankRecords: number; unboundRankRecords: number }>(first);
    assert.equal(firstData.boundRankRecords, 1);
    assert.equal(firstData.unboundRankRecords, 0);
    const afterFirst = readRank();
    assert.equal(afterFirst.find((item) => item.platformBookId === '1050460263')?.bookId, 'bind-book');
    assert.equal(afterFirst.find((item) => item.platformBookId === '999')?.bookId, null);
    assert.equal(afterFirst.find((item) => item.platformBookId === '888')?.bookId, 'other-owner');
    assert.equal(afterFirst.find((item) => item.platformBookId === '777')?.bookId, null);

    writeRank([
      record({ platformBookId: '1050460263', bookId: 'bind-book', rank: 1 }),
      record({ platformBookId: '1050460264', rank: 2 }),
    ]);
    const changedBook = makeBook('bind-book', '1050460264', '改名');
    let failBookWrite = true;
    const failApp = createApp({
      root,
      now: () => '2026-12-15T00:00:00Z',
      writeFile: (path, content) => {
        if (failBookWrite && path.endsWith('bind-book.json')) {
          failBookWrite = false;
          throw new Error('disk full');
        }
        writeFileSync(path, content, 'utf8');
      },
    });
    const failed = await jsonCall(failApp, '/api/books/bind-book', putJson(changedBook));
    expectCode(failed, '1006');
    const bookAfterFail = JSON.parse(readFileSync(join(library, 'books/bind-book.json'), 'utf8')) as BookFile;
    assert.equal(bookAfterFail.book.platformBookId, '1050460263');
    assert.equal(bookAfterFail.book.title, '绑定测试');
    const rankAfterFail = readRank();
    assert.equal(rankAfterFail.find((item) => item.platformBookId === '1050460263')?.bookId, null);
    assert.equal(rankAfterFail.find((item) => item.platformBookId === '1050460264')?.bookId, 'bind-book');

    const retried = await jsonCall(failApp, '/api/books/bind-book', putJson(changedBook));
    const retryData = dataOf<{ boundRankRecords: number; unboundRankRecords: number }>(retried);
    assert.equal(retryData.boundRankRecords, 0);
    assert.equal(retryData.unboundRankRecords, 0);
    const bookAfterRetry = JSON.parse(readFileSync(join(library, 'books/bind-book.json'), 'utf8')) as BookFile;
    assert.equal(bookAfterRetry.book.platformBookId, '1050460264');
    assert.equal(bookAfterRetry.book.title, '改名');

    writeFileSync(rankPath, '{', 'utf8');
    const badRank = await jsonCall(app, '/api/books/bind-book', putJson(makeBook('bind-book', '1050460264', '不应写入')));
    expectCode(badRank, '1004');
    const bookAfterBad = JSON.parse(readFileSync(join(library, 'books/bind-book.json'), 'utf8')) as BookFile;
    assert.equal(bookAfterBad.book.title, '改名');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('榜单多周期查询与手动录入 API', async () => {
  const root = makeRoot();
  try {
    const library = join(root, 'data/library');
    const ranksDir = join(library, 'ranks');
    mkdirSync(ranksDir, { recursive: true });
    const platformsPath = join(library, 'platforms.json');
    const platforms = JSON.parse(readFileSync(platformsPath, 'utf8')) as { boards: Array<Record<string, unknown>> };
    platforms.boards.push({
      id: 'qidian-week-test',
      platformId: 'qidian',
      name: '周榜测试',
      boardKind: 'update',
      genderChannel: 'both',
      periodType: 'week',
      categoryScope: 'all',
      sourceUrlTemplate: null,
      notes: null,
    });
    platforms.boards.push({
      id: 'qidian-day-test',
      platformId: 'qidian',
      name: '日榜测试',
      boardKind: 'sales',
      genderChannel: 'both',
      periodType: 'day',
      categoryScope: 'all',
      sourceUrlTemplate: null,
      notes: null,
    });
    writeFileSync(platformsPath, `${JSON.stringify(platforms, null, 2)}\n`, 'utf8');

    const rec = (over: Partial<RankRecord> & Pick<RankRecord, 'boardId'>): RankRecord => ({
      platformBookId: 'P1',
      bookId: null,
      platformTitle: '示例快照书',
      platformAuthorId: null,
      platformAuthorName: '作者',
      platformCategory: [],
      platformStatus: 'serializing',
      periodType: 'month',
      periodKey: '2026-11',
      rank: 1,
      rankBucket: null,
      metricKey: null,
      metricValue: null,
      capturedAt: '2026-12-14T00:00:00Z',
      sourceKind: 'crawl',
      sourceUrl: null,
      ...over,
    });
    const writeSnapshot = (input: {
      boardId: string;
      periodKey: string | null;
      snapshotDate: string | null;
      records: RankRecord[];
    }): void => {
      const key = input.periodKey ?? input.snapshotDate ?? '';
      writeFileSync(
        join(ranksDir, `${input.boardId}-${key}.json`),
        `${JSON.stringify({ boardId: input.boardId, periodKey: input.periodKey, snapshotDate: input.snapshotDate, records: input.records }, null, 2)}\n`,
        'utf8',
      );
    };
    writeSnapshot({ boardId: 'qidian-week-test', periodKey: '2026-W50', snapshotDate: null, records: [rec({ boardId: 'qidian-week-test', platformBookId: 'W1', periodType: 'week', periodKey: '2026-W50', platformTitle: '周榜书' })] });
    writeSnapshot({ boardId: 'qidian-day-test', periodKey: '2026-12-14', snapshotDate: null, records: [rec({ boardId: 'qidian-day-test', platformBookId: 'D1', periodType: 'day', periodKey: '2026-12-14', platformTitle: '日榜书' })] });
    writeSnapshot({ boardId: 'fanqie-reading', periodKey: null, snapshotDate: '2026-12-15', records: [rec({ boardId: 'fanqie-reading', platformBookId: 'R1', periodType: 'unknown', periodKey: null, platformTitle: '滚动书' })] });
    writeSnapshot({
      boardId: 'qidian-monthly-ticket',
      periodKey: '2026-11',
      snapshotDate: null,
      records: [rec({ boardId: 'qidian-monthly-ticket', platformBookId: 'C1', platformTitle: '采集书', rank: 1 })],
    });
    const bindBook = baseBook('bind-manual');
    bindBook.book.platformBookId = 'M1';
    writeFileSync(join(library, 'books/bind-manual.json'), `${JSON.stringify(bindBook, null, 2)}\n`, 'utf8');

    const now = '2026-12-15T00:00:00Z';
    const app = createApp({ root, now: () => now });
    const week = dataOf<{ periodKey: string | null; snapshotDate: string | null; periods: string[]; records: Array<{ snapshotDate: string | null }> }>(
      await jsonCall(app, '/api/ranks?board=qidian-week-test'),
    );
    assert.equal(week.periodKey, '2026-W50');
    assert.equal(week.snapshotDate, null);
    assert.deepEqual(week.periods, ['2026-W50']);
    assert.equal(week.records[0]?.snapshotDate, null);
    expectCode(await jsonCall(app, '/api/ranks?board=qidian-week-test&period=2026-W51'), '1001');
    expectCode(await jsonCall(app, '/api/ranks?board=qidian-week-test&period=2025-W53'), '1001');
    expectCode(await jsonCall(app, '/api/ranks?board=qidian-week-test&period=2026-W54'), '1001');
    expectCode(await jsonCall(app, '/api/ranks?board=qidian-week-test&period=2026-11'), '1001');

    const day = dataOf<{ periodKey: string | null; periods: string[] }>(await jsonCall(app, '/api/ranks?board=qidian-day-test'));
    assert.equal(day.periodKey, '2026-12-14');
    expectCode(await jsonCall(app, '/api/ranks?board=qidian-day-test&period=2026-12-15'), '1001');
    expectCode(await jsonCall(app, '/api/ranks?board=qidian-day-test&period=2026-02-30'), '1001');

    const rolling = dataOf<{ periodKey: string | null; snapshotDate: string | null; periods: string[]; records: Array<{ snapshotDate: string | null; periodKey: string | null }> }>(
      await jsonCall(app, '/api/ranks?board=fanqie-reading'),
    );
    assert.equal(rolling.periodKey, null);
    assert.equal(rolling.snapshotDate, '2026-12-15');
    assert.deepEqual(rolling.periods, ['2026-12-15']);
    assert.equal(rolling.records[0]?.periodKey, null);
    assert.equal(rolling.records[0]?.snapshotDate, '2026-12-15');
    expectCode(await jsonCall(app, '/api/ranks?board=fanqie-reading&period=2026-12-15'), '1001');
    const nextDayApp = createApp({ root, now: () => '2026-12-16T00:00:00Z' });
    const nextDay = dataOf<{ periodKey: string | null; snapshotDate: string | null; records: unknown[] }>(
      await jsonCall(nextDayApp, '/api/ranks?board=fanqie-reading'),
    );
    assert.equal(nextDay.periodKey, null);
    assert.equal(nextDay.snapshotDate, '2026-12-16');
    assert.equal(nextDay.records.length, 0);

    const history = dataOf<{ books: Array<{ records: Array<{ snapshotDate: string | null; periodKey: string | null }> }> }>(
      await jsonCall(app, '/api/ranks/history?q=' + encodeURIComponent('滚动书')),
    );
    assert.equal(history.books[0]?.records[0]?.periodKey, null);
    assert.equal(history.books[0]?.records[0]?.snapshotDate, '2026-12-15');

    const manualRecords = [
      {
        rank: 1,
        rankBucket: null,
        platformBookId: 'M1',
        platformTitle: '手动书',
        platformAuthorId: '',
        platformAuthorName: '作者甲',
        platformCategory: ['玄幻'],
        platformStatus: 'serializing',
      },
      {
        rank: null,
        rankBucket: 'top10',
        platformBookId: 'M2',
        platformTitle: '仅上榜',
        platformStatus: 'unknown',
      },
    ];
    const saved = dataOf<{ boardId: string; periodKey: string | null; snapshotDate: string | null; manualRecordCount: number; boundCount: number }>(
      await jsonCall(app, '/api/ranks/manual', { ...putJson({ boardId: 'qidian-monthly-ticket', period: '2026-11', records: manualRecords }), method: 'PUT' }),
    );
    assert.deepEqual(saved, { boardId: 'qidian-monthly-ticket', periodKey: '2026-11', snapshotDate: null, manualRecordCount: 2, boundCount: 1 });
    const rankPath = join(ranksDir, 'qidian-monthly-ticket-2026-11.json');
    const afterManualContent = readFileSync(rankPath, 'utf8');
    const afterManual = JSON.parse(afterManualContent) as { records: RankRecord[] };
    assert.equal(afterManual.records.find((record) => record.platformBookId === 'C1')?.sourceKind, 'crawl');
    assert.equal(afterManual.records.find((record) => record.platformBookId === 'M1')?.bookId, 'bind-manual');
    assert.equal(afterManual.records.find((record) => record.platformBookId === 'M1')?.sourceKind, 'manual');
    assert.equal(afterManual.records.find((record) => record.platformBookId === 'M2')?.bookId, null);
    assert.equal(new Set(afterManual.records.filter((record) => record.sourceKind === 'manual').map((record) => record.capturedAt)).size, 1);
    const savedAgain = dataOf<{ manualRecordCount: number; boundCount: number }>(
      await jsonCall(
        createApp({ root, now: () => '2026-12-15T01:00:00Z' }),
        '/api/ranks/manual',
        { ...putJson({ boardId: 'qidian-monthly-ticket', period: '2026-11', records: manualRecords }), method: 'PUT' },
      ),
    );
    assert.equal(savedAgain.boundCount, 0);
    assert.equal(readFileSync(rankPath, 'utf8'), afterManualContent);

    const cleared = dataOf<{ manualRecordCount: number }>(
      await jsonCall(app, '/api/ranks/manual', { ...putJson({ boardId: 'qidian-monthly-ticket', period: '2026-11', records: [] }), method: 'PUT' }),
    );
    assert.equal(cleared.manualRecordCount, 0);
    const afterClear = JSON.parse(readFileSync(rankPath, 'utf8')) as { records: RankRecord[] };
    assert.equal(afterClear.records.length, 1);
    assert.equal(afterClear.records[0]?.platformBookId, 'C1');

    const rollingSaved = dataOf<{ periodKey: string | null; snapshotDate: string | null; manualRecordCount: number }>(
      await jsonCall(app, '/api/ranks/manual', {
        ...putJson({
          boardId: 'fanqie-reading',
          records: [{ rank: 2, platformBookId: 'R2', platformTitle: '滚动手动', platformStatus: 'completed' }],
        }),
        method: 'PUT',
      }),
    );
    assert.deepEqual(
      { periodKey: rollingSaved.periodKey, snapshotDate: rollingSaved.snapshotDate, manualRecordCount: rollingSaved.manualRecordCount },
      { periodKey: null, snapshotDate: '2026-12-15', manualRecordCount: 1 },
    );
    expectCode(
      await jsonCall(app, '/api/ranks/manual', {
        ...putJson({ boardId: 'fanqie-reading', period: '2026-12-15', records: [] }),
        method: 'PUT',
      }),
      '1001',
    );

    const salesPath = join(ranksDir, 'faloo-monthly-clicks-2026-11.json');
    const salesSaved = dataOf<{ manualRecordCount: number }>(
      await jsonCall(app, '/api/ranks/manual', {
        ...putJson({
          boardId: 'faloo-monthly-clicks',
          period: '2026-11',
          records: [{ rank: 1, platformBookId: 'F1', platformTitle: '飞卢手动', platformStatus: 'serializing' }],
        }),
        method: 'PUT',
      }),
    );
    assert.equal(salesSaved.manualRecordCount, 1);
    assert.equal(existsSync(salesPath), true);
    await jsonCall(app, '/api/ranks/manual', {
      ...putJson({ boardId: 'faloo-monthly-clicks', period: '2026-11', records: [] }),
      method: 'PUT',
    });
    assert.equal(existsSync(salesPath), false);

    expectCode(await jsonCall(app, '/api/ranks/manual', { ...putJson({ boardId: 'nope', period: '2026-11', records: [] }), method: 'PUT' }), '1001');
    expectCode(await jsonCall(app, '/api/ranks/manual', { ...putJson({ boardId: 'qidian-monthly-ticket', period: '2026-12', records: [] }), method: 'PUT' }), '1001');
    expectCode(await jsonCall(app, '/api/ranks/manual', { ...putJson({ boardId: 'qidian-monthly-ticket', period: '2026-13', records: [] }), method: 'PUT' }), '1001');
    expectCode(
      await jsonCall(app, '/api/ranks/manual', {
        ...putJson({ boardId: 'qidian-monthly-ticket', period: '2026-11', records: [manualRecords[0], { ...manualRecords[0], rank: 2 }] }),
        method: 'PUT',
      }),
      '1004',
    );
    expectCode(
      await jsonCall(app, '/api/ranks/manual', {
        ...putJson({ boardId: 'qidian-monthly-ticket', period: '2026-11', records: [manualRecords[0], { ...manualRecords[1], rank: 1 }] }),
        method: 'PUT',
      }),
      '1004',
    );
    expectCode(
      await jsonCall(app, '/api/ranks/manual', {
        ...putJson({
          boardId: 'qidian-monthly-ticket',
          period: '2026-11',
          records: [{ rank: 1, rankBucket: 'top10', platformBookId: 'X1', platformStatus: 'serializing' }],
        }),
        method: 'PUT',
      }),
      '1004',
    );
    expectCode(
      await jsonCall(app, '/api/ranks/manual', {
        ...putJson({
          boardId: 'qidian-monthly-ticket',
          period: '2026-11',
          records: [{ rank: 1, platformBookId: 'X2', platformStatus: 'bad' }],
        }),
        method: 'PUT',
      }),
      '1004',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('后台服务只绑定 127.0.0.1', () => {
  const source = readFileSync(join(repoRoot, 'apps/admin/src/server/index.ts'), 'utf8');
  assert.ok(source.includes("const HOST = '127.0.0.1'"));
  assert.ok(source.includes('server.listen(port, HOST'));
  assert.equal(source.includes('0.0.0.0'), false);
});
