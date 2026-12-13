import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { bookFileSchema } from '@webnovel/schema';

export const collections = {
  books: defineCollection({
    loader: glob({ pattern: '*.json', base: '../../data/library/books' }),
    schema: bookFileSchema,
  }),
};
