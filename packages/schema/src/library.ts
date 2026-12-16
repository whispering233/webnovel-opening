import { z } from 'zod';
import { boundedText, fileId, id, isoDate, isoDateTime, optionalText, sourceKind, SHA256_PATTERN } from './common.ts';

export const bookSchema = z.strictObject({
  id: fileId,
  title: boundedText(120),
  altTitles: z.array(boundedText(120)),
  platformId: fileId,
  platformBookId: z.string().max(40),
  platformCategory: z.array(boundedText(40)),
  platformTags: z.array(boundedText(40)),
  status: z.enum(['serializing', 'completed', 'unknown']),
  genderChannel: z.enum(['male', 'female', 'unknown']),
  wordCount: z.number().int().nonnegative().nullable(),
  publishStartYear: z.number().int().min(1900).max(2100).nullable(),
  synopsis: optionalText(200),
  importanceTier: z.enum(['head', 'waist', 'tail', 'untiered']),
  includedReason: z.array(boundedText(40)),
  sourceKind,
  sourceUrl: boundedText(300).nullable(),
  createdAt: isoDate,
  updatedAt: isoDate,
  notes: optionalText(500),
});

export const bookAuthorSchema = z.strictObject({
  authorId: fileId,
  role: z.enum(['author', 'coauthor', 'editor']),
  order: z.number().int().positive(),
});

export const authorSchema = z.strictObject({
  id: fileId,
  name: boundedText(60),
  aliases: z.array(boundedText(60)),
  platformAuthorIds: z.record(fileId, z.string().max(40)),
  notes: optionalText(300),
});

export const splitPolicySchema = z.strictObject({
  dropLeadingLines: z.number().int().nonnegative(),
  excludedLines: z.array(z.number().int().nonnegative()),
  manualBoundaries: z.array(
    z.strictObject({
      index: z.number().int().positive(),
      startLine: z.number().int().nonnegative(),
      endLine: z.number().int().nonnegative(),
    }),
  ),
});

export const novelSourceSchema = z.strictObject({
  acquiredFrom: boundedText(120),
  acquiredAt: isoDate,
  rawFileName: boundedText(200),
  rawSha256: z.string().regex(SHA256_PATTERN, '期望 64 位小写 hex'),
  encoding: z.enum(['utf-8', 'gb18030', 'utf-16le']),
  chapterCount: z.number().int().positive(),
  totalCharCount: z.number().int().positive(),
  sampledChapterCount: z.number().int().positive().max(30),
  sampledCharCount: z.number().int().positive().max(112000, 'sample-cap：样本非空白字符数不得超过 112000'),
  droppedLineCount: z.number().int().nonnegative(),
  rawCleanRuleVersion: boundedText(40).nullable().optional(),
  splitRuleVersion: boundedText(40),
  splitPolicy: splitPolicySchema,
  notes: optionalText(300),
});

export const chapterMetricsSchema = z.strictObject({
  dialogueRatio: z.number().min(0).max(1),
  paragraphCount: z.number().int().nonnegative(),
  avgSentenceLength: z.number().nonnegative(),
  sceneCount: z.number().int().nonnegative().nullable(),
  endsWithHook: z.boolean(),
});

export const chapterEntrySchema = z.strictObject({
  index: z.number().int().positive().max(30),
  title: boundedText(40),
  charCount: z.number().int().nonnegative(),
  charLength: z.number().int().nonnegative(),
  cumulativeCharCount: z.number().int().nonnegative(),
  sha256: z.string().regex(SHA256_PATTERN, '期望 64 位小写 hex'),
  fileName: z.string().regex(/^\d{2}\.txt$/, '期望 NN.txt'),
  droppedLines: z.number().int().nonnegative(),
  metrics: chapterMetricsSchema.nullable(),
});

export const metricSchema = z.strictObject({
  metricKey: boundedText(60),
  value: z.number(),
  unit: optionalText(20),
  period: z.enum(['month', 'week', 'current', 'all_time', 'point_in_time']),
  observedAt: isoDateTime,
  sourceKind,
  sourceUrl: z.string().max(300).nullable(),
});

export type Book = z.infer<typeof bookSchema>;
export type Author = z.infer<typeof authorSchema>;
export type BookAuthor = z.infer<typeof bookAuthorSchema>;
export type NovelSource = z.infer<typeof novelSourceSchema>;
export type ChapterEntry = z.infer<typeof chapterEntrySchema>;
export type Metric = z.infer<typeof metricSchema>;
export type SplitPolicy = z.infer<typeof splitPolicySchema>;
export const authorsFileSchema = z.array(authorSchema);
export type AuthorsFile = z.infer<typeof authorsFileSchema>;
export type AuthorId = z.infer<typeof id>;
