import { runSplit } from './pipeline.ts';

const GB18030_SAMPLE = Buffer.from(
  'tdox1cIgsuLK1LHqzOIxCtXiysfSu7j208PT2tHp1qSx4MLrzL2y4rXEsuLK1LbOwuSjrLK7uqzIzrrO1ebKtdf3xrfE2sjdoaMK1eLKx9K7uPbTw9Pa0enWpLHgwuvMvbLitcSy4srUts7C5KOssru6rMjOus7V5sq11/fGt8TayN2howrV4srH0ru49tPD09rR6dakseDC68y9suK1xLLiytS2zsLko6yyu7qsyM66ztXmyrXX98a3xNrI3aGjCtXiysfSu7j208PT2tHp1qSx4MLrzL2y4rXEsuLK1LbOwuSjrLK7uqzIzrrO1ebKtdf3xrfE2sjdoaMKCrXaMtXCILLiytSx6sziMgrV4srH0ru49tPD09rR6dakseDC68y9suK1xLLiytS2zsLko6yyu7qsyM66ztXmyrXX98a3xNrI3aGjCtXiysfSu7j208PT2tHp1qSx4MLrzL2y4rXEsuLK1LbOwuSjrLK7uqzIzrrO1ebKtdf3xrfE2sjdoaMK1eLKx9K7uPbTw9Pa0enWpLHgwuvMvbLitcSy4srUts7C5KOssru6rMjOus7V5sq11/fGt8TayN2howrV4srH0ru49tPD09rR6dakseDC68y9suK1xLLiytS2zsLko6yyu7qsyM66ztXmyrXX98a3xNrI3aGjCgq12jPVwiCy4srUserM4jMK1eLKx9K7uPbTw9Pa0enWpLHgwuvMvbLitcSy4srUts7C5KOssru6rMjOus7V5sq11/fGt8TayN2howrV4srH0ru49tPD09rR6dakseDC68y9suK1xLLiytS2zsLko6yyu7qsyM66ztXmyrXX98a3xNrI3aGjCtXiysfSu7j208PT2tHp1qSx4MLrzL2y4rXEsuLK1LbOwuSjrLK7uqzIzrrO1ebKtdf3xrfE2sjdoaMK1eLKx9K7uPbTw9Pa0enWpLHgwuvMvbLitcSy4srUts7C5KOssru6rMjOus7V5sq11/fGt8TayN2howoK',
  'base64',
);

const PARAGRAPH = '这是用于自测的构造文本，不含任何真实作品内容，仅用于验证切章与判据。';

const buildText = (chapterCount: number, bodyChars: number): string => {
  const parts: string[] = [];
  const repeat = Math.max(1, Math.ceil(bodyChars / PARAGRAPH.length));
  for (let index = 1; index <= chapterCount; index += 1) {
    parts.push(`第${index}章 测试章节${index}`);
    parts.push(PARAGRAPH.repeat(repeat));
    parts.push('');
  }
  return parts.join('\n');
};

const toBuffer = (text: string): Uint8Array => new TextEncoder().encode(text);

type CaseResult = { name: string; ok: boolean; detail: string };

const results: CaseResult[] = [];

const check = (name: string, condition: boolean, detail = ''): void => {
  results.push({ name, ok: condition, detail });
};

// 1) UTF-8 干净样本：8 项判据全过
{
  const { report, files } = runSplit({ buffer: toBuffer(buildText(5, 2000)), rawFileName: 'clean.txt' });
  check('utf8-clean 章数', report.counts.chapters === 5, String(report.counts.chapters));
  check('utf8-clean 编码', report.encoding === 'utf-8', report.encoding);
  check('utf8-clean 样本文件数', files.length === 5, String(files.length));
  const failed = report.judgments.filter((item) => item.status === 'fail');
  check('utf8-clean 判据全过', failed.length === 0, failed.map((item) => item.id).join(','));
  check('utf8-clean 守恒', report.chars.conservationError === 0, String(report.chars.conservationError));
  check('utf8-clean 标题', files[0]?.content.startsWith('第1章 测试章节1') === true, files[0]?.content.slice(0, 12) ?? '');
}

// 2) 同一输入重跑，指纹一致
{
  const buffer = toBuffer(buildText(3, 1200));
  const first = runSplit({ buffer, rawFileName: 'same.txt' });
  const second = runSplit({ buffer, rawFileName: 'same.txt' });
  check(
    '重跑指纹一致',
    first.chapters.map((c) => c.sha256).join('|') === second.chapters.map((c) => c.sha256).join('|') &&
      first.chapters.length > 0,
  );
}

// 3) CRLF 与 LF 指纹一致
{
  const lf = buildText(3, 1200);
  const crlf = lf.replace(/\n/g, '\r\n');
  const a = runSplit({ buffer: toBuffer(lf), rawFileName: 'lf.txt' });
  const b = runSplit({ buffer: toBuffer(crlf), rawFileName: 'crlf.txt' });
  check('CRLF 指纹不变', a.files.map((f) => f.content).join('|') === b.files.map((f) => f.content).join('|'));
}

