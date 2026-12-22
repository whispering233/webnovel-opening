import { z } from 'zod';
import { boundedText, fileId, id, optionalText } from './common.ts';

export const VALUE_TYPES = ['position', 'enum', 'scale', 'number', 'ratio', 'boolean', 'ref'] as const;
export const DIMENSION_LAYERS = ['position', 'form', 'plot', 'rhythm', 'paradigm'] as const;
export const REF_TABLES = ['paradigm', 'motif'] as const;

export const reviewGuideSchema = z
  .strictObject({
    criterion: z.string().min(1).max(600),
    evidence: z.string().min(1).max(300),
    boundary: z.string().min(1).max(300).nullable(),
  })
  .nullable();

export const dimensionSchema = z.strictObject({
  id: id,
  label: boundedText(60),
  layer: z.enum(DIMENSION_LAYERS),
  valueType: z.enum(VALUE_TYPES),
  cardinality: z.enum(['single', 'multi']),
  options: z.array(boundedText(40)).nullable(),
  optionLabels: z.record(boundedText(40), boundedText(60)).nullable(),
  range: z.strictObject({ min: z.number(), max: z.number() }).nullable(),
  refTable: z.enum(REF_TABLES).nullable(),
  source: boundedText(120),
  isCounterExample: z.boolean(),
  notes: optionalText(300),
  reviewGuide: reviewGuideSchema,
});

export const paradigmsFileSchema = z.array(
  z.strictObject({
    id: id,
    label: boundedText(60),
    definition: boundedText(200),
    criterion: boundedText(300),
    sourceRefs: z.array(boundedText(200)),
    representativeBooks: z.array(fileId),
    isCounterExample: z.boolean(),
    notes: optionalText(300),
  }),
);

export const MOTIF_AXES = ['trigger', 'event'] as const;

export type MotifAxis = (typeof MOTIF_AXES)[number];

const MOTIF_AXIS_BY_DIMENSION: Readonly<Record<string, MotifAxis>> = {
  openingTrigger: 'trigger',
  openingEvent: 'event',
};

export const expectedMotifAxis = (dimensionId: string): MotifAxis | null =>
  MOTIF_AXIS_BY_DIMENSION[dimensionId] ?? null;

export const motifsFileSchema = z.array(
  z.strictObject({
    id: id,
    label: boundedText(60),
    axis: z.enum(MOTIF_AXES),
    parentId: id.nullable(),
    aliases: z.array(boundedText(60)),
    notes: optionalText(300),
  }),
);

export const platformSchema = z.strictObject({
  id: fileId,
  name: boundedText(40),
  chargeModel: z.enum(['paid', 'free', 'mixed', 'unknown']),
  metricKeys: z.array(boundedText(60)),
  syncedAt: z.string().nullable(),
  notes: optionalText(300),
});

export const BOARD_KINDS = [
  'monthly_ticket',
  'sales',
  'new_book',
  'read_index',
  'friend',
  'recommend',
  'follow',
  'collect',
  'update',
  'vip_collect',
  'unknown',
] as const;

export const platformBoardSchema = z.strictObject({
  id: fileId,
  platformId: fileId,
  name: boundedText(40),
  boardKind: z.enum(BOARD_KINDS),
  genderChannel: z.enum(['male', 'female', 'both']),
  periodType: z.enum(['month', 'day', 'week', 'rolling', 'unknown']),
  categoryScope: z.enum(['all']),
  sourceUrlTemplate: z.string().max(300).nullable(),
  notes: optionalText(300),
});

export const platformsFileSchema = z.strictObject({
  platforms: z.array(platformSchema),
  boards: z.array(platformBoardSchema),
});

export const dimensionsFileSchema = z.array(dimensionSchema);

export type Dimension = z.infer<typeof dimensionSchema>;
export type ReviewGuide = NonNullable<z.infer<typeof reviewGuideSchema>>;
export type Paradigm = z.infer<typeof paradigmsFileSchema>[number];
export type Motif = z.infer<typeof motifsFileSchema>[number];
export type Platform = z.infer<typeof platformSchema>;
export type PlatformBoard = z.infer<typeof platformBoardSchema>;
