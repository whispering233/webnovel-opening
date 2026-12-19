import { join } from 'node:path';
import { parseAcquisitionMeta, readAcquisitionMeta } from '../acquisition-meta.ts';
import { fetchDom } from '../collect/browser.ts';
import { runCleanFromSource, runManualBytesImport, runManualImport, runWebDownload, type DownloadFileDeps } from './book.ts';
import { runSplit } from '../split/pipeline.ts';
import { sha256Bytes, sha256Text } from './common.ts';
import { DOWNLOAD } from './config.ts';
import { nhf2tjAdapter, normalizeNhf2tjBookUrl, parseNhf2tjCatalogHtml, parseNhf2tjChapterHtml } from './nhf2tj.ts';
import { extractQishuxiaTxtUrl, normalizeQishuxiaBookUrl, parseQishuxiaSearchHtml, qishuxiaAdapter } from './qishuxia.ts';
import {
  DOWNLOAD_SOURCE_ADAPTERS,
  hasSearchableDownloadSource,
  listDownloadSources,
  listSearchableDownloadSources,
  resolveDownloadSource,
  resolveDownloadSourceByUrl,
} from './sources.ts';
import { DownloadAdapterError, type DownloadNetwork } from './types.ts';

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

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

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
  return {
    files,
    filesMap,
    textMap,
    writes,
    sourcePath: join(rawDir, 'demo.source'),
    rawPath: join(rawDir, 'demo.txt'),
    metaPath: join(rawDir, 'demo.meta.json'),
  };
};

const bookPage = '<html><body><a href="/modules/article/txtarticle.php?id=181483" class="red btn-dl">TXT下载</a></body></html>';

const makeNetwork = (input: { fileBytes: Uint8Array; fileName?: string; failPage?: boolean; failBytes?: boolean }) => {
  const pageRequests: string[] = [];
  const downloadRequests: Array<{ url: string; pageUrl?: string }> = [];
  const network: DownloadNetwork = {
    fetchPage: async (url) => {
      pageRequests.push(url);
      if (input.failPage) throw new Error('network down');
      return bookPage;
    },
    fetchBytes: async (request) => {
      downloadRequests.push(request);
      if (input.failBytes) throw new Error('download failed');
      return { bytes: input.fileBytes, fileName: input.fileName ?? '诡秘之主.txt' };
    },
  };
  return { network, pageRequests, downloadRequests };
};

const utf8Book = ' 1 第1章 绯红\r\r\n正文内容\r\n最快更新阅读，请访问 请收藏本站阅读最新小说!\r\n2 第2章 情况\r\n第二章正文\r\n';
const bookBytes = encode(utf8Book);

const NHF2TJ_BOOK_URL = 'https://www.nhf2tj.com/70066530/';
const nhf2tjChapterId = (chapterNumber: number): number => 74897351 + (chapterNumber - 1) * 3;
const nhf2tjChapterUrl = (chapterNumber: number): string => `${NHF2TJ_BOOK_URL}${nhf2tjChapterId(chapterNumber)}.html`;

const makeNhf2tjBookHtml = (chapterCount: number): string => {
  const chapters = Array.from(
    { length: chapterCount },
    (_, index) => `<dd><a href="/70066530/${nhf2tjChapterId(index + 1)}.html">第${index + 1}章 标题${index + 1}</a></dd>`,
  ).join('\n');
  return `<html><body>
<div id="info"><h1>测试书</h1><p>最新章节：<a href="/70066530/99999999.html">番外 最新章节</a></p></div>
<div id="list"><dl>
  <dd><a href="http://www.nhf2tj.com/70066530/">测试书</a></dd>
  <dd><a href="/70066530/99999999.html">番外 最新章节</a></dd>
  <dd><a href="javascript:void(0);">没有了</a></dd>
  <dd><a href="/70066530/2/">下一页</a></dd>
  ${chapters}
  <dd><a href="/70066530/2/">下一页</a></dd>
</dl></div>
</body></html>`;
};

const makeNhf2tjChapterHtml = (chapterNumber: number): string =>
  `<html><body><h1 class="bookname">第${chapterNumber}章 标题${chapterNumber}（1/1）</h1><div id="content"><p>第${chapterNumber}章正文</p></div></body></html>`;

