import type { SampleStatus } from '../api.ts';

const LABELS: Record<SampleStatus, string> = {
  qualified: '合格',
  unqualified: '不合格',
  missing: '缺少状态',
};

export const StatusBadge = ({ status }: { status: SampleStatus }) => (
  <span className={`badge badge-${status}`}>{LABELS[status]}</span>
);

export const BooleanBadge = ({ ok, okLabel = '通过', failLabel = '有问题' }: { ok: boolean; okLabel?: string; failLabel?: string }) => (
  <span className={`badge ${ok ? 'badge-ok' : 'badge-fail'}`}>{ok ? okLabel : failLabel}</span>
);
