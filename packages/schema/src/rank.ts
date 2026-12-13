import { z } from 'zod';
import { boundedText, fileId, optionalText, PERIOD_KEY_PATTERN, sourceKind } from './common.ts';

export const rankRecordSchema = z.strictObject({
  boardId: fileId,
  platformBookId: boundedText(40),
  bookId: fileId.nullable(),
  platformTitle: optionalText(120),
  platformAuthorId: z.string().max(40).nullable(),
  platformAuthorName: optionalText(60),
  platformCategory: z.array(boundedText(40)),
  platformStatus: z.enum(['serializing', 'completed', 'unknown']),
  periodType: z.enum(['day', 'month', 'unknown']),
  periodKey: z.string().regex(PERIOD_KEY_PATTERN).nullable(),
  rank: z.number().int().positive().nullable(),
  rankBucket: z.enum(['top10', 'top100']).nullable(),
  metricKey: z.string().max(60).nullable(),
  metricValue: z.number().int().nullable(),
  capturedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/),
  sourceKind,
  sourceUrl: z.string().max(300).nullable(),
});

export const rankFileSchema = z.strictObject({
  boardId: fileId,
  periodKey: z.string().regex(PERIOD_KEY_PATTERN),
  records: z.array(rankRecordSchema),
});

export type RankRecord = z.infer<typeof rankRecordSchema>;
export type RankFile = z.infer<typeof rankFileSchema>;
