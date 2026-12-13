import type { BookFile, Dimension, Motif, Observation, Paradigm, Platform } from '@webnovel/schema';

export const TIER_ORDER = ['head', 'waist', 'tail', 'untiered'] as const;

export const LAYER_ORDER = ['position', 'form', 'plot', 'rhythm', 'paradigm'] as const;

export const LAYER_LABELS: Record<string, string> = {
  position: '位置',
  form: '形态',
  plot: '情节',
  rhythm: '节奏',
  paradigm: '范式',
};

export type CellState = 'assessed' | 'absent' | 'na' | 'unknown';

export type MatrixCell = {
  state: CellState;
  primary: string;
  secondary: string | null;
  extra: string[];
  extraCount: number;
  sortValue: number | null;
  sortText: string;
  title: string;
};

export type MatrixRow = {
  bookId: string;
  title: string;
  platformId: string;
  platformLabel: string;
  tier: string;
  paradigms: string[];
  motifs: string[];
  defaultRank: number;
  cells: Record<string, MatrixCell>;
};

export type MatrixColumn = {
  id: string;
  label: string;
  layer: string;
  cardinality: string;
  valueType: string;
};

export type NamedRef = { id: string; label: string };

export type MatrixData = {
  columns: MatrixColumn[];
  layers: Array<{ id: string; label: string; span: number }>;
  rows: MatrixRow[];
  paradigms: NamedRef[];
  motifs: NamedRef[];
  platforms: NamedRef[];
  tiers: string[];
};

const UNKNOWN_CELL: MatrixCell = {
  state: 'unknown',
  primary: '',
  secondary: null,
  extra: [],
  extraCount: 0,
  sortValue: null,
  sortText: '',
  title: '未评估',
};

type Lookups = {
  paradigms: Map<string, string>;
  motifs: Map<string, string>;
};

type Formatted = {
  primary: string;
  secondary: string | null;
  sortValue: number | null;
  title: string;
};

const positionLabel = (chapter: number | null): string => (chapter === null ? '' : `第${chapter}章`);

const formatObserved = (observation: Observation, dimension: Dimension, lookups: Lookups): Formatted => {
  const value = observation.value;
  switch (dimension.valueType) {
    case 'position': {
      const chapterLabel = positionLabel(observation.fromChapter);
      const charStart = observation.fromChar;
      const charLabel = charStart === null ? null : `第${charStart.toLocaleString('zh-CN')}字`;
      return {
        primary: chapterLabel,
        secondary: charLabel,
        sortValue: charStart,
        title: `${chapterLabel || '章号缺失'} · 累计 ${charStart ?? '—'}–${observation.toChar ?? '—'} 字`,
      };
    }
    case 'ref': {
      const refId = typeof value === 'string' ? value : '';
      const table = dimension.refTable === 'paradigm' ? lookups.paradigms : lookups.motifs;
      const label = table.get(refId) ?? refId;
      return { primary: label, secondary: null, sortValue: null, title: label };
    }
    case 'boolean':
      return { primary: value === true ? '是' : '否', secondary: null, sortValue: value === true ? 1 : 0, title: dimension.label };
    case 'number':
    case 'ratio':
    case 'scale': {
      const numeric = typeof value === 'number' ? value : Number(value);
      const finite = Number.isFinite(numeric);
      return { primary: finite ? String(numeric) : String(value ?? ''), secondary: null, sortValue: finite ? numeric : null, title: dimension.label };
    }
    default:
      return { primary: value === null ? '' : String(value), secondary: null, sortValue: null, title: dimension.label };
  }
};

const buildCell = (observations: Observation[], dimension: Dimension, lookups: Lookups): MatrixCell => {
  if (observations.length === 0) return UNKNOWN_CELL;

  const assessed = observations.filter((observation) => observation.state === 'assessed');
  if (assessed.length === 0) {
    const first = observations[0];
    if (!first) return UNKNOWN_CELL;
    return first.state === 'na'
      ? { ...UNKNOWN_CELL, state: 'na', primary: '不适用', title: first.note ?? '不适用' }
      : { ...UNKNOWN_CELL, state: 'absent', primary: '无', title: first.note ?? '评估过但不存在' };
  }

  const formatted = assessed.map((observation) => formatObserved(observation, dimension, lookups));
  const head = formatted[0];
  if (!head) return UNKNOWN_CELL;

  if (dimension.cardinality === 'multi' && formatted.length > 1) {
    const values = formatted.map((item) => item.primary).filter((text) => text.length > 0);
    const visible = values.slice(0, 2);
    const extra = values.slice(2);
    const numeric = formatted.map((item) => item.sortValue).filter((item): item is number => item !== null);
    return {
      state: 'assessed',
      primary: visible[0] ?? '',
      secondary: visible[1] ?? null,
      extra,
      extraCount: extra.length,
      sortValue: numeric.length > 0 ? Math.min(...numeric) : null,
      sortText: visible[0] ?? '',
      title: values.join(' / '),
    };
  }

  return {
    state: 'assessed',
    primary: head.primary,
    secondary: head.secondary,
    extra: [],
    extraCount: 0,
    sortValue: head.sortValue,
    sortText: head.primary,
    title: head.title,
  };
};