const makeNhf2tjNetwork = (input: {
  chapterCount: number;
  failChapter?: number;
  failChapterTimes?: number;
  failBookTimes?: number;
  bookError?: string;
  chapterError?: string;
  chapterHtml?: (chapterNumber: number) => string;
}) => {
  const requests: string[] = [];
  const sleeps: number[] = [];
  let bookAttempts = 0;
  const chapterAttempts = new Map<number, number>();
  const network: DownloadNetwork = {
    fetchPage: async (url) => {
      requests.push(url);
      if (url === NHF2TJ_BOOK_URL) {
        bookAttempts += 1;
        if (bookAttempts <= (input.failBookTimes ?? 0)) throw new Error(input.bookError ?? '打开书籍页失败');
        return makeNhf2tjBookHtml(input.chapterCount);
      }
      const match = /^https:\/\/www\.nhf2tj\.com\/70066530\/(\d+)\.html$/u.exec(url);
      if (!match?.[1]) throw new Error(`unexpected url ${url}`);
      const chapterNumber = (Number(match[1]) - 74897351) / 3 + 1;
      const attempts = (chapterAttempts.get(chapterNumber) ?? 0) + 1;
      chapterAttempts.set(chapterNumber, attempts);
      if (chapterNumber === input.failChapter && attempts <= (input.failChapterTimes ?? Number.POSITIVE_INFINITY)) {
        throw new Error(input.chapterError ?? `fetch failed ${url}`);
      }
      return (input.chapterHtml ?? makeNhf2tjChapterHtml)(chapterNumber);
    },
    fetchBytes: async () => {
      throw new Error('nhf2tj 不应调用 fetchBytes');
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  };
  return {
    network,
    requests,
    sleeps,
    get bookAttempts() {
      return bookAttempts;
    },
    chapterAttempts,
  };
};

{
  check('qishuxia：URL 归一化与校验', normalizeQishuxiaBookUrl('https://www.qishuxia.com/book/181483/').bookUrl === 'https://www.qishuxia.com/book/181483/', '');
  check(
    'qishuxia：拒绝非匹配域名与错误路径',
    throwsWith(() => normalizeQishuxiaBookUrl('https://example.com/book/1/'), /域名不受支持/) === 'ok' &&
      throwsWith(() => normalizeQishuxiaBookUrl('https://www.qishuxia.com/read/1/'), /路径不匹配/) === 'ok',
    '',
  );
  check(
    'qishuxia：识别书页 TXT 下载链接',
    extractQishuxiaTxtUrl(bookPage, 'https://www.qishuxia.com/book/181483/') === 'https://www.qishuxia.com/modules/article/txtarticle.php?id=181483',
    '',
  );
  check(
    'qishuxia：无下载链接明确报错',
    throwsWith(() => extractQishuxiaTxtUrl('<html><body>no link</body></html>', 'https://www.qishuxia.com/book/181483/'), /没有找到 TXT 下载链接/) === 'ok',
    '',
  );
  check(
    '来源适配器注册表与 URL 匹配',
    DOWNLOAD_SOURCE_ADAPTERS.length === 2 &&
      listDownloadSources()[0]?.id === 'qishuxia' &&
      listDownloadSources()[0]?.label === '奇书网' &&
      listDownloadSources()[0]?.searchable === true &&
      listDownloadSources()[1]?.id === 'nhf2tj' &&
      listDownloadSources()[1]?.label === '年后小说网' &&
      listDownloadSources()[1]?.searchable === false &&
      resolveDownloadSource('qishuxia').cleanProfileId === 'qishuxia' &&
      resolveDownloadSource('nhf2tj').cleanProfileId === 'generic' &&
      qishuxiaAdapter.searchCooldownMs === 30_000 &&
      nhf2tjAdapter.search === undefined &&
      hasSearchableDownloadSource() &&
      listSearchableDownloadSources().length === 1 &&
      listSearchableDownloadSources()[0]?.searchCooldownMs === 30_000 &&
      qishuxiaAdapter.matchUrl('https://www.qishuxia.com/book/181483/') &&
      qishuxiaAdapter.matchUrl('https://qishuxia.com/book/181483') &&
      !qishuxiaAdapter.matchUrl('https://www.qishuxia.com/read/181483/') &&
      !qishuxiaAdapter.matchUrl('https://example.com/book/181483/') &&
      nhf2tjAdapter.matchUrl('https://www.nhf2tj.com/70066530/') &&
      nhf2tjAdapter.matchUrl('http://nhf2tj.com/70066530') &&
      !nhf2tjAdapter.matchUrl('https://www.nhf2tj.com/70066530/74897351.html') &&
      !nhf2tjAdapter.matchUrl('https://example.com/70066530/') &&
      resolveDownloadSourceByUrl('https://www.qishuxia.com/book/181483/')?.id === 'qishuxia' &&
      resolveDownloadSourceByUrl('http://www.nhf2tj.com/70066530/')?.id === 'nhf2tj' &&
      resolveDownloadSourceByUrl('https://example.com/book/181483/') === null &&
      throwsWith(() => resolveDownloadSource('qidian'), /未知下载来源/) === 'ok',
    JSON.stringify(listDownloadSources()),
  );
}

{
  const searchHtml = `<html><body><ul class="txt-list txt-list-row5">
<li><span class="s1"><b>作品分类</b></span><span class="s2"><b>作品名称</b></span><span class="s3"><b>最新章节</b></span><span class="s4"><b>作者</b></span><span class="s5"><b>更新时间</b></span></li>
<li><span class="s1">[科幻灵异]</span><span class="s2"><a href="https://www.qishuxia.com/book/49375/">捞尸人</a></span><span class="s3"><a href="/book/49375/1.html">完本感言</a></span><span class="s4">纯洁滴小龙</span><span class="s5">03-26</span></li>
<li><span class="s1">[其他小说]</span><span class="s2"><a href="/book/344011/">捞尸人 &amp; 别名</a></span><span class="s3"><a href="/book/344011/2.html">第195章 大结局</a></span><span class="s4">歌舞未央</span><span class="s5">01-18</span></li>
<li><span class="s1">[都市言情]</span><span class="s2"><a href="/book/49375/">重复项</a></span><span class="s3"></span><span class="s4">重复作者</span><span class="s5">03-21</span></li>
<li><span class="s1">[玄幻奇幻]</span><span class="s2"><a href="/book/53192/">缺字段</a></span><span class="s3"></span><span class="s4"></span><span class="s5"></span></li>
</ul></body></html>`;
  const candidates = parseQishuxiaSearchHtml(searchHtml);
  check(
    'qishuxia：解析搜索结果列表（跳过表头行）',
    candidates.length === 3 &&
      candidates[0]?.bookId === '49375' &&
      candidates[0]?.bookUrl === 'https://www.qishuxia.com/book/49375/' &&
      candidates[0]?.title === '捞尸人' &&
      candidates[0]?.author === '纯洁滴小龙' &&
      candidates[0]?.category === '科幻灵异' &&
      candidates[0]?.latestChapter === '完本感言' &&
      candidates[0]?.updatedAt === '03-26' &&
      candidates[1]?.bookUrl === 'https://www.qishuxia.com/book/344011/' &&
      candidates[1]?.title === '捞尸人 & 别名' &&
      candidates[2]?.bookId === '53192' &&
      candidates[2]?.latestChapter === '' &&
      candidates[2]?.author === '' &&
      candidates[2]?.updatedAt === '',
    JSON.stringify(candidates),
  );
  check('qishuxia：空结果容器返回空列表', parseQishuxiaSearchHtml('<ul class="txt-list txt-list-row5"></ul>').length === 0, '');
  check(
    'qishuxia：缺少结果列表报错',
    throwsWith(() => parseQishuxiaSearchHtml('<html><body>无结果</body></html>'), /缺少结果列表/) === 'ok',
    '',
  );
  check(
    'qishuxia：仅表头行返回空列表',
    parseQishuxiaSearchHtml('<ul class="txt-list txt-list-row5"><li><span class="s1"><b>作品分类</b></span><span class="s2"><b>作品名称</b></span></li></ul>').length === 0,
    '',
  );
  check(
    'qishuxia：非法书页链接报错',
    throwsWith(
      () => parseQishuxiaSearchHtml('<ul class="txt-list txt-list-row5"><li><span class="s2"><a href="/book/abc/">坏链接</a></span></li></ul>'),
      /书页地址不合法/,
    ) === 'ok',
    '',
  );
  const searchInputs: Array<{ pageUrl: string; fieldName: string; query: string }> = [];
  const searchNetwork: DownloadNetwork = {
    fetchPage: async () => '',
    fetchBytes: async () => ({ bytes: new Uint8Array(), fileName: null }),
    searchForm: async (input) => {
      searchInputs.push(input);
      return searchHtml;
    },
  };
  const found = await qishuxiaAdapter.search?.({ query: ' 捞尸人 ', network: searchNetwork });
  check(
    'qishuxia：搜索适配器提交表单并解析候选',
    found?.length === 3 &&
      searchInputs.length === 1 &&
      searchInputs[0]?.pageUrl === 'https://www.qishuxia.com/' &&
      searchInputs[0]?.fieldName === 'searchkey' &&
      searchInputs[0]?.query === '捞尸人',
    JSON.stringify({ found, searchInputs }),
  );
  const networkWithoutSearch: DownloadNetwork = { fetchPage: async () => '', fetchBytes: async () => ({ bytes: new Uint8Array(), fileName: null }) };
  let missingSearchError = '';
  try {
    await qishuxiaAdapter.search?.({ query: '捞尸人', network: networkWithoutSearch });
  } catch (error) {
    missingSearchError = error instanceof Error ? error.message : String(error);
  }
  check('qishuxia：缺少浏览器搜索能力明确报错', /需要浏览器表单搜索能力/.test(missingSearchError), missingSearchError);
  let emptyQueryError = '';
  try {
    await qishuxiaAdapter.search?.({ query: '  ', network: searchNetwork });
  } catch (error) {
    emptyQueryError = error instanceof Error ? error.message : String(error);
  }
  check('qishuxia：空搜索词报错', /搜索词不能为空/.test(emptyQueryError), emptyQueryError);
  let rateLimitError: unknown = null;
  try {
    await qishuxiaAdapter.search?.({
      query: '捞尸人',
      network: { ...searchNetwork, searchForm: async () => '<html><body>两次搜索的间隔时间不得少于 30 秒</body></html>' },
    });
  } catch (error) {
    rateLimitError = error;
  }
  check(
    'qishuxia：站点搜索限流识别为结构化限流错误',
    rateLimitError instanceof DownloadAdapterError &&
      rateLimitError.kind === 'rate-limit' &&
      rateLimitError.retryAfterSeconds === 30 &&
      /限流/.test(rateLimitError.message) &&
      !/奇书网|qishuxia/.test(rateLimitError.message),
    String(rateLimitError),
  );
  let searchNetworkError: unknown = null;
  try {
    await qishuxiaAdapter.search?.({
      query: '捞尸人',
      network: {
        ...searchNetwork,
        searchForm: async () => {
          throw new Error('browser failed https://www.qishuxia.com/');
        },
      },
    });
  } catch (error) {
    searchNetworkError = error;
  }
  check(
    'qishuxia：搜索网络错误中性化',
    searchNetworkError instanceof DownloadAdapterError &&
      searchNetworkError.kind === 'unavailable' &&
      !/奇书网|qishuxia|https?:/iu.test(searchNetworkError.message),
    String(searchNetworkError),
  );
}

{
  const world = makeFiles();
  const network = makeNetwork({ fileBytes: bookBytes });
  const phases: string[] = [];
  const progressMessages: string[] = [];
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'qishuxia',
    sourceUrl: 'https://www.qishuxia.com/book/181483/',
    files: world.files,
    network: network.network,
    onProgress: (event) => {
      phases.push(event.phase);
      progressMessages.push(event.message);
    },
  });
  const cleaned = world.textMap.get(world.rawPath) ?? '';
  const meta = parseAcquisitionMeta(world.textMap.get(world.metaPath) ?? '');
  check(
    'qishuxia 整本下载：成功并写 .source/.txt/meta',
    outcome.ok &&
      outcome.meta.source === 'qishuxia' &&
      outcome.meta.sourceUrl === 'https://www.qishuxia.com/book/181483/' &&
      outcome.meta.sourceFileName === '诡秘之主.txt' &&
      outcome.meta.sourceSha256 === sha256Bytes(bookBytes) &&
      outcome.meta.rawSha256 === sha256Text(cleaned) &&
      outcome.meta.clean?.ruleVersion === 'raw-clean-v1' &&
      outcome.meta.clean.profileId === 'qishuxia' &&
      outcome.meta.clean.counts.headingNormalized === 2 &&
      outcome.meta.clean.counts.droppedLines === 1 &&
      meta.attempts.length === 1 &&
      meta.attempts[0]?.action === 'download' &&
      meta.attempts[0]?.outcome === 'success' &&
      meta.attempts[0]?.source === 'qishuxia',
    JSON.stringify({ meta, cleaned }),
  );
  check(
    'qishuxia 整本下载：清洗结果正确',
    cleaned.startsWith('第1章 绯红\n正文内容\n第2章 情况\n第二章正文\n') &&
      !cleaned.includes('最快更新阅读') &&
      !cleaned.includes('\r') &&
      world.filesMap.get(world.sourcePath) === bookBytes,
    JSON.stringify(cleaned),
  );
  check(
    'qishuxia 整本下载：请求顺序与进度阶段',
    network.pageRequests.join('|') === 'https://www.qishuxia.com/book/181483/' &&
      network.downloadRequests.length === 1 &&
      network.downloadRequests[0]?.url === 'https://www.qishuxia.com/modules/article/txtarticle.php?id=181483' &&
      network.downloadRequests[0]?.pageUrl === 'https://www.qishuxia.com/book/181483/' &&
      phases.join('|') === 'preparing|book-page|downloading|cleaning|writing' &&
      progressMessages.join('|') === '正在准备获取正文…|正在打开书籍页…|正在获取正文…|正在清洗文本…|正在写入本地文件…' &&
      !/奇书网|qishuxia/iu.test(progressMessages.join('|')),
    JSON.stringify({ network, phases, progressMessages }),
  );
  const sourceBefore = world.filesMap.get(world.sourcePath);
  const rawBefore = world.filesMap.get(world.rawPath);
  const metaBefore = parseAcquisitionMeta(world.textMap.get(world.metaPath) ?? '');
  const failedNetwork = makeNetwork({ fileBytes: bookBytes, failPage: true });
  const failed = await runWebDownload({
    bookId: 'demo',
    source: 'qishuxia',
    sourceUrl: 'https://www.qishuxia.com/book/181483/',
    files: world.files,
    network: failedNetwork.network,
  });
  const metaAfter = parseAcquisitionMeta(world.textMap.get(world.metaPath) ?? '');
  check(
    '下载失败：保留上一版 .source/.txt 与状态，仅追加 failed attempt',
    !failed.ok &&
      world.filesMap.get(world.sourcePath) === sourceBefore &&
      world.filesMap.get(world.rawPath) === rawBefore &&
      metaAfter.rawSha256 === metaBefore.rawSha256 &&
      metaAfter.status === 'unqualified' &&
      metaAfter.attempts.length === 2 &&
      metaAfter.attempts[1]?.outcome === 'failed' &&
      /打开书籍页失败/.test(metaAfter.attempts[1]?.reason ?? '') &&
      !/奇书网|qishuxia|network down/iu.test(metaAfter.attempts[1]?.reason ?? ''),
    JSON.stringify(metaAfter),
  );
  const cleanedBefore = world.textMap.get(world.rawPath);
  const reClean = runCleanFromSource({ bookId: 'demo', files: world.files });
  check(
    'data:clean：用 .source 重跑清洗并保持幂等',
    reClean.ok &&
      reClean.meta?.source === 'qishuxia' &&
      reClean.meta.reason === '已重新清洗，待切章' &&
      reClean.meta.clean?.ruleVersion === 'raw-clean-v1' &&
      world.textMap.get(world.rawPath) === cleanedBefore &&
      world.filesMap.get(world.sourcePath) === sourceBefore,
    JSON.stringify(reClean.meta),
  );
}

