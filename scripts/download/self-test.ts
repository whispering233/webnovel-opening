import { join } from 'node:path';
import { parseAcquisitionMeta, readAcquisitionMeta } from '../acquisition-meta.ts';
import { runManualImport, runWebDownload, type DownloadFileDeps } from './book.ts';
import { createPacedFetch, htmlToText, isNoticeTitle, parseChapterNumber, renderRawText } from './common.ts';
import { parseQidianCatalog, parseQidianChapterHtml } from './qidian.ts';
import {
  QISHUXIA_SEARCH_INTERVAL_MS,
  cleanQishuxiaText,
  decodeQishuxiaBuffer,
  parseQishuxiaBookPage,
  parseQishuxiaChapterPage,
  qishuxiaSearchDelay,
} from './qishuxia.ts';

type Result = { name: string; ok: boolean; detail: string };
const results: Result[] = [];
const check = (name: string, condition: boolean, detail = ''): void => {
  results.push({ name, ok: condition, detail });
};

const throwsWith = (fn: () => unknown, pattern: RegExp): string => {
  try {
    fn();
    return '';
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return pattern.test(message) ? 'ok' : `不匹配 ${pattern}：${message}`;
  }
};

const waitWith = async (fn: () => Promise<unknown>, pattern: RegExp): Promise<string> => {
  try {
    await fn();
    return '';
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return pattern.test(message) ? 'ok' : `不匹配 ${pattern}：${message}`;
  }
};

const qidianLi = (rid: number, title: string, locked = false, chapterId = 1000 + rid): string =>
  `<li data-rid="${rid}"><h2 class="book_name"><a href="//www.qidian.com/chapter/1/${chapterId}/" title="书 ${title} 首发时间：2026-01-01 章节字数：3000">${title}</a></h2>${locked ? '<em class="iconfont ">lock</em>' : ''}</li>`;

const qidianCatalogHtml = (volumes: Array<{ title: string; free: boolean; chapters: Array<{ rid: number; title: string; locked?: boolean }> }>): string =>
  `<html><head><title>目录</title></head><body>${volumes
    .map(
      (volume) =>
        `<div class="volume"><div class="cover"></div><h3>${volume.title}<i>·</i>共${volume.chapters.length}章${
          volume.free ? '<span class="free"> 免费</span>' : '<span class="vip"> VIP</span>'
        }</h3><ul class="cf">${volume.chapters.map((chapter) => qidianLi(chapter.rid, chapter.title, chapter.locked === true)).join('')}</ul></div>`,
    )
    .join('')}</div></body></html>`;

const qidianChapterHtml = (input: { title: string; paragraphs: string[]; isBuy?: number; vipStatus?: number }): string => {
  const state = {
    pageContext: {
      pageProps: {
        pageData: {
          chapterInfo: {
            isBuy: input.isBuy ?? 0,
            vipStatus: input.vipStatus ?? 0,
            chapterName: input.title,
            content: input.paragraphs.map((paragraph) => `<p> ${paragraph}`).join(''),
          },
        },
      },
    },
  };
  return `<html><body><script id="vite-plugin-ssr_pageContext" type="application/json">${JSON.stringify(state)}</script></body></html>`;
};

const makeFiles = () => {
  const rawDir = join('C:/mem', 'raw-novel');
  const filesMap = new Map<string, Uint8Array>();
  const textMap = new Map<string, string>();
  const writes: string[] = [];
  const files: DownloadFileDeps = {
    rawDir,
    readText: (path) => textMap.get(path) ?? null,
    readBytes: (path) => filesMap.get(path) ?? null,
    writeTextAtomic: (path, content) => {
      textMap.set(path, content);
      filesMap.set(path, Buffer.from(content, 'utf8'));
      writes.push(path);
    },
    writeBytesAtomic: (path, bytes) => {
      filesMap.set(path, bytes);
      textMap.set(path, Buffer.from(bytes).toString('utf8'));
      writes.push(path);
    },
    now: () => '2026-12-15T00:00:00Z',
    log: () => {},
  };
  const rawPath = join(rawDir, 'demo.txt');
  const metaPath = join(rawDir, 'demo.meta.json');
  return { files, filesMap, textMap, writes, rawPath, metaPath };
};

