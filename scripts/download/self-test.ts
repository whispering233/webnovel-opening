import { join } from 'node:path';
import { parseAcquisitionMeta, readAcquisitionMeta } from '../acquisition-meta.ts';
import { fetchDom } from '../collect/browser.ts';
import { runSplit } from '../split/pipeline.ts';
import { runCleanFromSource, runManualBytesImport, runManualImport, runWebDownload, type DownloadFileDeps } from './book.ts';
import { sha256Bytes, sha256Text } from './common.ts';
import { DOWNLOAD } from './config.ts';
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
    DOWNLOAD_SOURCE_ADAPTERS.length === 1 &&
      listDownloadSources()[0]?.id === 'qishuxia' &&
      listDownloadSources()[0]?.label === '奇书网' &&
      listDownloadSources()[0]?.searchable === true &&
      resolveDownloadSource('qishuxia').cleanProfileId === 'qishuxia' &&
      qishuxiaAdapter.searchCooldownMs === 30_000 &&
      hasSearchableDownloadSource() &&
      listSearchableDownloadSources()[0]?.searchCooldownMs === 30_000 &&
      qishuxiaAdapter.matchUrl('https://www.qishuxia.com/book/181483/') &&
      qishuxiaAdapter.matchUrl('https://qishuxia.com/book/181483') &&
      !qishuxiaAdapter.matchUrl('https://www.qishuxia.com/read/181483/') &&
      !qishuxiaAdapter.matchUrl('https://example.com/book/181483/') &&
      resolveDownloadSourceByUrl('https://www.qishuxia.com/book/181483/')?.id === 'qishuxia' &&
      resolveDownloadSourceByUrl('https://www.nhf2tj.com/70066530/') === null &&
      resolveDownloadSourceByUrl('https://example.com/book/181483/') === null &&
      throwsWith(() => resolveDownloadSource('nhf2tj'), /未知下载来源/) === 'ok' &&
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
      progressMessages.join('|') === '正在准备下载…|正在打开书籍页…|正在下载整本 TXT…|正在清洗文本…|正在写入本地文件…' &&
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
  const world = makeFiles();
  const chapterBody = '测'.repeat(2800);
  const combined = `${Array.from({ length: 30 }, (_, index) => `第${index + 1}章 标题${index + 1}\n${chapterBody}`).join('\n\n')}\n`;
  const outcome = runManualBytesImport({
    bookId: 'demo',
    fileName: '合成.txt',
    bytes: encode(combined),
    origin: 'import',
    files: world.files,
  });
  const cleaned = world.textMap.get(world.rawPath) ?? '';
  const { report } = runSplit({ buffer: encode(cleaned), rawFileName: 'demo.txt' });
  check(
    'raw 清洗后 30 章合成文本通过切章与样本判据',
    outcome.ok &&
      outcome.meta.source === 'manual' &&
      outcome.meta.reason === '已导入，待切章' &&
      report.counts.chapters === 30 &&
      report.counts.sampleChapters === 30 &&
      report.failures.length === 0 &&
      report.sample.qualified &&
      report.chars.rawNonWhitespace >= 84000 &&
      report.chars.rawNonWhitespace < 100000,
    JSON.stringify({ ok: outcome.ok, counts: report.counts, failures: report.failures, sample: report.sample }),
  );
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