{
  const world = makeFiles();
  const failed = await runWebDownload({
    bookId: 'demo',
    source: 'qishuxia',
    sourceUrl: 'https://www.qishuxia.com/book/181483/',
    files: world.files,
    network: makeNetwork({ fileBytes: bookBytes, failBytes: true }).network,
  });
  check(
    '首次下载失败：不写 .source/.txt',
    !failed.ok &&
      !world.filesMap.has(world.sourcePath) &&
      !world.filesMap.has(world.rawPath) &&
      failed.meta.attempts.length === 1 &&
      failed.meta.attempts[0]?.outcome === 'failed' &&
      failed.meta.clean === null,
    JSON.stringify(failed.meta),
  );
  const unknown = await runWebDownload({
    bookId: 'demo',
    source: 'qidian',
    sourceUrl: 'https://www.qidian.com/book/1/',
    files: world.files,
    network: makeNetwork({ fileBytes: bookBytes }).network,
  });
  check(
    '不支持的来源（qidian）被拒绝且不写文件',
    !unknown.ok &&
      /未知下载来源/.test(unknown.error ?? '') &&
      !world.filesMap.has(world.sourcePath) &&
      !world.filesMap.has(world.rawPath),
    String(unknown.error),
  );
}

{
  const world = makeFiles();
  const inputPath = join('C:/mem', '诡秘之主.txt');
  const bytes = encode(' 1 第1章 绯红\n正文\n');
  world.filesMap.set(inputPath, bytes);
  const outcome = runManualImport({ bookId: 'demo', filePath: inputPath, files: world.files });
  check(
    '人工导入：任意文件名、保留 .source 原始字节并清洗 .txt',
    outcome.ok &&
      outcome.meta.source === 'manual' &&
      outcome.meta.sourceFileName === '诡秘之主.txt' &&
      outcome.meta.sourceSha256 === sha256Bytes(bytes) &&
      outcome.meta.rawSha256 === sha256Text('第1章 绯红\n正文\n') &&
      outcome.meta.clean?.profileId === 'generic' &&
      outcome.meta.reason === '已导入，待切章' &&
      world.filesMap.get(world.sourcePath) === bytes &&
      world.textMap.get(world.rawPath) === '第1章 绯红\n正文\n',
    JSON.stringify(outcome.meta),
  );
  const uploadBytes = encode('1 第1章 上传\n内容\n');
  const uploaded = runManualBytesImport({
    bookId: 'demo',
    fileName: '本地.txt',
    bytes: uploadBytes,
    origin: 'upload',
    files: world.files,
  });
  check(
    '上传：标记已上传待切章并更新清洗结果',
    uploaded.ok &&
      uploaded.meta.sourceFileName === '本地.txt' &&
      uploaded.meta.reason === '已上传，待切章' &&
      uploaded.meta.attempts.at(-1)?.action === 'import' &&
      uploaded.meta.attempts.length === 2 &&
      world.textMap.get(world.rawPath) === '第1章 上传\n内容\n',
    JSON.stringify(uploaded.meta),
  );
  const rawBefore = world.filesMap.get(world.rawPath);
  const sourceBefore = world.filesMap.get(world.sourcePath);
  const missingPath = join('C:/mem', 'missing.txt');
  const missing = runManualImport({ bookId: 'demo', filePath: missingPath, files: world.files });
  const metaAfter = readAcquisitionMeta(world.metaPath, (path) => world.textMap.get(path) ?? null);
  check(
    '人工导入失败：保留上一版 .source/.txt 并追加 failed attempt',
    !missing.ok &&
      world.filesMap.get(world.rawPath) === rawBefore &&
      world.filesMap.get(world.sourcePath) === sourceBefore &&
      metaAfter?.attempts.length === 3 &&
      metaAfter.attempts[2]?.outcome === 'failed' &&
      metaAfter.rawSha256 === uploaded.meta.rawSha256,
    JSON.stringify(metaAfter?.attempts),
  );
  const tooLarge = runManualBytesImport({
    bookId: 'demo',
    fileName: 'big.txt',
    bytes: new Uint8Array(DOWNLOAD.maxBytes + 1),
    origin: 'upload',
    files: world.files,
  });
  check(
    '上传大小上限 50MB',
    !tooLarge.ok && /50 MB/.test(tooLarge.error ?? '') && world.filesMap.get(world.sourcePath) === sourceBefore,
    String(tooLarge.error),
  );
  const noSource = makeFiles();
  runManualBytesImport({
    bookId: 'demo',
    fileName: 'with-meta.txt',
    bytes: encode('第1章 有状态\n正文\n'),
    origin: 'import',
    files: noSource.files,
  });
  noSource.filesMap.delete(noSource.sourcePath);
  const noClean = runCleanFromSource({ bookId: 'demo', files: noSource.files });
  check('data:clean：缺少 .source 时失败', !noClean.ok && /原始文件不存在/.test(noClean.error ?? ''), String(noClean.error));
}