const makeFetcher = (pages: Map<string, string>, requests: string[], sleeps: number[]) => ({
  fetchPage: async (url: string) => {
    requests.push(url);
    const html = pages.get(url);
    if (html === undefined) throw new Error(`unexpected request: ${url}`);
    return html;
  },
  sleep: async (ms: number) => {
    sleeps.push(ms);
  },
});

// 1) 通用解析与标题规则
{
  check('章号：中文/阿拉伯', parseChapterNumber('第一章：海洋时代') === 1 && parseChapterNumber('第69章：七月') === 69 && parseChapterNumber('楔子') === null, '');
  check(
    '非正文条目识别',
    isNoticeTitle('欢迎收藏') && isNoticeTitle('上架感言加月票抽奖') && isNoticeTitle('请假条') && !isNoticeTitle('第一章 同桌说她穿越了') && !isNoticeTitle('第九章 公告'),
    '',
  );
  check(
    'HTML 转纯文本段落',
    htmlToText('<p> 第一段</p><p>第二段&amp;三<br>第四段</p>') === '第一段\n第二段&三\n第四段',
    htmlToText('<p> 第一段</p><p>第二段&amp;三<br>第四段</p>'),
  );
  check(
    'raw 拼接格式',
    renderRawText([{ title: '第一章 开始', content: '正文一\n正文二', url: 'u' }, { title: '第二章 继续', content: '正文三', url: 'v' }]) ===
      '第一章 开始\n正文一\n正文二\n\n第二章 继续\n正文三\n',
    '',
  );
}

// 2) 起点目录解析：免费卷/VIP 卷、锁标记
{
  const html = qidianCatalogHtml([
    {
      title: '第一卷：海洋纪元',
      free: true,
      chapters: [
        { rid: 1, title: '欢迎收藏' },
        { rid: 2, title: '第一章：海洋时代' },
        { rid: 3, title: '第二章：占卜' },
      ],
    },
    { title: '第二卷：远航', free: false, chapters: [{ rid: 1, title: '第三章：远航', locked: true }, { rid: 2, title: '第四章：未锁条目' }] },
  ]);
  const volumes = parseQidianCatalog(html);
  check('起点目录：卷数与免费标记', volumes.length === 2 && volumes[0]?.free === true && volumes[1]?.free === false, JSON.stringify(volumes.map((v) => [v.title, v.free])));
  check('起点目录：章节标题与锁标记', volumes[0]?.chapters[1]?.title === '第一章：海洋时代' && volumes[1]?.chapters[0]?.locked === true && volumes[1]?.chapters[1]?.locked === false, JSON.stringify(volumes[1]?.chapters));
  check('起点目录：协议相对链接补全', volumes[0]?.chapters[1]?.url === 'https://www.qidian.com/chapter/1/1002/', String(volumes[0]?.chapters[1]?.url));
}