// 4) GB18030 探测
{
  const { report, files } = runSplit({ buffer: GB18030_SAMPLE, rawFileName: 'gb.txt' });
  check('gb18030 编码', report.encoding === 'gb18030', `${report.encoding}/${report.detectedBy}`);
  check('gb18030 章数', report.counts.chapters === 3, String(report.counts.chapters));
  check('gb18030 标题', files[0]?.content.startsWith('第1章') === true, files[0]?.content.slice(0, 8) ?? '');
  check('gb18030 守恒', report.chars.conservationError === 0, String(report.chars.conservationError));
}

// 5) 卷首目录被排除
{
  const toc = Array.from({ length: 6 }, (_, i) => `第${i + 1}章 目录条目`).join('\n');
  const body = buildText(4, 2000);
  const { report } = runSplit({ buffer: toBuffer(`${toc}\n\n${body}`), rawFileName: 'toc.txt' });
  const tocRejected = report.candidates.filter((item) => item.reasonCode === 'toc').length;
  check('目录被排除', tocRejected >= 6, `toc=${tocRejected}`);
  check('目录后章数', report.counts.chapters === 4, String(report.counts.chapters));
}

// 6) 广告行与 URL 行被丢弃
{
  const dirty = [
    '第1章 测试章节1',
    PARAGRAPH.repeat(40),
    '天才一秒记住本站地址 m.example.com',
    'https://ad.example.com/novel/123',
    '------章节内容开始-------',
    '第2章 测试章节2',
    PARAGRAPH.repeat(40),
  ].join('\n');
  const { report } = runSplit({ buffer: toBuffer(dirty), rawFileName: 'dirty.txt' });
  check('脏行被丢弃', report.counts.droppedLines >= 3, `dropped=${report.counts.droppedLines}`);
  check('脏样本章数', report.counts.chapters === 2, String(report.counts.chapters));
  check('脏样本守恒', report.chars.conservationError === 0, String(report.chars.conservationError));
}

// 7) 全角数字标题
{
  const text = buildText(3, 1200).replace(/第(\d)章/g, (_, d: string) => `第${'０１２３４５６７８９'[Number(d)] ?? d}章`);
  const { report } = runSplit({ buffer: toBuffer(text), rawFileName: 'fullwidth.txt' });
  check('全角数字章数', report.counts.chapters === 3, String(report.counts.chapters));
}

// 8) UTF-16BE 明确报错
{
  let thrown = '';
  try {
    runSplit({ buffer: new Uint8Array([0xfe, 0xff, 0x00, 0x41]), rawFileName: 'be.txt' });
  } catch (error) {
    thrown = (error as Error).message;
  }
  check('UTF-16BE 明确报错', thrown.includes('UTF-16BE'), thrown);
}

// 9) 标题行自带正文的单行章必须保留
{
  const text = ['第1章 甲', PARAGRAPH.repeat(30), '第2章 乙 全章只有这一行', '第3章 丙', PARAGRAPH.repeat(30)].join('\n');
  const { report } = runSplit({ buffer: toBuffer(text), rawFileName: 'sameline.txt' });
  check('标题自带正文保留', report.counts.chapters === 3, String(report.counts.chapters));
}

// 10) 重复标题造成的空章被跳过
{
  const text = ['第1章 甲', '第1章 甲', PARAGRAPH.repeat(30), '第2章 乙', PARAGRAPH.repeat(30)].join('\n');
  const { report } = runSplit({ buffer: toBuffer(text), rawFileName: 'dup.txt' });
  check(
    '重复标题空章跳过',
    report.counts.chapters === 2 && report.counts.skippedEmptyHeadings === 1,
    `${report.counts.chapters}/${report.counts.skippedEmptyHeadings}`,
  );
}

// 11) splitPolicy.excludedLines 生效
{
  const text = buildText(3, 2000);
  const lines = text.split('\n');
  const target = lines.findIndex((line) => line.startsWith('第2章')) + 1;
  const { report } = runSplit({
    buffer: toBuffer(text),
    rawFileName: 'policy.txt',
    policy: { dropLeadingLines: 0, excludedLines: [target], manualBoundaries: [] },
  });
  check('excludedLines 生效', report.counts.chapters === 2, String(report.counts.chapters));
}

// 12) 首章超采样上限时 sample-cap 必失败
{
  const text = buildText(1, 120000);
  const { report } = runSplit({ buffer: toBuffer(text), rawFileName: 'huge.txt' });
  const cap = report.judgments.find((item) => item.id === 'sample-cap');
  check('sample-cap 拦截超限', cap?.status === 'fail', `${cap?.status} ${cap?.value}`);
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