{
  let cleanupCalled = false;
  const outcome = await fetchDom('https://example.test/book/', {
    browserPath: 'X:/none.exe',
    spawnFn: async () => ({ code: 0, stdout: '<html>ok</html>', stderr: '' }),
    cleanup: () => {
      cleanupCalled = true;
      const error = new Error('EPERM, Permission denied: temp') as NodeJS.ErrnoException;
      error.code = 'EPERM';
      throw error;
    },
  });
  check('fetchDom：临时 profile 清理失败不覆盖真实结果', cleanupCalled && outcome === '<html>ok</html>', outcome);
}

{
  const world = makeFiles();
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'qishuxia',
    sourceUrl: 'https://www.qishuxia.com/book/181483/',
    files: world.files,
    network: makeNetwork({ fileBytes: bookBytes }).network,
  });
  const meta = parseAcquisitionMeta(world.textMap.get(world.metaPath) ?? '');
  check(
    'meta：写入后可重新读取且字段完整',
    outcome.ok &&
      readAcquisitionMeta(world.metaPath, (path) => world.textMap.get(path) ?? null)?.bookId === 'demo' &&
      meta.sourceSha256 !== null &&
      meta.rawSha256 !== null &&
      meta.clean !== null,
    JSON.stringify(meta),
  );
  const legacy = parseAcquisitionMeta(
    JSON.stringify({
      bookId: 'legacy',
      source: 'qidian',
      sourceUrl: 'https://www.qidian.com/book/1/',
      fetchedAt: '2026-12-15T00:00:00Z',
      rawSha256: null,
      rawFileName: null,
      range: { freeVolume: null, startedAt: null, stoppedAt: null, downloadedChapters: 0, downloadedCharCount: 0, excludedNotices: [], skippedChapters: [] },
      status: 'unqualified',
      reason: '旧状态',
      attempts: [],
    }),
  );
  check(
    'meta：兼容旧本地 meta（缺 clean/sourceSha256，忽略旧抓取范围字段）',
    legacy.source === 'qidian' && legacy.clean === null && legacy.sourceSha256 === null,
    JSON.stringify(legacy),
  );
  check('meta：非法结构被拒绝', throwsWith(() => parseAcquisitionMeta('{"bookId":1}'), /bookId/) === 'ok', '');
}