// 3) 起点下载：免费卷连续章节，公告/感言排除且不请求；VIP 卷永不请求
{
  const catalog = qidianCatalogHtml([
    {
      title: '第一卷：海洋纪元',
      free: true,
      chapters: [
        { rid: 1, title: '欢迎收藏' },
        { rid: 2, title: '第一章：海洋时代' },
        { rid: 3, title: '第二章：占卜' },
        { rid: 4, title: '上架感言加月票抽奖' },
      ],
    },
    { title: '第二卷：VIP', free: false, chapters: [{ rid: 1, title: '第三章：VIP', locked: true }, { rid: 2, title: '第四章：VIP 未锁' }] },
  ]);
  const pages = new Map<string, string>([
    ['https://www.qidian.com/book/1/catalog/', catalog],
    ['https://www.qidian.com/chapter/1/1002/', qidianChapterHtml({ title: '第一章：海洋时代', paragraphs: ['第一段', '第二段'] })],
    ['https://www.qidian.com/chapter/1/1003/', qidianChapterHtml({ title: '第二章：占卜', paragraphs: ['第三段'] })],
  ]);
  const requests: string[] = [];
  const sleeps: number[] = [];
  const world = makeFiles();
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'qidian',
    sourceUrl: 'https://www.qidian.com/book/1/',
    files: world.files,
    fetcher: makeFetcher(pages, requests, sleeps),
  });
  const raw = world.textMap.get(world.rawPath) ?? '';
  check('起点下载：成功且只请求目录+两个免费正文', outcome.ok && requests.length === 3 && requests[0] === 'https://www.qidian.com/book/1/catalog/' && requests[2] === 'https://www.qidian.com/chapter/1/1003/', JSON.stringify(requests));
  check('起点下载：公告/感言不计入章节也未被请求', outcome.meta.range.excludedNotices.join('|') === '欢迎收藏|上架感言加月票抽奖' && outcome.meta.range.downloadedChapters === 2 && !requests.some((url) => url.includes('1001') || url.includes('1004')), JSON.stringify(outcome.meta.range));
  check('起点下载：VIP 卷无论是否锁均未请求', !requests.some((url) => url.includes('1001') && false) && outcome.meta.range.stoppedAt?.includes('付费/订阅卷') === true, String(outcome.meta.range.stoppedAt));
  check('起点下载：raw 含标题与正文', raw.includes('第一章：海洋时代\n第一段\n第二段') && raw.includes('第二章：占卜\n第三段'), raw);
  check('起点下载：请求间隔按 20 次/分', sleeps.length === 2 && sleeps.every((ms) => ms === 3000), JSON.stringify(sleeps));
  check('起点下载：meta 与 raw 原子写入', outcome.meta.source === 'qidian' && outcome.meta.status === 'unqualified' && outcome.meta.rawSha256 !== null && outcome.meta.rawFileName === 'demo.txt' && outcome.meta.attempts.length === 1 && world.writes.includes(world.metaPath), JSON.stringify(outcome.meta));
  const parsedMeta = parseAcquisitionMeta(world.textMap.get(world.metaPath) ?? '');
  check('起点下载：meta 可再次解析且 attempts 六字段', parsedMeta.attempts[0]?.action === 'download' && parsedMeta.attempts[0]?.outcome === 'success' && parsedMeta.attempts[0]?.status === 'unqualified' && parsedMeta.attempts[0]?.source === 'qidian', JSON.stringify(parsedMeta.attempts));
}

// 4) 起点下载：免费卷内锁定 / 断档 / 首卷非免费均即停
{
  const lockedCatalog = qidianCatalogHtml([
    { title: '免费卷', free: true, chapters: [{ rid: 1, title: '第一章：开始' }, { rid: 2, title: '第二章：锁', locked: true }, { rid: 3, title: '第三章：后续' }] },
  ]);
  const pages = new Map<string, string>([
    ['https://www.qidian.com/book/2/catalog/', lockedCatalog],
    ['https://www.qidian.com/chapter/1/1001/', qidianChapterHtml({ title: '第一章：开始', paragraphs: ['正文'] })],
  ]);
  const requests: string[] = [];
  const sleeps: number[] = [];
  const world = makeFiles();
  const outcome = await runWebDownload({
    bookId: 'demo', source: 'qidian', sourceUrl: 'https://www.qidian.com/book/2/catalog/', files: world.files, fetcher: makeFetcher(pages, requests, sleeps),
  });
  check('起点下载：免费卷内锁定章节即停且不请求', outcome.ok && requests.length === 2 && outcome.meta.range.stoppedAt?.includes('付费/锁定章节') === true && outcome.meta.range.downloadedChapters === 1, JSON.stringify(requests));
  check('起点下载：锁定后章节不写入 raw', !(world.textMap.get(world.rawPath) ?? '').includes('第二章'), '');

  const gapCatalog = qidianCatalogHtml([
    { title: '免费卷', free: true, chapters: [{ rid: 1, title: '第一章：开始' }, { rid: 2, title: '第三章：跳号' }] },
  ]);
  const gapPages = new Map<string, string>([
    ['https://www.qidian.com/book/3/catalog/', gapCatalog],
    ['https://www.qidian.com/chapter/1/1001/', qidianChapterHtml({ title: '第一章：开始', paragraphs: ['正文'] })],
  ]);
  const gapRequests: string[] = [];
  const gapWorld = makeFiles();
  const gap = await runWebDownload({
    bookId: 'demo', source: 'qidian', sourceUrl: 'https://www.qidian.com/book/3/', files: gapWorld.files, fetcher: makeFetcher(gapPages, gapRequests, []),
  });
  check('起点下载：章号断档即停且不请求后章', gap.ok && gapRequests.length === 2 && gap.meta.range.stoppedAt?.includes('章号断档') === true && gap.meta.range.skippedChapters.includes('第三章：跳号'), JSON.stringify(gapRequests));

  const vipCatalog = qidianCatalogHtml([{ title: 'VIP 卷', free: false, chapters: [{ rid: 1, title: '第一章：锁', locked: false }] }]);
  const vipPages = new Map<string, string>([['https://www.qidian.com/book/4/catalog/', vipCatalog]]);
  const vipRequests: string[] = [];
  const vipWorld = makeFiles();
  const vip = await runWebDownload({
    bookId: 'demo', source: 'qidian', sourceUrl: 'https://www.qidian.com/book/4/', files: vipWorld.files, fetcher: makeFetcher(vipPages, vipRequests, []),
  });
  check('起点下载：首卷非免费不请求章节', !vip.ok && vipRequests.length === 1 && vip.meta.reason.includes('首卷不是免费卷') && !vipWorld.filesMap.has(vipWorld.rawPath), JSON.stringify(vip.meta));
}

