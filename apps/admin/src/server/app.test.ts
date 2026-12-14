import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { BookFile } from '@webnovel/schema';
import { createApp } from './app.ts';
import type { Envelope } from './io.ts';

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

    const noAcquisition = await jsonCall(app, '/api/novels/test-book/acquisition');
    expectCode(noAcquisition, '1003');
    assert.ok((noAcquisition.body.data as { hint?: string }).hint);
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
    const uploadData = dataOf<{ path: string; byteLength: number; sha256: string; encoding: string; detectedBy: string }>(upload);
    assert.equal(uploadData.byteLength, Buffer.byteLength(rawText, 'utf8'));
    assert.equal(uploadData.encoding, 'utf-8');
    assert.ok(uploadData.path.endsWith(join('raw-novel', 'test-book.txt')));

    const uploadAgainForm = new FormData();
    uploadAgainForm.set('file', new File([rawText], 'test-book.txt', { type: 'text/plain' }));
    const uploadConflict = await jsonCall(app, '/api/novels/test-book/raw', { method: 'POST', body: uploadAgainForm });
    expectCode(uploadConflict, '1006');
    const uploadOverwriteForm = new FormData();
    uploadOverwriteForm.set('file', new File([rawText], 'test-book.txt', { type: 'text/plain' }));
    const uploadOverwrite = await jsonCall(app, '/api/novels/test-book/raw?overwrite=true', { method: 'POST', body: uploadOverwriteForm });
    expectCode(uploadOverwrite, '0');

    const badNameForm = new FormData();
    badNameForm.set('file', new File([rawText], 'other.txt', { type: 'text/plain' }));
    const badName = await jsonCall(app, '/api/novels/test-book/raw?overwrite=true', { method: 'POST', body: badNameForm });
    expectCode(badName, '1004');

    const manualFile = join(root, 'manual-source.txt');
    writeFileSync(manualFile, rawText, 'utf8');
    const manualDownload = await jsonCall(app, '/api/novels/test-book/download', postJson({ source: 'manual', file: manualFile }));
    expectCode(manualDownload, '0');
    const manualMeta = dataOf<{ status: string; source: string; reason: string }>(manualDownload);
    assert.equal(manualMeta.status, 'unqualified');
    assert.equal(manualMeta.source, 'manual');

    const acquisition = await jsonCall(app, '/api/novels/test-book/acquisition');
    expectCode(acquisition, '0');
    const acquiredMeta = dataOf<{ status: string; attempts: unknown[] }>(acquisition);
    assert.equal(acquiredMeta.status, 'unqualified');
    assert.ok(acquiredMeta.attempts.length >= 2);

    const rawBeforeFail = readFileSync(join(root, 'data/raw-novel/test-book.txt'), 'utf8');
    const rateLimited = await jsonCall(app, '/api/novels/test-book/download', postJson({ source: 'qidian', url: 'https://www.qidian.com/book/1050460263/' }));
    expectCode(rateLimited, '1008');
    assert.equal((rateLimited.body.data as { retryAfterSeconds?: number }).retryAfterSeconds, 60);
    fetchError = 'network down';
    const unavailable = await jsonCall(app, '/api/novels/test-book/download', postJson({ source: 'qidian', url: 'https://www.qidian.com/book/1050460263/' }));
    expectCode(unavailable, '1007');
    assert.equal(readFileSync(join(root, 'data/raw-novel/test-book.txt'), 'utf8'), rawBeforeFail);
    const badSource = await jsonCall(app, '/api/novels/test-book/download', postJson({ source: 'unknown' }));
    expectCode(badSource, '1001');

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
    assert.ok((missesCorpus.body.data as { hint?: string }).hint?.includes('pnpm data:split --book nocorpus'));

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

test('后台服务只绑定 127.0.0.1', () => {
  const source = readFileSync(join(repoRoot, 'apps/admin/src/server/index.ts'), 'utf8');
  assert.ok(source.includes("const HOST = '127.0.0.1'"));
  assert.ok(source.includes('server.listen(port, HOST'));
  assert.equal(source.includes('0.0.0.0'), false);
});