{
  const world = makeFiles();
  let pageCalls = 0;
  const network: DownloadNetwork = {
    fetchPage: async () => {
      pageCalls += 1;
      if (pageCalls === 1) throw new Error('浏览器超时（30000 ms）');
      return bookPage;
    },
    fetchBytes: async () => ({ bytes: bookBytes, fileName: '重试.txt' }),
  };
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'qishuxia',
    sourceUrl: 'https://www.qishuxia.com/book/346186/',
    files: world.files,
    network,
  });
  check(
    '书籍页打开失败重试一次后成功',
    outcome.ok &&
      pageCalls === 2 &&
      outcome.meta.source === 'qishuxia' &&
      outcome.meta.sourceUrl === 'https://www.qishuxia.com/book/346186/',
    JSON.stringify({ ok: outcome.ok, pageCalls }),
  );
}

{
  const world = makeFiles();
  let pageCalls = 0;
  const network: DownloadNetwork = {
    fetchPage: async () => {
      pageCalls += 1;
      throw new Error('浏览器超时（30000 ms）');
    },
    fetchBytes: async () => ({ bytes: bookBytes, fileName: null }),
  };
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'qishuxia',
    sourceUrl: 'https://www.qishuxia.com/book/346186/',
    files: world.files,
    network,
  });
  check(
    '书籍页连续两次超时失败并区分超时文案',
    !outcome.ok &&
      pageCalls === 2 &&
      outcome.error === '打开书籍页超时，请稍后重试' &&
      !/奇书网|qishuxia|http/iu.test(outcome.error ?? '') &&
      !/奇书网|qishuxia|http/iu.test(outcome.meta.attempts[0]?.reason ?? ''),
    JSON.stringify({ error: outcome.error, pageCalls, meta: outcome.meta.attempts }),
  );
}

