import {
  RAW_CLEAN_RULE_VERSION,
  decodeRawBuffer,
  runRawCleaning,
  type RawCleanReport,
} from './index.ts';

const results: Array<{ ok: boolean; name: string; detail: string }> = [];

const check = (name: string, ok: boolean, detail = ''): void => {
  results.push({ ok, name, detail });
};

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const throwsWith = (fn: () => unknown, pattern: RegExp): string => {
  try {
    fn();
    return 'not thrown';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return pattern.test(message) ? 'ok' : message;
  }
};

const ruleHit = (report: RawCleanReport, id: string): number =>
  report.ruleHits.find((hit) => hit.id === id)?.hits ?? 0;

const gbk = Uint8Array.from([0xc9, 0xf1, 0xb3, 0xe8, 0xb9, 0xa9, 0xd3, 0xa6, 0xc9, 0xcc]);
const gbkDecoded = decodeRawBuffer(gbk);
check(
  'GBK 解码与探测',
  gbkDecoded.text === '神宠供应商' && gbkDecoded.encoding === 'gb18030' && gbkDecoded.detectedBy === 'gb18030-fallback',
  JSON.stringify(gbkDecoded),
);
const forced = runRawCleaning({ bytes: gbk, forcedEncoding: 'gb18030' });
check(
  '编码覆盖 --encoding',
  forced.report.encoding === 'gb18030' && forced.report.detectedBy === 'cli-override' && forced.text === '神宠供应商\n',
  JSON.stringify(forced.report),
);
check('非法编码覆盖被拒绝', throwsWith(() => runRawCleaning({ bytes: gbk, forcedEncoding: 'big5' as never }), /不支持的编码/) === 'ok', '');

const crlf = runRawCleaning({ bytes: encode('\uFEFF第1章 开始\r\r\n正文\u200B内容\r\n') });
check(
  'CRCRLF / BOM / 零宽字符归一',
  crlf.text === '第1章 开始\n正文内容\n' && crlf.report.encoding === 'utf-8' && crlf.report.detectedBy === 'bom',
  JSON.stringify({ text: crlf.text, report: crlf.report }),
);

const dirty = [
  '第1章 开始',
  '他继续阅读着手中的信，没有抬头。',
  '天才一秒记住本站地址 m.example.com',
  'https://ad.example.com/novel/123',
  '------章节内容开始-------',
  '目录',
  '最快更新阅读，请访问 请收藏本站阅读最新小说!',
  '第2章 继续',
  '正文段落',
].join('\n');
const dirtyResult = runRawCleaning({ bytes: encode(dirty) });
check(
  '通用规则整行删除与正文反例',
  dirtyResult.report.counts.droppedLines === 5 &&
    dirtyResult.text.includes('他继续阅读着手中的信，没有抬头。') &&
    !dirtyResult.text.includes('天才一秒记住') &&
    !dirtyResult.text.includes('ad.example.com') &&
    !dirtyResult.text.includes('------') &&
    !dirtyResult.text.includes('目录') &&
    !dirtyResult.text.includes('最快更新阅读') &&
    ruleHit(dirtyResult.report, 'ad-reader-line') === 1 &&
    ruleHit(dirtyResult.report, 'url-only-line') === 1 &&
    ruleHit(dirtyResult.report, 'separator-line') === 1 &&
    ruleHit(dirtyResult.report, 'nav-line') === 1 &&
    ruleHit(dirtyResult.report, 'ad-site-line') === 1,
  JSON.stringify({ text: dirtyResult.text, report: dirtyResult.report }),
);

const longLine = `${'甲'.repeat(90)}（本章未完，请点击下一页继续阅读）${'乙'.repeat(20)}`;
const inlineResult = runRawCleaning({ bytes: encode(longLine) });
check(
  '行内短串替换与计数',
  !inlineResult.text.includes('本章未完') &&
    inlineResult.text.includes('甲'.repeat(90)) &&
    inlineResult.text.includes('乙'.repeat(20)) &&
    inlineResult.report.counts.inlineRemovedChars > 0 &&
    ruleHit(inlineResult.report, 'inline-next-page') === 1,
  JSON.stringify({ text: inlineResult.text, report: inlineResult.report }),
);

const headingInput = [
  ' 1 第1章 绯红',
  '正文一',
  '2 第2章 情况',
  '正文二',
  '3 第一章 中文',
  '正文三',
  '第4章 已是标题',
  '前言 1 第1章 不是标题',
].join('\n');
const headingResult = runRawCleaning({ bytes: encode(headingInput) });
const headingLines = headingResult.text.split('\n');
check(
  '标题序号前缀规范化',
  headingLines[0] === '第1章 绯红' &&
    headingLines[2] === '第2章 情况' &&
    headingLines[4] === '第一章 中文' &&
    headingLines[6] === '第4章 已是标题' &&
    headingLines[7] === '前言 1 第1章 不是标题' &&
    headingResult.report.counts.headingNormalized === 3 &&
    ruleHit(headingResult.report, 'heading-ordinal-prefix') === 3,
  JSON.stringify({ lines: headingLines, report: headingResult.report }),
);

const layeredInput = '第1章 开始\n奇书网 某书 最新章节\n正文\n';
const genericLayered = runRawCleaning({ bytes: encode(layeredInput), source: 'manual' });
const qishuxiaLayered = runRawCleaning({ bytes: encode(layeredInput), source: 'qishuxia' });
check(
  '来源 profile 分层',
  genericLayered.report.profileId === 'generic' &&
    genericLayered.text.includes('奇书网 某书 最新章节') &&
    genericLayered.report.counts.droppedLines === 0 &&
    qishuxiaLayered.report.profileId === 'qishuxia' &&
    !qishuxiaLayered.text.includes('奇书网') &&
    qishuxiaLayered.report.counts.droppedLines === 1 &&
    ruleHit(qishuxiaLayered.report, 'qishuxia-site-line') === 1,
  JSON.stringify({ generic: genericLayered.report, qishuxia: qishuxiaLayered.report }),
);

const first = runRawCleaning({ bytes: encode(layeredInput), source: 'qishuxia' });
const second = runRawCleaning({ bytes: encode(first.text), source: 'qishuxia' });
check(
  '幂等性',
  second.text === first.text &&
    second.report.counts.droppedLines === 0 &&
    second.report.counts.inlineRemovedChars === 0 &&
    second.report.counts.headingNormalized === 0 &&
    second.report.ruleHits.length === 0,
  JSON.stringify({ first: first.text, second: second.text, report: second.report }),
);

check(
  '报告版本与非零命中',
  dirtyResult.report.ruleVersion === RAW_CLEAN_RULE_VERSION &&
    dirtyResult.report.ruleVersion === 'raw-clean-v1' &&
    dirtyResult.report.ruleHits.every((hit) => hit.hits > 0),
  JSON.stringify(dirtyResult.report),
);
check(
  '未知 profile 被拒绝',
  throwsWith(() => runRawCleaning({ bytes: encode('正文'), profileId: 'no-such-profile' }), /未知 raw 清洗 profile/) === 'ok',
  '',
);
const similarWords = runRawCleaning({ bytes: encode('他继续阅读着手中的信，没有低头。\n她打开了笔趣阁的网页。\n') });
check(
  '正文行含相似词不被删除',
  similarWords.text.includes('他继续阅读着手中的信，没有低头。') && similarWords.text.includes('她打开了笔趣阁的网页。'),
  JSON.stringify(similarWords.text),
);

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