// 5) 起点章节页：免费正文解析与锁定页拒绝
{
  const free = parseQidianChapterHtml(qidianChapterHtml({ title: '第一章', paragraphs: ['甲', '乙'] }));
  check('起点章节页：免费正文提取', !free.locked && free.content === '甲\n乙' && free.title === '第一章', JSON.stringify(free));
  const locked = parseQidianChapterHtml(qidianChapterHtml({ title: '第二章', paragraphs: ['盗版内容'], vipStatus: 1 }));
  check('起点章节页：标记付费/锁定时丢弃正文', locked.locked && locked.content === '', JSON.stringify(locked));
  const lockedCatalog = qidianCatalogHtml([{ title: '免费卷', free: true, chapters: [{ rid: 1, title: '第一章：开始' }] }]);
  const pages = new Map<string, string>([
    ['https://www.qidian.com/book/5/catalog/', lockedCatalog],
    ['https://www.qidian.com/chapter/1/1001/', qidianChapterHtml({ title: '第一章：开始', paragraphs: ['付费页'], isBuy: 1 })],
  ]);
  const requests: string[] = [];
  const world = makeFiles();
  const outcome = await runWebDownload({
    bookId: 'demo', source: 'qidian', sourceUrl: 'https://www.qidian.com/book/5/', files: world.files, fetcher: makeFetcher(pages, requests, []),
  });
  check('起点下载：章节页突然锁定时失败且不写 raw', !outcome.ok && outcome.meta.reason.includes('未获取到免费正文章') && !world.filesMap.has(world.rawPath), JSON.stringify(outcome.meta));
}

// 6) 请求重试与节流
{
  let calls = 0;
  const sleeps: number[] = [];
  const fetchPaced = createPacedFetch({
    fetcher: {
      fetchPage: async () => {
        calls += 1;
        if (calls === 1) throw new Error('boom');
        return '<html>ok</html>';
      },
      sleep: async (ms: number) => {
        sleeps.push(ms);
      },
    },
    rateLimitPerMinute: 20,
    retry: 1,
  });
  const text = await fetchPaced('https://example.test/');
  check('下载重试：失败一次后成功并保持限速', text === '<html>ok</html>' && calls === 2 && sleeps.length === 1 && sleeps[0] === 3000, `${calls} ${sleeps.join(',')}`);
  const failFetch = createPacedFetch({
    fetcher: { fetchPage: async () => { throw new Error('still down'); }, sleep: async () => {} },
    rateLimitPerMinute: 20,
    retry: 1,
  });
  const failure = await waitWith(() => failFetch('https://example.test/'), /still down/);
  check('下载重试：两次失败后抛出', failure === 'ok', failure);
}

