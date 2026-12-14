import type { Dimension } from '@webnovel/schema';
import dimensionsText from '../../../../../data/library/dimensions.json?raw';

export const LAYER_ORDER = ['position', 'form', 'plot', 'rhythm', 'paradigm'] as const;

export const LAYER_LABELS: Record<string, string> = {
  position: '位置',
  form: '形态',
  plot: '情节',
  rhythm: '节奏',
  paradigm: '范式',
};

const parseDimensions = (): Dimension[] => {
  const parsed = JSON.parse(dimensionsText) as unknown;
  if (!Array.isArray(parsed)) throw new Error('dimensions.json 格式错误');
  return parsed as Dimension[];
};

export const DIMENSIONS: Dimension[] = parseDimensions();
