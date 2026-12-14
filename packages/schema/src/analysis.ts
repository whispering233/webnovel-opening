import { z } from 'zod';
import { boundedText, id, isoDate, optionalText } from './common.ts';
import { VALUE_TYPES } from './dictionaries.ts';

export const OBSERVATION_STATES = ['assessed', 'absent', 'na'] as const;

const chapterRef = z.number().int().positive().max(30).nullable();
const cumulativeRef = z.number().int().nonnegative().nullable();

export const observationSchema = z.strictObject({
  id: id,
  dimensionId: id,
  fromChapter: chapterRef,
  fromChar: z.number().int().nonnegative().nullable(),
  fromCumulativeChar: cumulativeRef,
  toChapter: chapterRef,
  toChar: z.number().int().nonnegative().nullable(),
  toCumulativeChar: cumulativeRef,
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
  state: z.enum(OBSERVATION_STATES),
  note: optionalText(200),
  confidence: z.enum(['high', 'medium', 'low']),
  annotator: boundedText(40),
  annotatedAt: isoDate,
});

export const QUOTE_MAX_LENGTH = 100;

export const evidenceSchema = z.strictObject({
  id: id,
  observationId: id,
  quoteText: z.string().min(1).max(QUOTE_MAX_LENGTH),
  locatorChapter: z.number().int().positive().max(30),
  locatorCharStart: z.number().int().nonnegative(),
  locatorCharEnd: z.number().int().nonnegative(),
  chapterSha256: z.string().regex(/^[a-f0-9]{64}$/),
  sourceRef: boundedText(200),
  quoteKind: z.enum(['evidence', 'counter', 'illustration']),
  notes: optionalText(200),
});

export const VALUE_TYPE_KINDS = VALUE_TYPES;

export type Observation = z.infer<typeof observationSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;