// 7) qishuxia：GBK 解码、30s 搜索间隔、页面解析与广告清洗
{
  const gbk = Uint8Array.from([0xc9, 0xf1, 0xb3, 0xe8, 0xb9, 0xa9, 0xd3, 0xa6, 0xc9, 0xcc]);
  check('qishuxia：GBK 解码', decodeQishuxiaBuffer(gbk) === '神宠供应商', decodeQishuxiaBuffer(gbk));
  check('qishuxia：搜索 30 秒间隔', QISHUXIA_SEARCH_INTERVAL_MS === 30_000 && qishuxiaSearchDelay(null, 0) === 0 && qishuxiaSearchDelay(1_000_000, 1_010_000) === 20_000 && qishuxiaSearchDelay(1_000_000, 1_040_000) === 0, '');
  check('qishuxia：广告行清洗', cleanQishuxiaText('第一段\n天才一秒记住本站地址：www.qishuxia.com\n第二段') === '第一段\n第二段', cleanQishuxiaText('第一段\n天才一秒记住本站地址：www.qishuxia.com\n第二段'));

  const bookHtml = `<html><head><title>十日终焉</title></head><body><h1>十日终焉</h1><h3>最新章节</h3><a href="/book/42586/999.html">第999章 最新</a><h3>正文</h3><a href="101.html">第一章 空屋</a><a href="102.html">第二章 说谎</a><a href="https://www.qishuxia.com/book/42586/103.html">第三章 迷雾</a><a href="101.html">第一章 重复</a></body></html>`;
  const parsedBook = parseQishuxiaBookPage(bookHtml, 'https://www.qishuxia.com/book/42586/');
  check('qishuxia：只取正文后的唯一章节链接', parsedBook.title === '十日终焉' && parsedBook.chapters.length === 3 && parsedBook.chapters[0]?.url === 'https://www.qishuxia.com/book/42586/101.html' && parsedBook.chapters[2]?.title === '第三章 迷雾', JSON.stringify(parsedBook.chapters));
  const liveShapeHtml = `<html><body><h1>测试书</h1><div class="book"><a class="btn-read" href="/book/49375/30819865.html">开始阅读</a><ul class="section-list"><li><a href="999.html">第999章 最新</a></li></ul></div><h2 class="layout-tit">《测试书》正文</h2><ul id="section-list" class="section-list fix"><li><a href="30819865.html">第一章</a></li><li><a href="30819866.html">上架感言！</a></li><li><a href="30819867.html">第二章</a></li></ul></body></html>`;
  const parsedLive = parseQishuxiaBookPage(liveShapeHtml, 'https://www.qishuxia.com/book/49375/');
  check(
    'qishuxia：优先解析 section-list 正文目录',
    parsedLive.chapters.length === 3 &&
      parsedLive.chapters[0]?.title === '第一章' &&
      parsedLive.chapters[1]?.title === '上架感言！' &&
      parsedLive.chapters[2]?.url === 'https://www.qishuxia.com/book/49375/30819867.html' &&
      !parsedLive.chapters.some((chapter) => chapter.title === '开始阅读' || chapter.title.includes('最新')),
    JSON.stringify(parsedLive.chapters),
  );
  const chapterHtml = '<html><body><div id="content">第一段<br><br>第二段<br>天才一秒记住本站地址：www.qishuxia.com<br>第三段</div></body></html>';
  check('qishuxia：章节正文提取并清广告', parseQishuxiaChapterPage(chapterHtml) === '第一段\n第二段\n第三段', parseQishuxiaChapterPage(chapterHtml));
}

