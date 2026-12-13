export const TIER_ORDER = ['head', 'waist', 'tail', 'untiered'] as const;

export const LAYER_ORDER = ['position', 'form', 'plot', 'rhythm', 'paradigm'] as const;

export const LAYER_LABELS: Record<string, string> = {
  position: '位置',
  form: '形态',
  plot: '情节',
  rhythm: '节奏',
  paradigm: '范式',
};

export const TIER_LABELS: Record<string, string> = {
  head: '头部',
  waist: '腰部',
  tail: '尾部',
  untiered: '未分层',
};
