import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bookFileSchema, dimensionsFileSchema, platformsFileSchema, type BookFile, type Dimension } from '@webnovel/schema';

export type EvidenceRef = { quote: string; locator: string };

export type ObservationRef = { bookId: string; display: string; evidence: EvidenceRef | null };

export type BookRef = { id: string; title: string; platformLabel: string; tier: string };

export type DimensionRef = { id: string; label: string; criterion: string };

export type Sources = {
  books: Map<string, BookRef>;
  observations: Map<string, ObservationRef>;
  dimensions: Map<string, DimensionRef>;
};

const libraryRoot = fileURLToPath(new URL('../../../../../data/library/', import.meta.url));

const readText = (path: string): string => readFileSync(path, 'utf8');

const loadDimensions = (): Dimension[] => dimensionsFileSchema.parse(JSON.parse(readText(join(libraryRoot, 'dimensions.json'))));

const loadPlatformNames = (): Map<string, string> => {
  const file = platformsFileSchema.parse(JSON.parse(readText(join(libraryRoot, 'platforms.json'))));
  return new Map(file.platforms.map((platform) => [platform.id, platform.name]));
};

const loadBooks = (): BookFile[] => {
  const booksDir = join(libraryRoot, 'books');
  return readdirSync(booksDir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => bookFileSchema.parse(JSON.parse(readText(join(booksDir, name)))));
};

const formatObservation = (
  observation: BookFile['observations'][number],
  dimension: Dimension | undefined,
): string => {
  if (observation.state === 'absent') return '无';
  if (observation.state === 'na') return '不适用';
  if (dimension?.valueType === 'position' && observation.fromChapter !== null) {
    return `第${observation.fromChapter}章`;
  }
  if (dimension?.valueType === 'boolean') return observation.value === true ? '是' : '否';
  return observation.value === null ? '—' : String(observation.value);
};

const buildSources = (): Sources => {
  const dimensionList = loadDimensions();
  const dimensions = new Map<string, DimensionRef>(
    dimensionList.map((dimension) => [dimension.id, { id: dimension.id, label: dimension.label, criterion: dimension.notes ?? '' }]),
  );
  const dimensionById = new Map<string, Dimension>(dimensionList.map((dimension) => [dimension.id, dimension]));

  const platformNames = loadPlatformNames();
  const books = new Map<string, BookRef>();
  const observations = new Map<string, ObservationRef>();

  for (const file of loadBooks()) {
    books.set(file.book.id, {
      id: file.book.id,
      title: file.book.title,
      platformLabel: platformNames.get(file.book.platformId) ?? file.book.platformId,
      tier: file.book.importanceTier,
    });

    const evidenceByObservation = new Map<string, EvidenceRef>(
      file.evidences.map((evidence) => [
        evidence.observationId,
        {
          quote: evidence.quoteText,
          locator: `第${evidence.locatorChapter}章 · 字符 ${evidence.locatorCharStart}–${evidence.locatorCharEnd}`,
        },
      ]),
    );

    for (const observation of file.observations) {
      observations.set(observation.id, {
        bookId: file.book.id,
        display: formatObservation(observation, dimensionById.get(observation.dimensionId)),
        evidence: evidenceByObservation.get(observation.id) ?? null,
      });
    }
  }

  return { books, observations, dimensions };
};

let cache: Sources | null = null;

export const getSources = (): Sources => {
  if (cache === null) cache = buildSources();
  return cache;
};
