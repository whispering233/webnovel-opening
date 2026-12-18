import { Tag, Tooltip } from 'antd';
import type { SampleStage } from '../api.ts';

const SAMPLE_STAGE_LABELS: Record<SampleStage, string> = {
  qualified: '合格',
  pending_split: '待切章',
  split_failed: '切章失败',
  failed: '获取失败',
  missing: '未获取',
  invalid: '状态异常',
};

const SAMPLE_STAGE_COLORS: Record<SampleStage, string> = {
  qualified: 'success',
  pending_split: 'warning',
  split_failed: 'error',
  failed: 'error',
  missing: 'default',
  invalid: 'error',
};

const PLATFORM_LABELS: Record<string, string> = {
  qidian: '起点中文网',
  fanqie: '番茄小说',
  jjwxc: '晋江文学城',
  faloo: '飞卢小说网',
  qimao: '七猫免费小说',
  zongheng: '纵横中文网',
  seventeenk: '17K小说网',
  sfacg: 'SF轻小说',
  ciweimao: '刺猬猫',
  changpei: '长佩文学',
  shuqi: '书旗小说',
};

const TIER_LABELS: Record<string, string> = {
  head: '头部',
  waist: '腰部',
  tail: '尾部',
  untiered: '未分层',
};

export const platformLabel = (platformId: string): string => PLATFORM_LABELS[platformId] ?? platformId;

export const tierLabel = (tier: string): string => TIER_LABELS[tier] ?? tier;

export const platformOptions = Object.entries(PLATFORM_LABELS).map(([value, label]) => ({ value, label }));

export const sampleReasonText = (reason: string): string => {
  const trimmed = reason.trim();
  if (trimmed === '') return '—';
  if (/EPERM|Permission denied|collect-profile/i.test(trimmed)) {
    return '下载失败，请重试下载或上传 TXT。';
  }
  if (/data\/raw-novel|meta\.json|本地无获取状态/i.test(trimmed)) {
    return '本机尚无正文获取状态，可在书目中进入「正文获取与切章」上传或下载 TXT。';
  }
  if (/缺少本机切章样本/u.test(trimmed)) {
    return '尚未完成切章，请先上传或下载正文并切章。';
  }
  if (/^本地获取状态解析失败/u.test(trimmed)) {
    return '本机获取状态无法读取，请重新获取正文。';
  }
  return trimmed
    .replace(/\\\\\?\\[^\s'"]+/gu, '本机临时目录')
    .replace(/[A-Za-z]:\\[^\s，。；）'"]+/gu, '本机文件')
    .replace(/(?:^|[\s（(])(?:\.{0,2}\/)?(?:data|apps|packages|scripts|\.data)\/[^\s，。；）]+/gu, '本机文件')
    .trim();
};

export const formatBusinessTime = (value: string | null | undefined): string => {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  const hour = String(parsed.getHours()).padStart(2, '0');
  const minute = String(parsed.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hour}:${minute}`;
};

export const sampleStageReasonText = (stage: SampleStage, reason: string): string => {
  if (stage === 'missing') return '尚未获取正文';
  if (stage === 'invalid') return '本机获取状态无法读取';
  return sampleReasonText(reason);
};

export const SampleStageBadge = ({ stage, reason }: { stage: SampleStage; reason: string }) => (
  <Tooltip title={sampleStageReasonText(stage, reason)}>
    <Tag color={SAMPLE_STAGE_COLORS[stage]}>{SAMPLE_STAGE_LABELS[stage]}</Tag>
  </Tooltip>
);

export const BooleanBadge = ({ ok, okLabel = '通过', failLabel = '有问题' }: { ok: boolean; okLabel?: string; failLabel?: string }) => (
  <Tag color={ok ? 'success' : 'error'}>{ok ? okLabel : failLabel}</Tag>
);
