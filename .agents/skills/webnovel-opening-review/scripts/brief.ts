import type { Dimension, Motif, Paradigm } from '../../../../packages/schema/src/index.ts';
import { loadValidationContext } from '../../../../scripts/annotate/context.ts';
import {
  expectedProducer,
  findMissingReviewGuides,
  isEntry,
  loadLibraryMetadata,
  readSkillVersion,
  resolveBookQuery,
  resolveRepoRoot,
  resolveReviewBook,
  type BookCandidate,
  type ReviewBook,
  type ReviewIssue,
} from './shared.ts';

export type BriefChapter = {
  index: number;
  title: string;
  charCount: number;
  charLength: number;
  cumulativeCharCount: number;
  sha256: string;
  fileName: string;
  path: string;
};

export type BriefOutput = {
  skillVersion: string;
  producer: string;
  book: ReviewBook;
  sample: {
    chapterCount: number;
    sampledChapterCount: number;
    sampledCharCount: number;
    totalCharCount: number;
  };
  chapters: BriefChapter[];
  dimensions: Dimension[];
  paradigms: Paradigm[];
  motifs: { trigger: Motif[]; event: Motif[] };
};

export type BriefResult =
  | { ok: true; brief: BriefOutput }
  | { ok: false; exitCode: number; errors: ReviewIssue[]; candidates?: BookCandidate[] };

const copyDimension = (dim: Dimension): Dimension => ({
  id: dim.id,
  label: dim.label,
  layer: dim.layer,
  valueType: dim.valueType,
  cardinality: dim.cardinality,
  options: dim.options ? [...dim.options] : null,
  optionLabels: dim.optionLabels ? { ...dim.optionLabels } : null,
  range: dim.range ? { ...dim.range } : null,
  refTable: dim.refTable,
  source: dim.source,
  isCounterExample: dim.isCounterExample,
  notes: dim.notes,
  reviewGuide: dim.reviewGuide ? { ...dim.reviewGuide } : null,
});

const copyParadigm = (paradigm: Paradigm): Paradigm => ({
  id: paradigm.id,
  label: paradigm.label,
  definition: paradigm.definition,
  criterion: paradigm.criterion,
  sourceRefs: [...paradigm.sourceRefs],
  representativeBooks: [...paradigm.representativeBooks],
  isCounterExample: paradigm.isCounterExample,
  notes: paradigm.notes,
});

const copyMotif = (motif: Motif): Motif => ({
  id: motif.id,
  label: motif.label,
  axis: motif.axis,
  parentId: motif.parentId,
  aliases: [...motif.aliases],
  notes: motif.notes,
});

export const buildBrief = (input: { root: string; query: string; skillVersion?: string }): BriefResult => {
  const queryResult = resolveBookQuery(input.root, input.query);
  if (!queryResult.ok) {
    return {
      ok: false,
      exitCode: 2,
      errors: [{ path: 'book', message: queryResult.message }],
      candidates: queryResult.candidates,
    };
  }
  const loaded = loadValidationContext({ root: input.root, bookId: queryResult.bookId });
  if (!loaded.ok) {
    return {
      ok: false,
      exitCode: loaded.exitCode,
      errors: loaded.issues.map((issue) => ({ path: issue.path, message: issue.message, code: issue.code })),
    };
  }
  const guideIssues = findMissingReviewGuides(loaded.context.dimensions);
  if (guideIssues.length > 0) return { ok: false, exitCode: 1, errors: guideIssues };
  const metadata = loadLibraryMetadata(input.root);
  if (!metadata.ok) return { ok: false, exitCode: metadata.exitCode, errors: metadata.issues };
  const reviewBook = resolveReviewBook({
    bookFile: loaded.context.bookFile,
    authors: metadata.metadata.authors,
    platforms: metadata.metadata.platforms,
  });
  if (!reviewBook.ok) return { ok: false, exitCode: reviewBook.exitCode, errors: reviewBook.issues };
  const version = input.skillVersion ?? readSkillVersion();
  const { context } = loaded;
  const novelSource = context.bookFile.novelSource;
  const chapters: BriefChapter[] = context.bookFile.chapters.map((chapter) => ({
    index: chapter.index,
    title: chapter.title,
    charCount: chapter.charCount,
    charLength: chapter.charLength,
    cumulativeCharCount: chapter.cumulativeCharCount,
    sha256: chapter.sha256,
    fileName: chapter.fileName,
    path: ['data', 'preprocess-novel', context.bookId, chapter.fileName].join('/'),
  }));
  const dimensions = context.dimensions.map(copyDimension);
  const paradigms = context.paradigms.map(copyParadigm);
  const motifs: { trigger: Motif[]; event: Motif[] } = {
    trigger: context.motifs.filter((motif) => motif.axis === 'trigger').map(copyMotif),
    event: context.motifs.filter((motif) => motif.axis === 'event').map(copyMotif),
  };
  return {
    ok: true,
    brief: {
      skillVersion: version,
      producer: expectedProducer(version),
      book: reviewBook.book,
      sample: {
        chapterCount: context.bookFile.chapters.length,
        sampledChapterCount: novelSource?.sampledChapterCount ?? context.bookFile.chapters.length,
        sampledCharCount:
          novelSource?.sampledCharCount ?? context.bookFile.chapters.reduce((sum, chapter) => sum + chapter.charCount, 0),
        totalCharCount: novelSource?.totalCharCount ?? 0,
      },
      chapters,
      dimensions,
      paradigms,
      motifs,
    },
  };
};

const USAGE =
  '用法：node .agents/skills/webnovel-opening-review/scripts/brief.ts --book <bookId|书名>\n' +
  '从仓库根目录运行；只读预检并输出确定性 JSON 摘要（章节索引、当前维度全集与 reviewGuide、范式/情节词表）。\n' +
  '需要精确 bookId，或精确匹配书名/别名；歧义或未命中会列出候选并非零退出。\n';

const parseArgs = (argv: string[]): { query: string } => {
  let query: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (token === '--book') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`--book 缺少取值\n${USAGE}`);
      query = value;
      index += 1;
      continue;
    }
    if (token.startsWith('--')) throw new Error(`未知参数：${token}\n${USAGE}`);
    throw new Error(`无法识别的参数：${token}\n${USAGE}`);
  }
  if (!query) throw new Error(`缺少 --book <bookId|书名>\n${USAGE}`);
  return { query };
};

const main = (): number => {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  const args = parseArgs(argv);
  const result = buildBrief({ root: resolveRepoRoot(), query: args.query });
  if (result.ok) {
    process.stdout.write(`${JSON.stringify(result.brief, null, 2)}\n`);
    return 0;
  }
  for (const issue of result.errors) {
    process.stderr.write(`- ${issue.path}: ${issue.message}\n`);
  }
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
