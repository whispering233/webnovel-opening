import { resolve } from 'node:path';
import { DIMENSION_LAYERS, type Dimension } from '../../../../packages/schema/src/index.ts';
import { writeFileAtomic } from '../../../../scripts/collect/file-io.ts';
import type {
  NormalizedDraft,
  NormalizedObservation,
  ValidationContext,
} from '../../../../scripts/annotate/validate.ts';
import {
  isEntry,
  loadLibraryMetadata,
  resolveRepoRoot,
  resolveReviewBook,
  type ReviewBook,
  type ReviewIssue,
} from './shared.ts';
import { readDraftJson, summarizeDraft, validateSkillDraft } from './validate.ts';

export type ReportSuccess = {
  ok: true;
  markdown: string;
  outputPath: string;
  warnings: string[];
};

export type ReportFailure = {
  ok: false;
  exitCode: number;
  errors: ReviewIssue[];
  warnings: string[];
};

export type ReportResult = ReportSuccess | ReportFailure;

const LAYER_LABELS: Record<string, string> = {
  position: '位置',
  form: '形态',
  plot: '情节',
  rhythm: '节奏',
  paradigm: '范式',
};

const CONFIDENCE_LABELS: Record<NormalizedObservation['confidence'], string> = {
  high: '高',
  medium: '中',
  low: '低',
};

const STATE_LABELS: Record<NormalizedObservation['state'], string> = {
  assessed: '已判定',
  absent: '未出现/未闭合',
  na: '不适用',
};

export const formatReportTitle = (title: string): string =>
  title.startsWith('《') && title.endsWith('》') ? title : `《${title}》`;

const displayValue = (input: {
  dim: Dimension;
  obs: NormalizedObservation;
  paradigmLabels: Map<string, string>;
  motifLabels: Map<string, string>;
}): string => {
  const { dim, obs } = input;
  if (obs.state !== 'assessed') return STATE_LABELS[obs.state];
  if (dim.valueType === 'position') return '已定位';
  const value = obs.value;
  if (value === null) return '—';
  if (dim.valueType === 'enum' && typeof value === 'string') {
    return dim.optionLabels?.[value] ?? value;
  }
  if (dim.valueType === 'ref' && typeof value === 'string') {
    const labels = dim.refTable === 'paradigm' ? input.paradigmLabels : input.motifLabels;
    return labels.get(value) ?? value;
  }
  if (dim.valueType === 'boolean') return value ? '是' : '否';
  return String(value);
};

const formatPosition = (obs: NormalizedObservation): string => {
  if (obs.state !== 'assessed') return '不适用';
  if (obs.fromChapter === null) return '全书级判定';
  const from = `第 ${obs.fromChapter} 章${obs.fromCumulativeChar !== null ? ` · 累计第 ${obs.fromCumulativeChar} 字` : ''}`;
  if (obs.toChapter === null) return from;
  const to = `第 ${obs.toChapter} 章${obs.toCumulativeChar !== null ? ` · 累计第 ${obs.toCumulativeChar} 字` : ''}`;
  return `${from} 至 ${to}`;
};

const renderObservationBlock = (input: {
  dim: Dimension;
  obs: NormalizedObservation;
  paradigmLabels: Map<string, string>;
  motifLabels: Map<string, string>;
}): string => {
  const lines: string[] = [];
  lines.push(`- 判定值：${displayValue(input)}`);
  lines.push(`- 位置：${formatPosition(input.obs)}`);
  lines.push(`- 置信度：${CONFIDENCE_LABELS[input.obs.confidence]}`);
  lines.push(`- 说明：${input.obs.note && input.obs.note.trim().length > 0 ? input.obs.note : '无'}`);
  if (input.obs.evidences.length === 0) {
    lines.push('- 证据：无');
  } else {
    for (const evidence of input.obs.evidences) {
      lines.push(`- 证据：第 ${evidence.locatorChapter} 章「${evidence.quoteText}」——引文为本地阅读副本`);
    }
  }
  return lines.join('\n');
};

