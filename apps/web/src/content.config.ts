import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'zod';
import {
  bookFileSchema,
  dimensionsFileSchema,
  motifsFileSchema,
  paradigmsFileSchema,
  platformsFileSchema,
  rankFileSchema,
} from '@webnovel/schema';

const dictionary = <T extends Parameters<typeof defineCollection>[0]>(pattern: string, schema: T['schema']) =>
  defineCollection({ loader: glob({ pattern, base: '../../data/library' }), schema });

export const collections = {
  books: defineCollection({
    loader: glob({ pattern: '*.json', base: '../../data/library/books' }),
    schema: bookFileSchema,
  }),
  dimensions: dictionary('dimensions.json', dimensionsFileSchema),
  paradigms: dictionary('paradigms.json', paradigmsFileSchema),
  motifs: dictionary('motifs.json', motifsFileSchema),
  platforms: dictionary('platforms.json', platformsFileSchema),
  ranks: defineCollection({
    loader: glob({ pattern: '*.json', base: '../../data/library/ranks' }),
    schema: rankFileSchema,
  }),
  commentaries: defineCollection({
    loader: glob({ pattern: '*.md', base: '../../data/library/books' }),
    schema: z.object({}),
  }),
  reviews: defineCollection({
    loader: glob({ pattern: '*.md', base: '../../data/library/review' }),
    schema: z.object({
      title: z.string().min(1).max(120),
      summary: z.string().min(1).max(600),
    }),
  }),
};
