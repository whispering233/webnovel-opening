import { parseArgs } from './cli.ts';
import { LIMITS, planSampleWrites, runSplit, selectSample } from './pipeline.ts';
import { computeChapterMetrics } from './metrics.ts';
import { cleanLines } from './text.ts';
import { detectCandidates, parseChineseNumber } from './titles.ts';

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

// 1) UTF-8 干净样本：达到 30 章 OR 判据，全部判据通过
{
  const { report, files } = runSplit({ buffer: toBuffer(buildText(30, 2000)), rawFileName: 'clean.txt' });
  check('utf8-clean 章数', report.counts.chapters === 30, String(report.counts.chapters));
  check('utf8-clean 编码', report.encoding === 'utf-8', report.encoding);
  check('utf8-clean 样本文件数', files.length === 30, String(files.length));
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

// 4) 非 UTF-8 输入被拒绝（编码探测属于 raw 清洗管线）
{
  let thrown = "";
  try {
    runSplit({ buffer: new Uint8Array([0xff, 0xfe, 0x00]), rawFileName: "bad.txt" });
  } catch (error) {
    thrown = (error as Error).message;
  }
  check('非 UTF-8 底稿明确拒绝', thrown.includes('UTF-8 底稿'), thrown);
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

// 6) 样本前缀之后的尾部不参与判据与统计
{
  const head = buildText(30, 2000);
  const tail = [
    "第1章 重复标题",
    PARAGRAPH.repeat(5),
    "第1章 重复标题",
    PARAGRAPH.repeat(5),
    "第1章 重复标题",
    PARAGRAPH.repeat(5),
  ].join("\n");
  const full = head + "\n" + tail;
  const { report } = runSplit({ buffer: toBuffer(full), rawFileName: "tail.txt" });
  check('尾部乱序不计入章数', report.counts.chapters === 30, String(report.counts.chapters));
  check('尾部重复标题不影响判据', report.failures.length === 0 && report.chapterStats.duplicateTitles.length === 0, report.failures.join('|'));
  check('尾部不计入前缀字数', report.chars.rawNonWhitespace < full.replace(/\s/gu, '').length, String(report.chars.rawNonWhitespace));
}

// 7) 全角数字标题
{
  const text = buildText(3, 1200).replace(/第(\d)章/g, (_, d: string) => `第${'０１２３４５６７８９'[Number(d)] ?? d}章`);
  const { report } = runSplit({ buffer: toBuffer(text), rawFileName: 'fullwidth.txt' });
  check('全角数字章数', report.counts.chapters === 3, String(report.counts.chapters));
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

// 13) 中文数字：廿/卅 按乘数归一，干 作 千 的错字；正则字符类与解析表必须同步
{
  check('parseChineseNumber 廿三', parseChineseNumber('廿三') === 23, String(parseChineseNumber('廿三')));
  check('parseChineseNumber 卅五', parseChineseNumber('卅五') === 35, String(parseChineseNumber('卅五')));
  const candidates = detectCandidates(cleanLines(['第廿三章 甲', '第卅五章 乙', '第干章 丙']));
  const values = candidates.map((item) => item.numberValue).join(',');
  check('廿/卅/干 正则与解析同步', values === '23,35,1000', values);
}

// 14) 标题体 41–60 字：接受并标 long-title；超 60 字不进候选
{
  const detected = detectCandidates(cleanLines([`第1章 ${'甲'.repeat(50)}`]), LIMITS.maxTitleLength);
  check(
    'long-title 进候选并接受',
    detected.length === 1 && detected[0]?.accepted === true && detected[0]?.reasonCode === 'long-title',
    JSON.stringify(detected),
  );
  check('long-title 置信度 0.35', detected[0]?.confidence === 0.35, String(detected[0]?.confidence));
  const beyond = detectCandidates(cleanLines([`第1章 ${'甲'.repeat(61)}`]), LIMITS.maxTitleLength);
  check('标题体超 60 字不进候选', beyond.length === 0, String(beyond.length));

  const body = '甲乙'.repeat(25);
  const text = ['第1章 甲', PARAGRAPH.repeat(20), `第2章 ${body}`, PARAGRAPH.repeat(20), '第3章 丙', PARAGRAPH.repeat(20)].join('\n');
  const { report, chapters } = runSplit({ buffer: toBuffer(text), rawFileName: 'long-title.txt' });
  check('long-title 章未被并入上一章', report.counts.chapters === 3, String(report.counts.chapters));
  const longCandidate = report.candidates.find((item) => item.reasonCode === 'long-title');
  check('long-title 报告可见且已接受', longCandidate?.accepted === true, JSON.stringify(longCandidate));
  check('报告 raw 保留完整行', (longCandidate?.raw.length ?? 0) > LIMITS.maxTitleLength, String(longCandidate?.raw.length));
  check('落盘标题取标题体前 40 字', chapters[1]?.title === '甲乙'.repeat(20), String(chapters[1]?.title.length));
}

// 15) 多卷目录块：全篇扫描（第 400 行之后仍命中），整段标 toc 排除
{
  const lines: string[] = [];
  for (let chapter = 1; chapter <= 3; chapter += 1) {
    lines.push(`第${chapter}章 卷一起始${chapter}`);
    for (let paragraph = 0; paragraph < 140; paragraph += 1) lines.push(PARAGRAPH);
  }
  lines.push('第2卷 折返');
  for (let entry = 1; entry <= 8; entry += 1) lines.push(`第${entry}章 卷二目录${entry}`);
  lines.push('');
  for (let chapter = 1; chapter <= 3; chapter += 1) {
    lines.push(`第${chapter}章 卷二正文${chapter}`);
    for (let paragraph = 0; paragraph < 140; paragraph += 1) lines.push(PARAGRAPH);
  }
  const { report } = runSplit({ buffer: toBuffer(lines.join('\n')), rawFileName: 'multi-toc.txt' });
  const toc = report.candidates.filter((item) => item.reasonCode === 'toc');
  check('多卷目录块整段排除', toc.length === 8, `toc=${toc.length}`);
  check('目录块在 400 行之后仍被扫到', toc.every((item) => item.lineNumber > 400), toc.map((item) => item.lineNumber).join(','));
  check('目录排除后章数不变', report.counts.chapters === 6, String(report.counts.chapters));
}

// 16) 卷边界：卷标题与章号重置两类信号，疑似卷数 = 边界数 + 1
{
  const byHeading = ['第1卷 风起', '第1章 甲', PARAGRAPH.repeat(30), '第2章 乙', PARAGRAPH.repeat(30)].join('\n');
  const heading = runSplit({ buffer: toBuffer(byHeading), rawFileName: 'vol-heading.txt' }).report.volumes;
  check(
    '卷标题产生卷边界',
    heading.boundaries.length === 1 && heading.boundaries.some((item) => item.signals.includes('volume-heading')),
    JSON.stringify(heading),
  );
  check('疑似卷数 = 边界数 + 1（卷标题）', heading.suspected === heading.boundaries.length + 1, `${heading.suspected}/${heading.boundaries.length}`);

  const bodySentence = ['第1章 甲', PARAGRAPH.repeat(30), '第六卷看完。', PARAGRAPH.repeat(10)].join('\n');
  const sentenceReport = runSplit({ buffer: toBuffer(bodySentence), rawFileName: 'vol-sentence.txt' }).report;
  check(
    '正文句子不被当作卷标题候选',
    !sentenceReport.candidates.some((item) => item.raw === '第六卷看完。'),
    sentenceReport.candidates.map((item) => `${item.raw}:${item.reasonCode}`).join('|'),
  );

  const byReset = ['第1章 甲', PARAGRAPH.repeat(30), '第2章 乙', PARAGRAPH.repeat(30), '第3章 丙', PARAGRAPH.repeat(30), '第1章 丁', PARAGRAPH.repeat(30)].join('\n');
  const reset = runSplit({ buffer: toBuffer(byReset), rawFileName: 'vol-reset.txt' }).report.volumes;
  check(
    '章号重置产生卷边界',
    reset.boundaries.length === 1 && reset.boundaries.some((item) => item.signals.includes('chapter-number-reset')),
    JSON.stringify(reset),
  );
  check('疑似卷数 = 边界数 + 1（章号重置）', reset.suspected === reset.boundaries.length + 1, `${reset.suspected}/${reset.boundaries.length}`);
}

// 17) CLI：--force 与 --encoding 不再是合法参数
{
  let forceError = "";
  try {
    parseArgs(["--book", "demo", "--force"]);
  } catch (error) {
    forceError = (error as Error).message;
  }
  check('--force 不再是合法参数', forceError.includes('未知参数') && forceError.includes('--force'), forceError.split('\n')[0] ?? '');

  const parsed = parseArgs(["--book", "demo", "--out", "tmp/x"]);
  check('正常参数被接受', parsed.book === 'demo' && parsed.out === 'tmp/x', JSON.stringify(parsed));

  let encodingError = "";
  try {
    parseArgs(["--book", "demo", "--encoding", "gb18030"]);
  } catch (error) {
    encodingError = (error as Error).message;
  }
  check('--encoding 不再是 split 参数', encodingError.includes('未知参数') && encodingError.includes('--encoding'), encodingError.split('\n')[0] ?? '');
}

// 18) 判据失败不清理旧样本；判据通过才清理
{
  const failing = runSplit({ buffer: toBuffer(buildText(1, 120000)), rawFileName: 'huge.txt' });
  const blocked = planSampleWrites(failing.report, failing.files);
  check(
    '判据失败不清旧样本',
    failing.report.failures.length > 0 && blocked.cleanStale === false && blocked.files.length === 0,
    `failures=${failing.report.failures.length} cleanStale=${blocked.cleanStale}`,
  );

  const passing = runSplit({ buffer: toBuffer(buildText(30, 2000)), rawFileName: 'clean.txt' });
  const planned = planSampleWrites(passing.report, passing.files);
  check(
    '判据通过才清理旧样本',
    planned.cleanStale === true && planned.files.length === passing.files.length && passing.files.length > 0,
    `${planned.cleanStale}/${planned.files.length}`,
  );
}


// 19) 样本判据：30 章 OR ≥100000 字；跨线整章保留；112000 硬上限
{
  const makeChapters = (sizes: number[]) =>
    sizes.map((size, i) => ({
      index: i + 1,
      title: `第${i + 1}章 测试`,
      startLine: i,
      endLine: i,
      numberValue: i + 1,
      charCount: size,
      droppedLines: 0,
      body: `第${i + 1}章 测试\n${'字'.repeat(Math.max(0, size - 4))}\n`,
    }));
  const thirtyShort = selectSample(makeChapters(Array.from({ length: 30 }, () => 2000)));
  check('样本：30 章且 <100000 合格', thirtyShort.chapters.length === 30 && thirtyShort.sampledCharCount === 60000, `${thirtyShort.chapters.length}/${thirtyShort.sampledCharCount}`);
  const crosses = makeChapters([...Array.from({ length: 24 }, () => 4000), 5000]);
  const cross = selectSample(crosses);
  check('样本：跨 100000 的最后一章完整保留', cross.chapters.length === 25 && cross.chapters.at(-1)?.charCount === 5000 && cross.sampledCharCount === 101000, `${cross.chapters.length}/${cross.chapters.at(-1)?.charCount}/${cross.sampledCharCount}`);
  const fewLong = runSplit({ buffer: toBuffer(buildText(21, 4800)), rawFileName: 'few-long.txt' });
  check(
    '样本：<30 章但 ≥100000 字合格（无 sample-qualified/sample-cap 失败）',
    fewLong.report.sample.chapterCount === 21 && fewLong.report.sample.charCount >= 100000 && fewLong.report.sample.qualified === true &&
      !fewLong.report.failures.some((item) => item.startsWith('sample-qualified:') || item.startsWith('sample-cap:')),
    `${fewLong.report.sample.chapterCount}/${fewLong.report.sample.charCount}/${fewLong.report.failures.join('|')}`,
  );
  const longWebnovel = runSplit({ buffer: toBuffer(buildText(12, 9000)), rawFileName: 'long-webnovel.txt' });
  check(
    '判据：长章网文（中位数约 9000、P90 ≤12000）通过',
    longWebnovel.report.failures.length === 0 && longWebnovel.report.sample.qualified === true && longWebnovel.report.sample.chapterCount === 12,
    `${longWebnovel.report.sample.chapterCount}/${longWebnovel.report.chapterStats.median}/${longWebnovel.report.failures.join('|')}`,
  );
  const tooLongMedian = runSplit({ buffer: toBuffer(buildText(10, 11000)), rawFileName: 'too-long-median.txt' });
  check(
    '判据：中位数超过 10000 仍失败',
    tooLongMedian.report.failures.some((item) => item.startsWith('median:')) && !tooLongMedian.report.failures.some((item) => item.startsWith('overlong:')),
    tooLongMedian.report.failures.join('|'),
  );
  const unqualified = runSplit({ buffer: toBuffer(buildText(5, 2000)), rawFileName: 'too-short.txt' });
  check('样本：<30 章且 <100000 字失败 sample-qualified', unqualified.report.sample.qualified === false && unqualified.report.failures.some((item) => item.startsWith('sample-qualified:')) && planSampleWrites(unqualified.report, unqualified.files).cleanStale === false, unqualified.report.failures.join('|'));
  const first29 = buildText(29, 3000);
  const overlongTail = `第30章 超长最后章\n${PARAGRAPH.repeat(Math.ceil(27000 / PARAGRAPH.length))}`;
  const overCap = runSplit({ buffer: toBuffer(`${first29}\n${overlongTail}`), rawFileName: 'over-cap.txt' });
  check(
    '样本：30 章累计 >112000 失败 sample-cap',
    overCap.report.sample.chapterCount === 30 && overCap.report.sample.charCount > 112000 && overCap.report.failures.some((item) => item.startsWith('sample-cap:')) && planSampleWrites(overCap.report, overCap.files).cleanStale === false && overCap.report.sample.maxSampleChars === 112000,
    `${overCap.report.sample.chapterCount}/${overCap.report.sample.charCount}/${overCap.report.failures.join('|')}`,
  );
}

// 20) 派生指标：对话占比 / 段落数 / 平均句长 / 章末钩子 / sceneCount 可空
{
  const metrics = computeChapterMetrics('第1章 测试\n“你好。”他说。\n第二段结束？\n', '第1章 测试');
  check(
    'metrics：精确计算',
    metrics.paragraphCount === 2 && metrics.dialogueRatio === 0.214 && metrics.avgSentenceLength === 3.7 && metrics.endsWithHook === true && metrics.sceneCount === null,
    JSON.stringify(metrics),
  );
  const noHook = computeChapterMetrics('第1章 测试\n“你好。”他说。\n第二段结束。\n', '第1章 测试');
  check('metrics：章末非钩子', noHook.endsWithHook === false, JSON.stringify(noHook));
  const empty = computeChapterMetrics('第1章 测试\n\n', '第1章 测试');
  check('metrics：空正文返回合法零值', empty.paragraphCount === 0 && empty.dialogueRatio === 0 && empty.avgSentenceLength === 0 && empty.endsWithHook === false, JSON.stringify(empty));

  const passing = runSplit({ buffer: toBuffer(buildText(30, 2000)), rawFileName: 'metrics.txt' });
  check(
    'metrics：切章产物自动带派生指标',
    passing.chapters.length === 30 && passing.chapters.every((chapter) => chapter.metrics !== null && chapter.metrics.paragraphCount > 0 && chapter.metrics.dialogueRatio >= 0 && chapter.metrics.dialogueRatio <= 1 && Number.isFinite(chapter.metrics.avgSentenceLength)),
    JSON.stringify(passing.chapters[0]?.metrics),
  );
}

// 21) 区间外 warning：书名页眉不告警，其余区间外字符告警并带行号片段
{
  const base = buildText(3, 1200);
  const headerOnly = runSplit({ buffer: toBuffer(`《诡秘之主》\n\n\n${base}`), rawFileName: 'title-header.txt' }).report;
  check(
    '页眉：书名页眉不触发区间外告警',
    !headerOnly.warnings.some((item) => item.includes('章节区间外')),
    headerOnly.warnings.join('|'),
  );
  check(
    '页眉：chars 仍计实际值且章节与规则版本不变',
    headerOnly.chars.unassignedNonWhitespace === 6 &&
      headerOnly.chars.unassignedRatio > 0 &&
      headerOnly.counts.chapters === 3 &&
      headerOnly.ruleVersion === 'split-v3',
    `${headerOnly.chars.unassignedNonWhitespace}/${headerOnly.chars.unassignedRatio}/${headerOnly.counts.chapters}/${headerOnly.ruleVersion}`,
  );

  const headerPlus = runSplit({ buffer: toBuffer(`《诡秘之主》\n前言说明\n${base}`), rawFileName: 'title-header-plus.txt' }).report;
  const plusWarning = headerPlus.warnings.find((item) => item.includes('章节区间外'));
  check(
    '页眉+其他区间外行仍告警且不列页眉',
    plusWarning !== undefined &&
      plusWarning.includes('第2行 前言说明') &&
      !plusWarning.includes('《诡秘之主》') &&
      plusWarning.includes('4 个非空白字符') &&
      headerPlus.chars.unassignedNonWhitespace === 10,
    plusWarning ?? '',
  );

  const preface = runSplit({ buffer: toBuffer(`前言：这是设定注\n${base}`), rawFileName: 'preface.txt' }).report;
  const prefaceWarning = preface.warnings.find((item) => item.includes('章节区间外'));
  check(
    '普通区间外告警含行号片段且不含内部字段名',
    prefaceWarning !== undefined &&
      prefaceWarning.includes('第1行 前言：这是设定注') &&
      !/splitPolicy|dropLeadingLines|excludedLines/.test(prefaceWarning),
    prefaceWarning ?? '',
  );

  const toc = Array.from({ length: 6 }, (_, index) => `第${index + 1}章 目录条目`).join('\n');
  const tocReport = runSplit({ buffer: toBuffer(`${toc}\n\n${base}`), rawFileName: 'unassigned-toc.txt' }).report;
  check(
    '超容差额外列出区间外候选行',
    tocReport.chars.unassignedRatio > LIMITS.unassignedTolerance &&
      tocReport.unassignedCandidates.length > 0 &&
      tocReport.warnings.some((item) => item.includes('区间外候选行')),
    `${tocReport.chars.unassignedRatio}/${tocReport.unassignedCandidates.length}/${tocReport.warnings.join('|')}`,
  );
}

const failed = results.filter((item) => !item.ok);
for (const item of results) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  ${item.detail}`}`);
}
console.log(failed.length === 0 ? '全部通过' : `${failed.length} 个断言失败`);
process.exit(failed.length === 0 ? 0 : 1);