export const renderReport = (input: {
  version: string;
  book: ReviewBook;
  context: ValidationContext;
  draft: NormalizedDraft;
}): string => {
  const { version, book, context, draft } = input;
  const summary = summarizeDraft({
    dimensions: context.dimensions,
    bookFile: context.bookFile,
    observations: draft.observations,
  });
  const sampledCharCount =
    context.bookFile.novelSource?.sampledCharCount ??
    context.bookFile.chapters.reduce((sum, chapter) => sum + chapter.charCount, 0);
  const paradigmLabels = new Map(context.paradigms.map((entry) => [entry.id, entry.label]));
  const motifLabels = new Map(context.motifs.map((entry) => [entry.id, entry.label]));
  const byDimension = new Map<string, NormalizedObservation[]>();
  for (const observation of draft.observations) {
    const list = byDimension.get(observation.dimensionId) ?? [];
    list.push(observation);
    byDimension.set(observation.dimensionId, list);
  }

  const scopeLines = [
    `- 书名：${book.title}`,
    `- 作者：${book.authors.length > 0 ? book.authors.join('、') : '未署名'}`,
    `- 平台：${book.platform.name}`,
    `- 章节数：${context.bookFile.chapters.length}`,
    `- 样本非空白字符数：${sampledCharCount}`,
    `- 评审日期：${draft.createdAt.slice(0, 10)}`,
    `- Skill 版本：${version}`,
  ];

  const coverageLines = [
    `- 维度总数：${summary.dimensions}`,
    `- 已判定：${summary.assessed}`,
    `- 未出现/未闭合：${summary.absent}`,
    `- 不适用：${summary.na}`,
    `- 证据条数：${summary.evidences} 条`,
    `- 引文字数：${summary.quoteChars} 字（本地目标上限 ${summary.budget} 字）`,
  ];

  const knownLayers = new Set<string>(DIMENSION_LAYERS);
  const extraLayers = [...new Set(context.dimensions.map((dim) => dim.layer))].filter(
    (layer) => !knownLayers.has(layer),
  );
  const layerOrder = [...DIMENSION_LAYERS, ...extraLayers];
  const dimensionBlocks: string[] = [];
  for (const layer of layerOrder) {
    const dimensions = context.dimensions.filter((dim) => dim.layer === layer);
    if (dimensions.length === 0) continue;
    dimensionBlocks.push(`### ${LAYER_LABELS[layer] ?? layer}`);
    for (const dim of dimensions) {
      const observations = byDimension.get(dim.id) ?? [];
      const body =
        observations.length === 0
          ? '- 判定值：未评估'
          : observations
              .map((obs) =>
                renderObservationBlock({ dim, obs, paradigmLabels, motifLabels }),
              )
              .join('\n\n');
      dimensionBlocks.push(`#### ${dim.label}\n\n${body}`);
    }
  }

  const lowLines: string[] = [];
  const multiLines: string[] = [];
  const absentLines: string[] = [];
  for (const dim of context.dimensions) {
    const observations = byDimension.get(dim.id) ?? [];
    for (const obs of observations) {
      if (obs.confidence === 'low') {
        lowLines.push(
          `- 低置信：${dim.label} —— ${obs.note && obs.note.trim().length > 0 ? obs.note : '无说明'}`,
        );
      }
      if (obs.state === 'absent') {
        absentLines.push(
          `- 未出现/未闭合：${dim.label} —— ${obs.note && obs.note.trim().length > 0 ? obs.note : '无说明'}`,
        );
      }
      if (obs.state === 'na') {
        absentLines.push(
          `- 不适用：${dim.label} —— ${obs.note && obs.note.trim().length > 0 ? obs.note : '无说明'}`,
        );
      }
    }
    if (observations.length > 1) {
      const values = observations
        .map((obs) => displayValue({ dim, obs, paradigmLabels, motifLabels }))
        .join('、');
      multiLines.push(`- 多值判定：${dim.label} —— ${values}`);
    }
  }
  const pendingLines = [...lowLines, ...multiLines, ...absentLines];
  if (pendingLines.length === 0) pendingLines.push('- 无');

  const blocks = [
    `# ${formatReportTitle(book.title)}开头评审报告`,
    ['## 审阅范围', '', ...scopeLines].join('\n'),
    ['## 覆盖摘要', '', ...coverageLines].join('\n'),
    ['## 逐维结果', '', ...dimensionBlocks].join('\n'),
    ['## 待人工确认', '', ...pendingLines].join('\n'),
  ];
  return `${blocks.join('\n\n')}\n`;
};

