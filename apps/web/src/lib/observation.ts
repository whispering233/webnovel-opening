import type { Dimension, Observation } from '@webnovel/schema';

export type Lookups = {
  paradigms: Map<string, string>;
  motifs: Map<string, string>;
};

export type ObservationFormat = {
  primary: string;
  secondary: string | null;
  sortValue: number | null;
  title: string;
};

export const formatObservation = (observation: Observation, dimension: Dimension, lookups: Lookups): ObservationFormat => {
  const value = observation.value;
  switch (dimension.valueType) {
    case 'position': {
      const chapterLabel = observation.fromChapter === null ? '' : `第${observation.fromChapter}章`;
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

export const observationStateLabel = (state: string): string => {
  if (state === 'assessed') return '已评估';
  if (state === 'absent') return '评估过，不存在';
  if (state === 'na') return '不适用';
  return '未评估';
};
