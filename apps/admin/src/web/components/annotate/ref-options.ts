import type { Dimension } from '@webnovel/schema';
import motifsText from '../../../../../../data/library/motifs.json?raw';
import paradigmsText from '../../../../../../data/library/paradigms.json?raw';

type Motif = {
  id: string;
  label: string;
  axis: string;
  aliases: string[];
};

type Paradigm = {
  id: string;
  label: string;
};

const motifs = JSON.parse(motifsText) as Motif[];
const paradigms = JSON.parse(paradigmsText) as Paradigm[];

export type RefOption = { value: string; label: string };

export const refOptionsFor = (dimension: Dimension): RefOption[] => {
  if (dimension.refTable === 'paradigm') return paradigms.map((item) => ({ value: item.id, label: item.label }));
  if (dimension.refTable === 'motif') {
    const axis = dimension.id === 'openingTrigger' ? 'trigger' : dimension.id === 'openingEvent' ? 'event' : null;
    return motifs
      .filter((item) => axis === null || item.axis === axis)
      .map((item) => ({ value: item.id, label: item.label }));
  }
  return [];
};
