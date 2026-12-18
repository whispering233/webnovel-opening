import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRoute, routePath } from './router.ts';

test('路由：一级列表与旧路径回落到书目列表', () => {
  assert.deepEqual(parseRoute('/'), { name: 'books' });
  assert.deepEqual(parseRoute('/books'), { name: 'books' });
  assert.deepEqual(parseRoute('/novels'), { name: 'books' });
  assert.deepEqual(parseRoute('/annotate'), { name: 'books' });
  assert.deepEqual(parseRoute('/unknown/path'), { name: 'books' });
});

test('路由：单书工作区五页与榜单/体检路径保持', () => {
  assert.deepEqual(parseRoute('/books/b1/edit'), { name: 'book-edit', id: 'b1' });
  assert.deepEqual(parseRoute('/novels/b1'), { name: 'novel', id: 'b1' });
  assert.deepEqual(parseRoute('/novels/b1/annotate'), { name: 'annotate', id: 'b1' });
  assert.deepEqual(parseRoute('/books/b1/commentary'), { name: 'commentary', id: 'b1' });
  assert.deepEqual(parseRoute('/novels/b1/drafts'), { name: 'drafts', id: 'b1' });
  assert.deepEqual(parseRoute('/ranks'), { name: 'ranks' });
  assert.deepEqual(parseRoute('/check'), { name: 'check' });
});

test('路由：routePath 生成的路径可被重新解析', () => {
  assert.equal(routePath({ name: 'books' }), '/books');
  assert.deepEqual(parseRoute(routePath({ name: 'book-edit', id: 'b1' })), { name: 'book-edit', id: 'b1' });
  assert.deepEqual(parseRoute(routePath({ name: 'novel', id: 'b1' })), { name: 'novel', id: 'b1' });
  assert.deepEqual(parseRoute(routePath({ name: 'annotate', id: 'b1' })), { name: 'annotate', id: 'b1' });
  assert.deepEqual(parseRoute(routePath({ name: 'commentary', id: 'b1' })), { name: 'commentary', id: 'b1' });
  assert.deepEqual(parseRoute(routePath({ name: 'drafts', id: 'b1' })), { name: 'drafts', id: 'b1' });
});