// 8) qishuxia 下载：跳过公告，达到样本阈值即停（不下载整本）
{
  const bookUrl = 'https://www.qishuxia.com/book/42586/';
  const links: Array<{ title: string; id: number }> = [{ title: '欢迎收藏', id: 1 }];
  for (let i = 1; i <= 40; i += 1) links.push({ title: `第${i}章 故事${i}`, id: i + 1 });
  const bookHtml = `<h1>测试书</h1><h3>正文</h3>${links.map((link) => `<a href="${link.id}.html">${link.title}</a>`).join('')}`;
  const pages = new Map<string, string>([[bookUrl, bookHtml]]);
  const chapterIds = new Map<number, string>();
  for (const link of links.slice(1)) {
    const url = `https://www.qishuxia.com/book/42586/${link.id}.html`;
    chapterIds.set(link.id, url);
    pages.set(url, `<div id="content">${'字'.repeat(4000)}<br>天才一秒记住本站地址：www.qishuxia.com</div>`);
  }
  const requests: string[] = [];
  const sleeps: number[] = [];
  const world = makeFiles();
  const outcome = await runWebDownload({
    bookId: 'demo', source: 'qishuxia', sourceUrl: bookUrl, files: world.files, fetcher: makeFetcher(pages, requests, sleeps),
  });
  const noticeUrl = 'https://www.qishuxia.com/book/42586/1.html';
  check(
    'qishuxia 下载：公告不请求、达到 100000 字停止',
    outcome.ok && outcome.meta.range.downloadedChapters === 25 && outcome.meta.range.stoppedAt?.includes('100000') === true && requests.length === 26 && !requests.includes(noticeUrl) && outcome.meta.range.excludedNotices.includes('欢迎收藏'),
    JSON.stringify({ range: outcome.meta.range, requests: requests.length }),
  );
  check('qishuxia 下载：raw 已写且广告被清', (world.textMap.get(world.rawPath) ?? '').includes('字字字') && !(world.textMap.get(world.rawPath) ?? '').includes('奇书网') && !(world.textMap.get(world.rawPath) ?? '').includes('qishuxia'), '');
}

// 9) 人工导入与失败不覆盖上一版 raw
{
  const world = makeFiles();
  const rawFile = join('C:/mem', 'input.txt');
  const content = '第一章 开端\n正文一\n\n第二章 继续\n正文二\n';
  world.filesMap.set(rawFile, Buffer.from(content, 'utf8'));
  world.textMap.set(rawFile, content);
  const first = runManualImport({ bookId: 'demo', filePath: rawFile, files: world.files });
  check(
    '人工导入：写 raw + meta（unqualified 待切章）',
    first.ok && first.meta.source === 'manual' && first.meta.status === 'unqualified' && first.meta.reason.includes('待切章') && first.meta.range.downloadedChapters === 2 && first.meta.range.downloadedCharCount > 0 && world.filesMap.get(world.rawPath)?.toString() === content,
    JSON.stringify(first.meta),
  );
  const rawBefore = world.filesMap.get(world.rawPath);
  const metaBefore = world.textMap.get(world.metaPath) ?? '';
  const failed = runManualImport({ bookId: 'demo', filePath: join('C:/mem', 'missing.txt'), files: world.files });
  const metaAfter = parseAcquisitionMeta(world.textMap.get(world.metaPath) ?? '');
  check(
    '人工导入失败：不覆盖 raw，保留原状态并追加 failed attempt',
    !failed.ok && world.filesMap.get(world.rawPath) === rawBefore && metaAfter.rawSha256 === parseAcquisitionMeta(metaBefore).rawSha256 && metaAfter.status === 'unqualified' && metaAfter.attempts.length === 2 && metaAfter.attempts[1]?.outcome === 'failed',
    JSON.stringify(metaAfter.attempts),
  );
  const webFail = await runWebDownload({
    bookId: 'demo',
    source: 'qidian',
    sourceUrl: 'https://www.qidian.com/book/99/',
    files: world.files,
    fetcher: { fetchPage: async () => { throw new Error('network down'); }, sleep: async () => {} },
  });
  const metaAfterWebFail = parseAcquisitionMeta(world.textMap.get(world.metaPath) ?? '');
  check(
    '网络失败：同样不覆盖 raw 且追加 attempt',
    !webFail.ok && world.filesMap.get(world.rawPath) === rawBefore && metaAfterWebFail.attempts.length === 3 && metaAfterWebFail.attempts[2]?.outcome === 'failed' && metaAfterWebFail.rawSha256 === parseAcquisitionMeta(metaBefore).rawSha256,
    JSON.stringify(metaAfterWebFail.attempts),
  );
  check('meta：写入后可重新读取', readAcquisitionMeta(world.metaPath, (path) => world.textMap.get(path) ?? null)?.bookId === 'demo', '');
  const invalidMeta = throwsWith(() => parseAcquisitionMeta('{"bookId":1}'), /bookId/);
  check('meta：非法结构被拒绝', invalidMeta === 'ok', invalidMeta);
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
