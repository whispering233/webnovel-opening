import type { DownloadSourceAdapter } from './types.ts';

export const normalizeQishuxiaBookUrl = (input: string): { bookId: string; bookUrl: string } => {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error(`qishuxia 书籍页地址不合法：${input}`);
  }
  if (!/(^|\.)qishuxia\.com$/iu.test(url.hostname)) {
    throw new Error(`只接受 qishuxia.com 的书籍页地址：${input}`);
  }
  const match = /^\/book\/(\d+)\/?$/u.exec(url.pathname);
  if (!match?.[1]) throw new Error(`qishuxia 书籍页地址路径不匹配：${input}`);
  const bookId = match[1];
  return { bookId, bookUrl: `https://www.qishuxia.com/book/${bookId}/` };
};

export const extractQishuxiaTxtUrl = (html: string, baseUrl: string): string => {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new Error(`qishuxia 书籍页地址不合法：${baseUrl}`);
  }
  for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/giu)) {
    const attrs = anchor[1] ?? '';
    const href = /href=["']([^"']+)["']/iu.exec(attrs)?.[1];
    if (!href || !/txtarticle\.php/iu.test(href)) continue;
    let resolved: URL;
    try {
      resolved = new URL(href, base);
    } catch {
      continue;
    }
    if (!/(^|\.)qishuxia\.com$/iu.test(resolved.hostname)) continue;
    return resolved.toString();
  }
  throw new Error('qishuxia 书籍页没有找到 TXT 下载链接');
};

export const qishuxiaAdapter: DownloadSourceAdapter = {
  id: 'qishuxia',
  label: '奇书网（整本 TXT）',
  cleanProfileId: 'qishuxia',
  fetchDocument: async ({ sourceUrl, network, onProgress }) => {
    const { bookUrl } = normalizeQishuxiaBookUrl(sourceUrl);
    onProgress?.({ phase: 'book-page', message: '正在打开奇书网书籍页…' });
    const html = await network.fetchPage(bookUrl);
    const txtUrl = extractQishuxiaTxtUrl(html, bookUrl);
    onProgress?.({ phase: 'downloading', message: '正在下载整本 TXT…' });
    const downloaded = await network.fetchBytes({ url: txtUrl, pageUrl: bookUrl });
    if (downloaded.bytes.length === 0) throw new Error('qishuxia 整本 TXT 下载结果为空');
    return { bytes: downloaded.bytes, fileName: downloaded.fileName, sourceUrl: bookUrl };
  },
};
