import { withBasePath } from '../urls.ts';
import { getSources, type Sources } from './load-sources.ts';

type MNode = {
  type: string;
  value?: string;
  depth?: number;
  children?: MNode[];
};

type Options = {
  base: string;
};

type TransformContext = {
  sources: Sources;
  base: string;
  file: string;
};

const REFERENCE = /\{\{\s*(obs|book|dim)\s*:\s*([A-Za-z0-9-]{1,40})\s*\}\}/g;

const QUOTED_RUN = /[「“"]([^」”"]{40,})[」”"]/;

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const buildQuote = (quote: string, locator: string): string =>
  `<details class="ref-quote"><summary>引文</summary><blockquote>${escapeHtml(quote)}</blockquote><cite>${escapeHtml(locator)}</cite></details>`;

const resolveReference = (kind: string, id: string, context: TransformContext): string => {
  const fail = (message: string): never => {
    throw new Error(`${context.file}：${message}`);
  };

  if (kind === 'dim') {
    const dimension = context.sources.dimensions.get(id) ?? fail(`引用 {{dim:${id}}} 指向不存在的维度`);
    const criterion = dimension.criterion.length > 0 ? `<span class="ref-dim-criterion">${escapeHtml(dimension.criterion)}</span>` : '';
    return `<span class="ref-dim"><span class="ref-dim-label">${escapeHtml(dimension.label)}</span>${criterion}</span>`;
  }

  if (kind === 'book') {
    const book = context.sources.books.get(id) ?? fail(`引用 {{book:${id}}} 指向不存在的书目`);
    const href = withBasePath(context.base, `/books/${book.id}/`);
    return `<a class="ref-book" href="${href}">《${escapeHtml(book.title)}》</a><span class="ref-book-meta">${escapeHtml(book.platformLabel)} · ${escapeHtml(book.tier)}</span>`;
  }

  const observation = context.sources.observations.get(id) ?? fail(`引用 {{obs:${id}}} 指向不存在的观测`);
  const href = withBasePath(context.base, `/books/${observation.bookId}/#obs-${id}`);
  const link = `<a class="ref-obs" href="${href}">${escapeHtml(observation.display)}</a>`;
  return observation.evidence ? `${link}${buildQuote(observation.evidence.quote, observation.evidence.locator)}` : link;
};

const expandText = (value: string, context: TransformContext): MNode[] => {
  const nodes: MNode[] = [];
  let cursor = 0;
  for (const match of value.matchAll(REFERENCE)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      const text = value.slice(cursor, index);
      nodes.push({ type: 'text', value: text });
    }
    nodes.push({ type: 'html', value: resolveReference(match[1] ?? '', match[2] ?? '', context) });
    cursor = index + match[0].length;
  }
  if (cursor < value.length) nodes.push({ type: 'text', value: value.slice(cursor) });
  return nodes;
};

const walk = (node: MNode, context: TransformContext): void => {
  if (node.children === undefined) return;

  const next: MNode[] = [];
  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('{{')) {
      next.push(...expandText(child.value, context));
      continue;
    }
    if (child.type !== 'code' && child.type !== 'inlineCode') walk(child, context);
    next.push(child);
  }
  node.children = next;
};

const checkQuotedRuns = (node: MNode, context: TransformContext): void => {
  if (node.type === 'text' && typeof node.value === 'string') {
    const match = QUOTED_RUN.exec(node.value);
    if (match) {
      throw new Error(
        `${context.file}：出现 ${match[1]?.length ?? 0} 字的引号内文本，超过 40 字上限；引文只能通过 {{obs:}} 引用`,
      );
    }
  }
  for (const child of node.children ?? []) checkQuotedRuns(child, context);
};

export default function remarkReferences({ base }: Options) {
  return (tree: MNode, file: { path?: string; history?: string[] }): void => {
    const context: TransformContext = {
      sources: getSources(),
      base,
      file: file.path ?? file.history?.[0] ?? '综述正文',
    };
    checkQuotedRuns(tree, context);
    walk(tree, context);
  };
}
