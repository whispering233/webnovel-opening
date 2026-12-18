export type RankRecordDraft = {
  rank: number;
  platformBookId: string;
  title: string;
  authorName: string;
  authorPlatformId: string | null;
  categories: string[];
  status: 'serializing' | 'completed' | 'unknown';
  updatedAt: string | null;
};

export type ParsedPage = {
  page: number;
  title: string;
  records: RankRecordDraft[];
};

export class PageStructureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PageStructureError';
  }
}

export const PERIOD_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export const parsePeriod = (value: string): { year: string; month: string } => {
  const match = PERIOD_PATTERN.exec(value);
  if (!match) throw new Error(`期号不合法：${value}（期望 YYYY-MM，月份 01–12）`);
  return { year: match[1] ?? '', month: match[2] ?? '' };
};

const periodIndex = (period: string): number => {
  const { year, month } = parsePeriod(period);
  return Number(year) * 12 + (Number(month) - 1);
};

const fromIndex = (index: number): string => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

export const expandPeriods = (spec: string): string[] => {
  const [start, end] = spec.split('..');
  if (!start) throw new Error('期号为空');
  if (end === undefined) {
    parsePeriod(start);
    return [start];
  }
  const from = periodIndex(start);
  const to = periodIndex(end);
  if (from > to) throw new Error(`区间起止颠倒：${spec}`);
  const periods: string[] = [];
  for (let index = from; index <= to; index += 1) periods.push(fromIndex(index));
  return periods;
};

export const buildRankUrl = (template: string, periodKey: string | null, page: number): string => {
  let filled = template;
  if (periodKey !== null) {
    const month = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(periodKey);
    const day = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(periodKey);
    const week = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/.exec(periodKey);
    if (month) filled = filled.replace('{YYYY}', month[1] ?? '').replace('{MM}', month[2] ?? '');
    else if (day) filled = filled.replace('{YYYY}', day[1] ?? '').replace('{MM}', day[2] ?? '').replace('{DD}', day[3] ?? '');
    else if (week) filled = filled.replace('{YYYY}', week[1] ?? '').replace('{WW}', week[2] ?? '');
    else throw new Error(`期号不合法：${periodKey}`);
  }
  const base = filled.endsWith('/') ? filled.slice(0, -1) : filled;
  if (page <= 1) return `${base}/`;
  return base.endsWith('-') ? `${base}page${page}/` : `${base}/page${page}/`;
};

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

const decode = (value: string): string => value.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity] ?? entity);

const textOf = (value: string | undefined): string => decode((value ?? '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

const assertPeriodTitle = (title: string, periodKey: string): void => {
  const { year, month } = parsePeriod(periodKey);
  const expected = `${year}年${Number(month)}月`;
  if (!title.includes(expected)) {
    throw new PageStructureError(`期号不符：页面标题「${title}」里没有「${expected}」，可能被重定向到别的期`);
  }
};

const ITEM_PATTERN = /<li data-rid="(\d+)"[\s\S]*?(?=<li data-rid="|<\/ul>)/g;

const STATUS_BY_TEXT: Record<string, 'serializing' | 'completed'> = { 连载: 'serializing', 完本: 'completed' };

const parseItem = (block: string, rank: number): RankRecordDraft => {
  const platformBookId = block.match(/data-bid="(\d+)"/)?.[1] ?? '';
  const title = textOf(block.match(/<h2>\s*<a[^>]*>([\s\S]*?)<\/a>/)?.[1]);
  const authorBlock = block.match(/<p class="author">([\s\S]*?)<\/p>/)?.[1] ?? '';
  const authorName = textOf(authorBlock.match(/class="name"[^>]*>([\s\S]*?)<\/a>/)?.[1]);
  const authorPlatformId = authorBlock.match(/my\.qidian\.com\/author\/(\d+)\//)?.[1] ?? null;
  // 作者那一行里除作者名与连载状态之外的链接，就是主类与子类。
  const categories = [...authorBlock.matchAll(/<a(?![^>]*class="name")[^>]*>([\s\S]*?)<\/a>/g)]
    .map((match) => textOf(match[1]))
    .filter((text) => text.length > 0);
  const statusText = authorBlock.match(/<span>\s*(连载|完本)\s*<\/span>/)?.[1];
  const updatedAt = block.match(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/)?.[1] ?? null;

  if (platformBookId === '') throw new PageStructureError(`第 ${rank} 名缺少 data-bid`);
  if (title === '') throw new PageStructureError(`第 ${rank} 名缺少书名`);
  if (authorName === '') throw new PageStructureError(`第 ${rank} 名（${title}）缺少作者`);

  return {
    rank,
    platformBookId,
    title,
    authorName,
    authorPlatformId,
    categories,
    status: statusText ? (STATUS_BY_TEXT[statusText] ?? 'unknown') : 'unknown',
    updatedAt,
  };
};

export const parseRankPage = (html: string, options: { periodKey: string | null; page: number; pageSize?: number; verifyPeriodTitle?: boolean }): ParsedPage => {
  const pageSize = options.pageSize ?? 20;
  const title = textOf(html.match(/<title>([\s\S]*?)<\/title>/)?.[1]);
  if (options.verifyPeriodTitle !== false) {
    if (options.periodKey === null) throw new PageStructureError('缺少用于校验的期号');
    assertPeriodTitle(title, options.periodKey);
  }

  const raw = [...html.matchAll(ITEM_PATTERN)];
  if (raw.length === 0) {
    if (options.page === 1) throw new PageStructureError('第 1 页没有任何条目，页面结构可能已变');
    return { page: options.page, title, records: [] };
  }
  if (raw.length > pageSize) {
    throw new PageStructureError(`第 ${options.page} 页出现 ${raw.length} 条，超过每页 ${pageSize} 条`);
  }

  const records = raw.map((match, index) => {
    const localRow = Number(match[1]);
    if (localRow !== index + 1) {
      throw new PageStructureError(`第 ${options.page} 页行号断号：第 ${index + 1} 条写的是 data-rid=${localRow}`);
    }

    // data-rid 是页内行号，真实名次在 rank-tag 里，必须两者对得上。
    const declaredRank = Number(match[0].match(/rank-tag[^>]*>\s*(\d+)/)?.[1] ?? 'NaN');
    const expectedRank = (options.page - 1) * pageSize + localRow;
    if (!Number.isFinite(declaredRank)) {
      throw new PageStructureError(`第 ${options.page} 页第 ${localRow} 条缺少 rank-tag，无法确定名次`);
    }
    if (declaredRank !== expectedRank) {
      throw new PageStructureError(`第 ${options.page} 页名次不符：页面写的是 ${declaredRank}，按第 ${localRow} 行推算应为 ${expectedRank}`);
    }

    return parseItem(match[0], declaredRank);
  });

  return { page: options.page, title, records };
};
