import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, type AiReviewSummary, type DraftImportResult, type DraftSummary } from './api.ts';
import { aiReviewImportErrorText, aiReviewViewState, createDraftsWorkflow } from './ai-review.ts';

const summary = (over: Partial<AiReviewSummary> = {}): AiReviewSummary => ({
  available: false,
  unreadable: false,
  createdAt: null,
  itemCount: 0,
  dimensionCount: 0,
  hasReport: false,
  ...over,
});

const draft = (draftId: string): DraftSummary => ({
  draftId,
  fileName: `${draftId}.json`,
  createdAt: '2026-12-20T08:00:00Z',
  producer: 'ai',
  status: 'pending',
  itemCount: 1,
  warnings: [],
});

const importResult: DraftImportResult = {
  draftId: 'draft-ai-book-1',
  status: 'pending',
  itemCount: 3,
  warnings: [],
};

test('AI 评审视图三态：available/unreadable/empty', () => {
  assert.equal(aiReviewViewState(summary({ available: true })), 'available');
  assert.equal(aiReviewViewState(summary({ available: false, unreadable: true })), 'unreadable');
  assert.equal(aiReviewViewState(summary({ available: false, unreadable: false })), 'empty');
  assert.equal(aiReviewViewState(null), 'empty');
});

test('AI 评审导入错误文案：按 code 映射且不含路径与程序术语', () => {
  assert.deepEqual(aiReviewImportErrorText(null), []);
  assert.deepEqual(aiReviewImportErrorText(new ApiError('1001', '参数格式错误', { message: 'bookId 非法' })), ['输入有误']);
  assert.deepEqual(
    aiReviewImportErrorText(new ApiError('1002', '未找到可导入的草稿或书目', { message: '未找到可导入的草稿或书目' })),
    ['未找到可导入的草稿或书目'],
  );
  assert.deepEqual(
    aiReviewImportErrorText(new ApiError('1003', '语料缺失', { message: '该书切章样本缺失' })),
    ['该书切章样本缺失或与当前数据不一致，请先完成切章。'],
  );

  const draftError = new ApiError('1004', '校验失败', {
    message: 'AI 评审草稿未通过检查',
    issues: [
      { path: 'observations[3].dimensionId', message: '未知维度：notARealDimension' },
      { path: 'C:\\project\\.data\\ai-review\\ai-book\\draft.json', message: '读取失败 --book 事实源 校验 C:\\project\\x.json' },
      { message: '草稿 bookId=other 与 --book=ai-book 不一致 JSON' },
    ],
  });
  const text = aiReviewImportErrorText(draftError);
  assert.equal(text[0], '草稿内容未通过检查，请根据提示修改后重试。');
  assert.ok(text.some((line) => line.includes('observations[3].dimensionId：未知维度：notARealDimension')));
  const joined = text.join('\n');
  for (const forbidden of ['校验', '事实源', '--book', 'JSON', 'CLI', 'pnpm', '.json', 'C:', 'project', 'draft.json']) {
    assert.equal(joined.includes(forbidden), false, forbidden);
  }

  const duckTyped = aiReviewImportErrorText({
    code: '1004',
    message: '校验失败',
    data: { issues: [{ path: 'observations[0].value', message: 'value 不合法' }] },
  });
  assert.deepEqual(duckTyped, ['草稿内容未通过检查，请根据提示修改后重试。', 'observations[0].value：value 不合法']);

  assert.deepEqual(aiReviewImportErrorText(new Error('boom')), ['导入失败，请稍后重试。']);
});

test('草稿工作流：load 同时读取队列与 AI 摘要', async () => {
  const calls: string[] = [];
  const workflow = createDraftsWorkflow({
    getDrafts: async (id) => {
      calls.push(`drafts:${id}`);
      return [draft('draft-1')];
    },
    getAiReview: async (id) => {
      calls.push(`ai:${id}`);
      return summary({ available: true, itemCount: 2 });
    },
    importAiReview: async (id) => {
      calls.push(`import:${id}`);
      return importResult;
    },
  });

  const outcome = await workflow.load('ai-book');
  assert.deepEqual(calls.sort(), ['ai:ai-book', 'drafts:ai-book']);
  assert.equal(calls.includes('import:ai-book'), false);
  assert.equal(outcome.drafts.length, 1);
  assert.equal(outcome.draftsError, null);
  assert.equal(outcome.aiReview?.available, true);
  assert.equal(outcome.aiReviewError, null);
});

test('草稿工作流：load 单个失败不影响另一个结果', async () => {
  const failure = new ApiError('1004', '校验失败');
  const workflow = createDraftsWorkflow({
    getDrafts: async () => {
      throw failure;
    },
    getAiReview: async () => summary({ available: true }),
    importAiReview: async () => importResult,
  });

  const outcome = await workflow.load('ai-book');
  assert.equal(outcome.draftsError, failure);
  assert.deepEqual(outcome.drafts, []);
  assert.equal(outcome.aiReview?.available, true);
  assert.equal(outcome.aiReviewError, null);
});

test('草稿工作流：scan 只读取 AI 摘要，不请求队列或执行导入', async () => {
  const calls: string[] = [];
  const workflow = createDraftsWorkflow({
    getDrafts: async (id) => {
      calls.push(`drafts:${id}`);
      return [];
    },
    getAiReview: async (id) => {
      calls.push(`ai:${id}`);
      return summary({ unreadable: true });
    },
    importAiReview: async (id) => {
      calls.push(`import:${id}`);
      return importResult;
    },
  });

  const scanned = await workflow.scan('ai-book');
  assert.deepEqual(calls, ['ai:ai-book']);
  assert.equal(scanned.unreadable, true);
});

test('草稿工作流：importDraft 成功后刷新队列与 AI 摘要，失败不刷新', async () => {
  const calls: string[] = [];
  const workflow = createDraftsWorkflow({
    getDrafts: async (id) => {
      calls.push(`drafts:${id}`);
      return [draft('draft-1')];
    },
    getAiReview: async (id) => {
      calls.push(`ai:${id}`);
      return summary({ available: false });
    },
    importAiReview: async (id) => {
      calls.push(`import:${id}`);
      return importResult;
    },
  });

  const outcome = await workflow.importDraft('ai-book');
  assert.deepEqual(calls.slice(0, 1), ['import:ai-book']);
  assert.deepEqual(calls.slice(1).sort(), ['ai:ai-book', 'drafts:ai-book']);
  assert.equal(calls.length, 3);
  assert.equal(outcome.result.draftId, 'draft-ai-book-1');
  assert.equal(outcome.drafts.length, 1);
  assert.equal(outcome.aiReview?.available, false);

  const failedCalls: string[] = [];
  const failingWorkflow = createDraftsWorkflow({
    getDrafts: async (id) => {
      failedCalls.push(`drafts:${id}`);
      return [];
    },
    getAiReview: async (id) => {
      failedCalls.push(`ai:${id}`);
      return summary();
    },
    importAiReview: async (id) => {
      failedCalls.push(`import:${id}`);
      throw new ApiError('1003', '语料缺失');
    },
  });
  await assert.rejects(failingWorkflow.importDraft('ai-book'));
  assert.deepEqual(failedCalls, ['import:ai-book']);
});