{
  const world = makeFiles();
  let pageCalls = 0;
  const network: DownloadNetwork = {
    fetchPage: async () => {
      pageCalls += 1;
      throw new Error('browser exited https://www.qishuxia.com/book/346186/');
    },
    fetchBytes: async () => ({ bytes: bookBytes, fileName: null }),
  };
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'qishuxia',
    sourceUrl: 'https://www.qishuxia.com/book/346186/',
    files: world.files,
    network,
  });
  check(
    '书籍页连续两次非超时失败中性化',
    !outcome.ok && pageCalls === 2 && outcome.error === '打开书籍页失败' && !/奇书网|qishuxia|http/iu.test(outcome.error ?? ''),
    JSON.stringify({ error: outcome.error, pageCalls }),
  );
}

{
  const book = normalizeNhf2tjBookUrl('http://nhf2tj.com/70066530/');
  check(
    'nhf2tj：URL 归一化与校验',
    book.bookId === '70066530' &&
      book.bookUrl === NHF2TJ_BOOK_URL &&
      normalizeNhf2tjBookUrl('https://www.nhf2tj.com/70066530').bookUrl === NHF2TJ_BOOK_URL &&
      throwsWith(() => normalizeNhf2tjBookUrl('https://example.com/70066530/'), /域名不受支持/) === 'ok' &&
      throwsWith(() => normalizeNhf2tjBookUrl('https://www.nhf2tj.com/70066530/123.html'), /路径不匹配/) === 'ok' &&
      throwsWith(() => normalizeNhf2tjBookUrl('https://www.nhf2tj.com/70066530/2/'), /路径不匹配/) === 'ok' &&
      throwsWith(() => normalizeNhf2tjBookUrl('javascript:alert(1)'), /不合法|协议不受支持/) === 'ok',
    JSON.stringify(book),
  );
  const catalogHtml = `<html><body><div id="list"><dl>
    <dd><a href="http://www.nhf2tj.com/70066530/">测试书</a></dd>
    <dd><a href="/70066530/99999999.html">番外 最新章节</a></dd>
    <dd><a href="/70066530/2/">下一页</a></dd>
    <dd><a href="/70066530/74897351.html">第1章 起点</a></dd>
    <dd><a href="/70066530/74897354.html">第2章 二</a></dd>
    <dd><a href="/70066530/74897354.html">第2章 重复</a></dd>
    <dd><a href="https://evil.example/70066530/123.html">外站</a></dd>
    <dd><a href="/70066531/123.html">别的书</a></dd>
    <dd><a href="/70066530/2/">下一页</a></dd>
    <dd><a href="/70066530/74897356.html">第3章 三</a></dd>
  </dl></div></body></html>`;
  const catalog = parseNhf2tjCatalogHtml(catalogHtml, book);
  check(
    'nhf2tj：目录定位第 1 章并跳过顶部最新章节/分页/外链与重复',
    catalog.length === 3 &&
      catalog[0]?.title === '第1章 起点' &&
      catalog[0]?.chapterUrl === 'https://www.nhf2tj.com/70066530/74897351.html' &&
      catalog[1]?.title === '第2章 二' &&
      catalog[1]?.chapterUrl === 'https://www.nhf2tj.com/70066530/74897354.html' &&
      catalog[2]?.title === '第3章 三' &&
      catalog[2]?.chapterUrl === 'https://www.nhf2tj.com/70066530/74897356.html',
    JSON.stringify(catalog),
  );
  check(
    'nhf2tj：目录支持第一章写法并拒绝缺少第 1 章/缺少目录',
    parseNhf2tjCatalogHtml('<div id="list"><a href="/70066530/74897351.html">第一章 起点</a></div>', book).length === 1 &&
      throwsWith(() => parseNhf2tjCatalogHtml('<div id="list"><a href="/70066530/74897354.html">第2章 二</a></div>', book), /没有找到第 1 章/) === 'ok' &&
      throwsWith(() => parseNhf2tjCatalogHtml('<div id="info">无目录</div>', book), /缺少目录/) === 'ok',
    '',
  );
  const limited = parseNhf2tjCatalogHtml(makeNhf2tjBookHtml(35), book);
  check(
    'nhf2tj：目录最多取前 30 章且跳过顶部最新章节',
    limited.length === 30 &&
      limited[0]?.title === '第1章 标题1' &&
      limited[29]?.title === '第30章 标题30' &&
      limited[29]?.chapterUrl === nhf2tjChapterUrl(30),
    JSON.stringify({ length: limited.length, first: limited[0], last: limited.at(-1) }),
  );
  const chapterHtml = `<html><body>
    <div id="nav">首页 目录 上一章</div>
    <h1 class="bookname">第1章 黑缎缠目（1/1）</h1>
    <div id="content"><script>bad()</script><style>.x{}</style><!-- 注释 -->
      <p>炎炎八月。</p>
      <p>滴滴滴――！&amp; &lt;测试&gt;&nbsp;结束</p>
      <br>
      第二行
    </div>
    <div id="booktxt">备用正文</div>
  </body></html>`;
  const parsedChapter = parseNhf2tjChapterHtml(chapterHtml);
  check(
    'nhf2tj：章节标题去后缀并提取正文容器纯文本',
    parsedChapter.title === '第1章 黑缎缠目' &&
      parsedChapter.body === '炎炎八月。\n滴滴滴――！& <测试> 结束\n第二行' &&
      !parsedChapter.body.includes('首页'),
    JSON.stringify(parsedChapter),
  );
  const fallbackChapter = parseNhf2tjChapterHtml('<h1 class="bookname">第2章 备用</h1><div id="booktxt">只有正文<br/>第二段</div>');
  check(
    'nhf2tj：正文容器回退 #booktxt 并处理 br',
    fallbackChapter.title === '第2章 备用' && fallbackChapter.body === '只有正文\n第二段',
    JSON.stringify(fallbackChapter),
  );
  check(
    'nhf2tj：章节缺少标题/正文或正文为空时报错',
    throwsWith(() => parseNhf2tjChapterHtml('<div id="content">正文</div>'), /缺少标题/) === 'ok' &&
      throwsWith(() => parseNhf2tjChapterHtml('<h1 class="bookname">（1/1）</h1><div id="content">正文</div>'), /标题为空/) === 'ok' &&
      throwsWith(() => parseNhf2tjChapterHtml('<h1 class="bookname">第3章</h1><div>正文</div>'), /缺少正文/) === 'ok' &&
      throwsWith(() => parseNhf2tjChapterHtml('<h1 class="bookname">第3章</h1><div id="content"><script>x</script><p> </p></div>'), /正文为空/) === 'ok',
    '',
  );
}