export const generateReport = (input: {
  root: string;
  bookId: string;
  raw: unknown;
  skillVersion?: string;
}): ReportResult => {
  const root = resolve(input.root);
  const validated = validateSkillDraft({
    root,
    bookId: input.bookId,
    raw: input.raw,
    skillVersion: input.skillVersion,
  });
  if (!validated.ok) {
    return {
      ok: false,
      exitCode: validated.exitCode,
      errors: validated.errors,
      warnings: validated.warnings,
    };
  }
  const metadata = loadLibraryMetadata(root);
  if (!metadata.ok) {
    return { ok: false, exitCode: metadata.exitCode, errors: metadata.issues, warnings: [] };
  }
  const reviewBook = resolveReviewBook({
    bookFile: validated.context.bookFile,
    authors: metadata.metadata.authors,
    platforms: metadata.metadata.platforms,
  });
  if (!reviewBook.ok) {
    return { ok: false, exitCode: reviewBook.exitCode, errors: reviewBook.issues, warnings: [] };
  }
  const markdown = renderReport({
    version: validated.skillVersion,
    book: reviewBook.book,
    context: validated.context,
    draft: validated.draft,
  });
  const outputPath = resolve(root, '.data', 'ai-review', input.bookId, 'report.md');
  writeFileAtomic(outputPath, markdown);
  return { ok: true, markdown, outputPath, warnings: validated.warnings };
};

export const generateReportFromFile = (input: {
  root: string;
  bookId: string;
  filePath: string;
}): ReportResult => {
  const read = readDraftJson(input.filePath);
  if (!read.ok) {
    return { ok: false, exitCode: read.exitCode, errors: [read.error], warnings: [] };
  }
  return generateReport({
    root: input.root,
    bookId: input.bookId,
    raw: read.raw,
  });
};

const USAGE =
  '用法：node .agents/skills/webnovel-opening-review/scripts/report.ts --book <bookId> --file <draft.json>\n' +
  '从仓库根目录运行；先执行与 validate 相同的校验，通过后从草稿与当前字典确定性生成 Markdown 评审报告。\n' +
  '只写入 .data/ai-review/<bookId>/report.md（相对仓库根目录）；草稿不合法时拒绝生成并非零退出；退出码与 validate 相同（1/2/3）。\n';

const parseArgs = (argv: string[]): { bookId: string; filePath: string } => {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (!['--book', '--file'].includes(token)) throw new Error(`未知参数：${token}\n${USAGE}`);
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`${token} 缺少取值\n${USAGE}`);
    values.set(token, value);
    index += 1;
  }
  const bookId = values.get('--book');
  if (!bookId) throw new Error(`缺少 --book <bookId>\n${USAGE}`);
  if (!/^[a-z0-9-]{1,40}$/u.test(bookId)) throw new Error(`--book 只能用小写字母、数字与连字符：${bookId}`);
  const filePath = values.get('--file');
  if (!filePath) throw new Error(`缺少 --file <draft.json>\n${USAGE}`);
  return { bookId, filePath };
};

const main = (): number => {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  const args = parseArgs(argv);
  const result = generateReportFromFile({
    root: resolveRepoRoot(),
    bookId: args.bookId,
    filePath: resolve(args.filePath),
  });
  if (result.ok) {
    process.stdout.write(`已生成评审报告：${result.outputPath}\n`);
    for (const warning of result.warnings) process.stderr.write(`警告：${warning}\n`);
    return 0;
  }
  for (const issue of result.errors) {
    process.stderr.write(`- ${issue.path}: ${issue.message}\n`);
  }
  for (const warning of result.warnings) process.stderr.write(`警告：${warning}\n`);
  return result.exitCode;
};

if (isEntry(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}
