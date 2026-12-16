export type RawLineRule = {
  id: string;
  description: string;
  test: (line: string) => boolean;
};

export type RawInlineRule = {
  id: string;
  description: string;
  pattern: RegExp;
  replacement: string;
};

export type RawHeadingRule = {
  id: string;
  description: string;
  normalize: (line: string) => string | null;
};

export type RawCleanProfile = {
  id: string;
  dropLineRules: RawLineRule[];
  inlineRules: RawInlineRule[];
  headingRules: RawHeadingRule[];
};

const NUMERAL = '[0-9０-９零〇一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟廿卅干]+';

const separatedLine = (line: string): boolean =>
  /^[-=*_]{4,}$/.test(line) || (line.length <= 60 && /^[-=*_]{3,}/.test(line) && /[-=*_]{3,}$/.test(line));

const urlOnlyLine = (line: string): boolean =>
  line.length <= 60 && /https?:\/\/|www\.|\.com|\.net|\.org|\.cc/i.test(line);

const adReaderLine = (line: string): boolean =>
  line.length <= 80 && /(本章未完|点击下一页|手机用户请浏览|天才一秒记住|一秒记住本站|请记住本书首发|首发域名|UU看书|uu看书|爱下电子书|新笔趣)/u.test(line);

const adBrandLine = (line: string): boolean =>
  line.length <= 40 && /^(?:笔趣阁|顶点小说|全本小说网)/u.test(line);

const adSiteLine = (line: string): boolean =>
  line.length <= 80 && /(最快更新阅读|请收藏本站|无弹窗|手机阅读|最新网址|txt下载|全本下载)/iu.test(line);

const navLine = (line: string): boolean => /^(目录|返回目录|上一章|下一章|章节目录|加入书签)$/u.test(line);

const watermarkLine = (line: string): boolean => /^[（(]?本章完[）)]?$/u.test(line);

const authorNoteLine = (line: string): boolean => /^(?:作者的话|ps[:：]|PS[:：]|求票|求收藏|求推荐)/u.test(line);

const qishuxiaSiteLine = (line: string): boolean =>
  line.length <= 80 && /(奇书网|qishuxia\.com|qishuxia)/iu.test(line);

const stripOrdinalHeadingPrefix = (line: string): string | null => {
  const next = line.replace(new RegExp(`^[0-9０-９]+\\s+(?=第\\s*${NUMERAL}\\s*[章节回话])`, 'u'), '');
  return next === line ? null : next;
};

const genericDropLineRules: RawLineRule[] = [
  { id: 'separator-line', description: '分隔线', test: separatedLine },
  { id: 'ad-reader-line', description: '阅读器/站点广告行', test: adReaderLine },
  { id: 'ad-brand-line', description: '站点品牌广告行', test: adBrandLine },
  { id: 'ad-site-line', description: '常见站点声明行', test: adSiteLine },
  { id: 'url-only-line', description: '仅含网址的行', test: urlOnlyLine },
  { id: 'nav-line', description: '目录导航行', test: navLine },
  { id: 'watermark-line', description: '本章完水印行', test: watermarkLine },
  { id: 'author-note-line', description: '作者注/求票行', test: authorNoteLine },
];

const genericInlineRules: RawInlineRule[] = [
  {
    id: 'inline-next-page',
    description: '行内下一页提示',
    pattern: /[（(]?本章未完[，,]?请点击下一页继续阅读[）)]?/gu,
    replacement: '',
  },
  { id: 'inline-url', description: '行内网址', pattern: /https?:\/\/\S+/gu, replacement: '' },
  { id: 'inline-www', description: '行内 www 地址', pattern: /www\.\S+/gu, replacement: '' },
  {
    id: 'inline-site-address',
    description: '行内站点地址话术',
    pattern: /[（(]?天才一秒记住本站地址[^）)]*[）)]?/gu,
    replacement: '',
  },
];

const genericHeadingRules: RawHeadingRule[] = [
  { id: 'heading-ordinal-prefix', description: '标题行序号前缀', normalize: stripOrdinalHeadingPrefix },
];

const qishuxiaExtraDropLineRules: RawLineRule[] = [
  { id: 'qishuxia-site-line', description: '奇书网站点声明行', test: qishuxiaSiteLine },
];

export const GENERIC_RAW_CLEAN_PROFILE: RawCleanProfile = {
  id: 'generic',
  dropLineRules: genericDropLineRules,
  inlineRules: genericInlineRules,
  headingRules: genericHeadingRules,
};

export const QISHUXIA_RAW_CLEAN_PROFILE: RawCleanProfile = {
  id: 'qishuxia',
  dropLineRules: [...genericDropLineRules, ...qishuxiaExtraDropLineRules],
  inlineRules: genericInlineRules,
  headingRules: genericHeadingRules,
};

export const RAW_CLEAN_PROFILES: Record<string, RawCleanProfile> = {
  generic: GENERIC_RAW_CLEAN_PROFILE,
  qishuxia: QISHUXIA_RAW_CLEAN_PROFILE,
};

export const resolveRawCleanProfileId = (input: { source?: string; profileId?: string }): string =>
  input.profileId ?? (input.source === 'qishuxia' ? 'qishuxia' : 'generic');

export const resolveRawCleanProfile = (input: { source?: string; profileId?: string }): RawCleanProfile => {
  const profileId = resolveRawCleanProfileId(input);
  const profile = RAW_CLEAN_PROFILES[profileId];
  if (!profile) throw new Error(`未知 raw 清洗 profile：${profileId}`);
  return profile;
};
