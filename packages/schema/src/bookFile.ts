import { z } from 'zod';
import { evidenceSchema, observationSchema } from './analysis.ts';
import { bookAuthorSchema, bookSchema, chapterEntrySchema, metricSchema, novelSourceSchema } from './library.ts';

export const bookFileSchema = z.strictObject({
  book: bookSchema,
  authors: z.array(bookAuthorSchema),
  novelSource: novelSourceSchema.nullable(),
  chapters: z.array(chapterEntrySchema),
  observations: z.array(observationSchema),
  evidences: z.array(evidenceSchema),
  metrics: z.array(metricSchema),
});

export type BookFile = z.infer<typeof bookFileSchema>;
