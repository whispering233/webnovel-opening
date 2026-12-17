/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import remarkReferences, { findLongQuotedRun } from './index.ts';

type Node = { type: string; value?: string; children?: Node[] };

const rootWithText = (text: string): Node => ({
  type: 'root',
  children: [{ type: 'paragraph', children: [{ type: 'text', value: text }] }],
});

const transform = remarkReferences({ base: '/webnovel-opening/' });

const QUOTE_PAIRS = [
  ['"', '"'],
  ['“', '”'],
  ['「', '」'],
  ['『', '』'],
] as const;

test('40 字引号规则覆盖四类引号边界', () => {
  for (const [open, close] of QUOTE_PAIRS) {
    assert.equal(findLongQuotedRun(`${open}${'一'.repeat(39)}${close}`), null);
    const hit = findLongQuotedRun(`${open}${'一'.repeat(40)}${close}`);
    assert.equal(hit?.length, 40);
  }
});

test('remark-references 解析 dim/book 引用并拒绝缺失观测', () => {
  const dimTree = rootWithText('{{dim:goldenFingerFirst}}');
  transform(dimTree, { path: 'test.md', value: '{{dim:goldenFingerFirst}}' });
  const dimNode = dimTree.children?.[0]?.children?.[0];
  assert.equal(dimNode?.type, 'html');
  assert.ok(dimNode?.value?.includes('ref-dim-label'));

  const bookTree = rootWithText('{{book:qidian-1010868264}}');
  transform(bookTree, { path: 'test.md', value: '{{book:qidian-1010868264}}' });
  const bookNode = bookTree.children?.[0]?.children?.[0];
  assert.ok(bookNode?.value?.includes('/webnovel-opening/books/qidian-1010868264/'));
  assert.ok(bookNode?.value?.includes('诡秘之主'));

  assert.throws(() => {
    const missingTree = rootWithText('{{obs:obs-missing}}');
    transform(missingTree, { path: 'test.md', value: '{{obs:obs-missing}}' });
  }, /指向不存在的观测/);
});

test('remark-references 拒绝 40 字引号正文', () => {
  for (const [open, close] of QUOTE_PAIRS) {
    assert.throws(() => {
      const text = `${open}${'一'.repeat(40)}${close}`;
      transform(rootWithText(text), { path: 'test.md', value: text });
    }, /超过 40 字上限/);
  }
});