{
  const world = makeFiles();
  const fake = makeNhf2tjNetwork({ chapterCount: 35 });
  const phases: string[] = [];
  const messages: string[] = [];
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'nhf2tj',
    sourceUrl: 'http://nhf2tj.com/70066530',
    files: world.files,
    network: fake.network,
    onProgress: (event) => {
      phases.push(event.phase);
      messages.push(event.message);
    },
  });
  const sourceBytes = world.filesMap.get(world.sourcePath) ?? new Uint8Array();
  const sourceText = new TextDecoder().decode(sourceBytes);
  const cleaned = world.textMap.get(world.rawPath) ?? '';
  check(
    'nhf2tj：获取前 30 章拼接为 .source 并经 generic 清洗写入',
    outcome.ok &&
      outcome.meta.source === 'nhf2tj' &&
      outcome.meta.sourceUrl === NHF2TJ_BOOK_URL &&
      outcome.meta.sourceFileName === null &&
      outcome.meta.sourceSha256 === sha256Bytes(sourceBytes) &&
      outcome.meta.rawSha256 === sha256Text(cleaned) &&
      outcome.meta.clean?.profileId === 'generic' &&
      outcome.meta.reason === '已获取并清洗，待切章' &&
      sourceText.startsWith('第1章 标题1\n第1章正文\n\n第2章 标题2') &&
      sourceText.includes('第30章 标题30\n第30章正文') &&
      !sourceText.includes('第31章') &&
      cleaned.includes('第1章 标题1') &&
      cleaned.includes('第30章 标题30') &&
      !cleaned.includes('第31章') &&
      !/年后小说网|nhf2tj/iu.test(outcome.meta.reason),
    JSON.stringify({ meta: outcome.meta, sourceStart: sourceText.slice(0, 120), cleanedStart: cleaned.slice(0, 120) }),
  );
  check(
    'nhf2tj：逐章请求与每次请求前限速 sleep',
    fake.requests.length === 31 &&
      fake.requests[0] === NHF2TJ_BOOK_URL &&
      fake.requests[1] === nhf2tjChapterUrl(1) &&
      fake.requests[30] === nhf2tjChapterUrl(30) &&
      fake.sleeps.length === 30 &&
      fake.sleeps.every((ms) => ms === 3000),
    JSON.stringify({ count: fake.requests.length, sleeps: fake.sleeps.length, first: fake.requests.slice(0, 3) }),
  );
  check(
    'nhf2tj：进度阶段与通用文案不变',
    phases.join('|') === 'preparing|book-page|downloading|cleaning|writing' &&
      messages.join('|') === '正在准备获取正文…|正在打开书籍页…|正在获取正文…|正在清洗文本…|正在写入本地文件…' &&
      !/年后小说网|nhf2tj|https?:/iu.test(messages.join('|')),
    JSON.stringify({ phases, messages }),
  );
}

{
  const world = makeFiles();
  const fake = makeNhf2tjNetwork({ chapterCount: 2, failBookTimes: 1, bookError: '超时 30000 ms https://www.nhf2tj.com/70066530/' });
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'nhf2tj',
    sourceUrl: NHF2TJ_BOOK_URL,
    files: world.files,
    network: fake.network,
  });
  check(
    'nhf2tj：书籍页打开失败重试一次并成功',
    outcome.ok &&
      fake.bookAttempts === 2 &&
      fake.requests.length === 4 &&
      fake.sleeps.join(',') === '3000,3000,3000' &&
      outcome.meta.source === 'nhf2tj',
    JSON.stringify({ ok: outcome.ok, bookAttempts: fake.bookAttempts, requests: fake.requests, sleeps: fake.sleeps }),
  );
}

{
  const world = makeFiles();
  const fake = makeNhf2tjNetwork({ chapterCount: 2, failBookTimes: 2, bookError: '超时 30000 ms https://www.nhf2tj.com/70066530/' });
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'nhf2tj',
    sourceUrl: NHF2TJ_BOOK_URL,
    files: world.files,
    network: fake.network,
  });
  check(
    'nhf2tj：书籍页连续超时失败并中性化文案',
    !outcome.ok &&
      outcome.error === '打开书籍页超时，请稍后重试' &&
      fake.bookAttempts === 2 &&
      fake.sleeps.join(',') === '3000' &&
      !/年后小说网|nhf2tj|https?:/iu.test(outcome.error ?? '') &&
      !/年后小说网|nhf2tj|https?:/iu.test(outcome.meta.attempts[0]?.reason ?? '') &&
      !world.filesMap.has(world.sourcePath) &&
      !world.filesMap.has(world.rawPath),
    JSON.stringify({ error: outcome.error, attempts: outcome.meta.attempts, sleeps: fake.sleeps }),
  );
}

{
  const world = makeFiles();
  const fake = makeNhf2tjNetwork({ chapterCount: 2, failBookTimes: 1, bookError: '429 rate limit https://www.nhf2tj.com/70066530/' });
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'nhf2tj',
    sourceUrl: NHF2TJ_BOOK_URL,
    files: world.files,
    network: fake.network,
  });
  check(
    'nhf2tj：限流识别为结构化错误且不重试',
    !outcome.ok &&
      outcome.errorKind === 'rate-limit' &&
      outcome.retryAfterSeconds === 60 &&
      fake.bookAttempts === 1 &&
      fake.sleeps.length === 0 &&
      /限流/.test(outcome.error ?? '') &&
      !/年后小说网|nhf2tj|https?:/iu.test(outcome.error ?? ''),
    JSON.stringify({ error: outcome.error, kind: outcome.errorKind, retry: outcome.retryAfterSeconds }),
  );
}