const refValues = (observations: Observation[], dimensionId: string): string[] =>
  observations
    .filter((observation) => observation.dimensionId === dimensionId && observation.state === 'assessed')
    .map((observation) => observation.value)
    .filter((value): value is string => typeof value === 'string');

export const buildMatrix = (input: {
  books: BookFile[];
  dimensions: Dimension[];
  paradigms: Paradigm[];
  motifs: Motif[];
  platforms: Platform[];
}): MatrixData => {
  const lookups: Lookups = {
    paradigms: new Map(input.paradigms.map((item) => [item.id, item.label])),
    motifs: new Map(input.motifs.map((item) => [item.id, item.label])),
  };

  const orderedDimensions = [...input.dimensions].sort(
    (a, b) => LAYER_ORDER.indexOf(a.layer) - LAYER_ORDER.indexOf(b.layer),
  );

  const columns: MatrixColumn[] = orderedDimensions.map((dimension) => ({
    id: dimension.id,
    label: dimension.label,
    layer: dimension.layer,
    cardinality: dimension.cardinality,
    valueType: dimension.valueType,
  }));

  const layers = LAYER_ORDER.map((layer) => ({
    id: layer,
    label: LAYER_LABELS[layer] ?? layer,
    span: orderedDimensions.filter((dimension) => dimension.layer === layer).length,
  })).filter((layer) => layer.span > 0);

  const positionColumns = orderedDimensions.filter((dimension) => dimension.valueType === 'position');
  const platformNames = new Map(input.platforms.map((platform) => [platform.id, platform.name]));

  const rows: MatrixRow[] = input.books.map((file) => {
    const byDimension = new Map<string, Observation[]>();
    for (const observation of file.observations) {
      const bucket = byDimension.get(observation.dimensionId);
      if (bucket) bucket.push(observation);
      else byDimension.set(observation.dimensionId, [observation]);
    }

    const cells: Record<string, MatrixCell> = {};
    for (const dimension of orderedDimensions) {
      cells[dimension.id] = buildCell(byDimension.get(dimension.id) ?? [], dimension, lookups);
    }

    const positionValues = positionColumns
      .map((dimension) => cells[dimension.id]?.sortValue ?? null)
      .filter((value): value is number => value !== null);
    const tierIndex = TIER_ORDER.indexOf(file.book.importanceTier as (typeof TIER_ORDER)[number]);
    const tierRank = tierIndex < 0 ? TIER_ORDER.length : tierIndex;

    return {
      bookId: file.book.id,
      title: file.book.title,
      platformId: file.book.platformId,
      platformLabel: platformNames.get(file.book.platformId) ?? file.book.platformId,
      tier: file.book.importanceTier,
      paradigms: refValues(file.observations, 'paradigmMembership'),
      motifs: [...refValues(file.observations, 'openingTrigger'), ...refValues(file.observations, 'openingEvent')],
      defaultRank: tierRank * 1_000_000 + (positionValues.length > 0 ? Math.min(...positionValues) : 999_999),
      cells,
    };
  });

  rows.sort((a, b) => a.defaultRank - b.defaultRank || a.title.localeCompare(b.title, 'zh-CN'));

  const presentParadigms = new Set(rows.flatMap((row) => row.paradigms));
  const presentMotifs = new Set(rows.flatMap((row) => row.motifs));
  const presentTiers = new Set(rows.map((row) => row.tier));

  return {
    columns,
    layers,
    rows,
    paradigms: input.paradigms.filter((item) => presentParadigms.has(item.id)).map((item) => ({ id: item.id, label: item.label })),
    motifs: input.motifs.filter((item) => presentMotifs.has(item.id)).map((item) => ({ id: item.id, label: item.label })),
    platforms: input.platforms.map((item) => ({ id: item.id, label: item.name })),
    tiers: TIER_ORDER.filter((tier) => presentTiers.has(tier)),
  };
};