{
  const world = makeFiles();
  const fake = makeNhf2tjNetwork({ chapterCount: 2, failChapter: 1, failChapterTimes: 1, chapterError: 'fetch failed https://www.nhf2tj.com/70066530/74897351.html' });
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'nhf2tj',
    sourceUrl: NHF2TJ_BOOK_URL,
    files: world.files,
    network: fake.network,
  });
  check(
    'nhf2tj：单章失败重试一次并继续后续章节',
    outcome.ok &&
      fake.chapterAttempts.get(1) === 2 &&
      fake.chapterAttempts.get(2) === 1 &&
      fake.requests.length === 4 &&
      fake.sleeps.join(',') === '3000,3000,3000' &&
      outcome.meta.source === 'nhf2tj' &&
      (world.textMap.get(world.rawPath) ?? '').includes('第2章 标题2'),
    JSON.stringify({ ok: outcome.ok, attempts: [...fake.chapterAttempts.entries()], requests: fake.requests, sleeps: fake.sleeps }),
  );
}

{
  const world = makeFiles();
  const fake = makeNhf2tjNetwork({ chapterCount: 2, failChapter: 2 });
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'nhf2tj',
    sourceUrl: NHF2TJ_BOOK_URL,
    files: world.files,
    network: fake.network,
  });
  check(
    'nhf2tj：章节连续失败整次失败、不写半成品且文案中性',
    !outcome.ok &&
      outcome.error === '获取开头第 2 章失败' &&
      fake.chapterAttempts.get(2) === 2 &&
      fake.requests.length === 4 &&
      fake.sleeps.length === 3 &&
      outcome.meta.attempts.length === 1 &&
      outcome.meta.attempts[0]?.reason === '获取开头第 2 章失败' &&
      outcome.meta.reason === '获取失败：获取开头第 2 章失败' &&
      !/年后小说网|nhf2tj|https?:|74897354/iu.test(outcome.meta.reason) &&
      !world.filesMap.has(world.sourcePath) &&
      !world.filesMap.has(world.rawPath),
    JSON.stringify({ error: outcome.error, meta: outcome.meta, attempts: [...fake.chapterAttempts.entries()] }),
  );
}

{
  const world = makeFiles();
  const bytes = encode('第1章 旧\n旧正文\n');
  runManualBytesImport({ bookId: 'demo', fileName: '旧.txt', bytes, origin: 'import', files: world.files });
  const sourceBefore = world.filesMap.get(world.sourcePath);
  const rawBefore = world.filesMap.get(world.rawPath);
  const metaBefore = parseAcquisitionMeta(world.textMap.get(world.metaPath) ?? '');
  const fake = makeNhf2tjNetwork({ chapterCount: 2, failChapter: 2 });
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'nhf2tj',
    sourceUrl: NHF2TJ_BOOK_URL,
    files: world.files,
    network: fake.network,
  });
  const metaAfter = parseAcquisitionMeta(world.textMap.get(world.metaPath) ?? '');
  check(
    'nhf2tj：失败保留上一版 .source/.txt 与状态，仅追加 failed attempt',
    !outcome.ok &&
      world.filesMap.get(world.sourcePath) === sourceBefore &&
      world.filesMap.get(world.rawPath) === rawBefore &&
      metaAfter.source === 'manual' &&
      metaAfter.sourceUrl === null &&
      metaAfter.attempts.length === 2 &&
      metaAfter.attempts[1]?.outcome === 'failed' &&
      metaAfter.attempts[1]?.reason === '获取开头第 2 章失败' &&
      metaAfter.rawSha256 === metaBefore.rawSha256 &&
      !/年后小说网|nhf2tj|https?:|74897354/iu.test(metaAfter.attempts[1]?.reason ?? ''),
    JSON.stringify({ metaAfter, metaBefore }),
  );
}

{
  const world = makeFiles();
  const fake = makeNhf2tjNetwork({
    chapterCount: 2,
    chapterHtml: (chapterNumber) =>
      chapterNumber === 1
        ? '<h1 class="bookname">第1章 标题1（1/1）</h1><div id="content"></div>'
        : makeNhf2tjChapterHtml(chapterNumber),
  });
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'nhf2tj',
    sourceUrl: NHF2TJ_BOOK_URL,
    files: world.files,
    network: fake.network,
  });
  check(
    'nhf2tj：章节解析为空重试一次仍失败后整次失败',
    !outcome.ok &&
      outcome.error === '获取开头第 1 章失败' &&
      fake.chapterAttempts.get(1) === 2 &&
      fake.sleeps.length === 2 &&
      !world.filesMap.has(world.sourcePath) &&
      !world.filesMap.has(world.rawPath),
    JSON.stringify({ error: outcome.error, attempts: [...fake.chapterAttempts.entries()], sleeps: fake.sleeps }),
  );
}

{
  const world = makeFiles();
  const body = '测'.repeat(2800);
  const fake = makeNhf2tjNetwork({
    chapterCount: 30,
    chapterHtml: (chapterNumber) => `<h1 class="bookname">第${chapterNumber}章 标题${chapterNumber}（1/1）</h1><div id="content"><p>${body}</p></div>`,
  });
  const outcome = await runWebDownload({
    bookId: 'demo',
    source: 'nhf2tj',
    sourceUrl: NHF2TJ_BOOK_URL,
    files: world.files,
    network: fake.network,
  });
  const cleaned = world.textMap.get(world.rawPath) ?? '';
  const { report } = runSplit({ buffer: encode(cleaned), rawFileName: 'demo.txt' });
  check(
    'nhf2tj：30 章前缀经 raw 清洗后通过切章与样本判据',
    outcome.ok &&
      report.counts.chapters === 30 &&
      report.counts.sampleChapters === 30 &&
      report.failures.length === 0 &&
      report.sample.qualified &&
      report.chars.rawNonWhitespace >= 84000 &&
      report.chars.rawNonWhitespace < 100000,
    JSON.stringify({ ok: outcome.ok, counts: report.counts, failures: report.failures, sample: report.sample, chars: report.chars.rawNonWhitespace }),
  );
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
