import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bookFileSchema } from '@webnovel/schema';
import { checkLibrary, type CheckMode, type Issue } from '@webnovel/schema/check';
import { parseAcquisitionMeta } from '../../../../scripts/acquisition-meta.ts';
import { sanitizeUserFacingReason } from './download-reason.ts';

export type CheckItem = { severity: 'error' | 'warning'; path: string; message: string };
export type CheckSection = { ok: boolean; items: CheckItem[] };
export type CheckData = {
  schema: CheckSection;
  references: CheckSection;
  quotes: CheckSection;
  fingerprints: CheckSection;
  coordinates: CheckSection;
  sampleStatus: CheckSection;
  corpus: CheckSection;
};

type SectionName = Exclude<keyof CheckData, 'sampleStatus' | 'corpus'>;

const categoryOf = (issue: Issue): SectionName => {
  const message = issue.message;
  if (/本机缺少切章|缺少本机切章|缺少切章产物/.test(message)) return 'schema';
  if (/累计坐标|坐标|偏移/.test(message)) return 'coordinates';
  if (/引文/.test(message)) return 'quotes';
  if (/sha256|指纹|字符数|charLength|charCount|cumulativeCharCount|本机章节|本机累计/.test(message)) return 'fingerprints';
  if (/悬空|不存在|重复|单值维度|未声明|可绑定但未绑定/.test(message)) return 'references';
  return 'schema';
};

const emptySection = (): CheckSection => ({ ok: true, items: [] });

const addItem = (section: CheckSection, item: CheckItem): void => {
  section.items.push(item);
  if (item.severity === 'error') section.ok = false;
};

const listBookFiles = (root: string): string[] => {
  const dir = join(root, 'data', 'library', 'books');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(dir, name));
};

const collectSampleStatus = (root: string): CheckSection => {
  const section = emptySection();
  for (const bookPath of listBookFiles(root)) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(bookPath, 'utf8')) as unknown;
    } catch (error) {
      addItem(section, { severity: 'error', path: bookPath, message: `读取书目失败：${(error as Error).message}` });
      continue;
    }
    const parsed = bookFileSchema.safeParse(raw);
    if (!parsed.success) continue;
    const bookId = parsed.data.book.id;
    const metaPath = join(root, 'data', 'raw-novel', `${bookId}.meta.json`);
    if (!existsSync(metaPath)) {
      addItem(section, {
        severity: 'error',
        path: metaPath,
        message: `缺少本地获取状态（sampleStatus=missing）；请先获取或上传正文并完成切章`,
      });
    } else {
      try {
        const meta = parseAcquisitionMeta(readFileSync(metaPath, 'utf8'));
        if (meta.status !== 'qualified') {
          const reason = sanitizeUserFacingReason(meta.reason, { source: meta.source, sourceUrl: meta.sourceUrl });
          addItem(section, {
            severity: 'error',
            path: metaPath,
            message: `sampleStatus=${meta.status}：${reason}`,
          });
        }
      } catch (error) {
        addItem(section, { severity: 'error', path: metaPath, message: `读取本地获取状态失败：${(error as Error).message}` });
      }
    }
    if (!parsed.data.novelSource || parsed.data.chapters.length === 0) {
      addItem(section, {
        severity: 'error',
        path: `${bookPath}#novelSource`,
        message: '事实源缺少切章事实（novelSource/chapters）',
      });
      continue;
    }
    const totalChars = parsed.data.chapters.reduce((sum, chapter) => sum + chapter.charCount, 0);
    const chapterCount = parsed.data.chapters.length;
    const qualified = chapterCount === 30 || totalChars >= 100000;
    if (!qualified) {
      addItem(section, {
        severity: 'error',
        path: `${bookPath}#novelSource.sampledCharCount`,
        message: `sample-qualified：样本需满足 30 章 OR ≥100000 非空白字符，当前 ${chapterCount} 章 ${totalChars} 字`,
      });
    }
    if (chapterCount > 30 || totalChars > 112000) {
      addItem(section, {
        severity: 'error',
        path: `${bookPath}#novelSource.sampledCharCount`,
        message: `sample-cap：样本超过硬上限（≤30 章且 ≤112000 字），当前 ${chapterCount} 章 ${totalChars} 字`,
      });
    }
  }
  return section;
};

const collectCorpus = (root: string): CheckSection => {
  const section = emptySection();
  for (const bookPath of listBookFiles(root)) {
    let parsed: ReturnType<typeof bookFileSchema.safeParse>;
    try {
      parsed = bookFileSchema.safeParse(JSON.parse(readFileSync(bookPath, 'utf8')) as unknown);
    } catch {
      continue;
    }
    if (!parsed.success || parsed.data.chapters.length === 0) continue;
    const bookId = parsed.data.book.id;
    const dir = join(root, 'data', 'preprocess-novel', bookId);
    for (const chapter of parsed.data.chapters) {
      const chapterPath = join(dir, chapter.fileName);
      if (!existsSync(chapterPath)) {
        addItem(section, {
          severity: 'error',
          path: chapterPath,
          message: `事实源有第 ${chapter.index} 章，本机缺少切章产物 ${chapter.fileName}；请先完成切章`,
        });
      }
    }
  }
  return section;
};

export const buildCheckData = (input: { root: string; mode?: CheckMode }): CheckData => {
  const { root, mode = 'strict' } = input;
  const report = checkLibrary(join(root, 'data', 'library'), mode);
  const sections: Record<SectionName, CheckSection> = {
    schema: emptySection(),
    references: emptySection(),
    quotes: emptySection(),
    fingerprints: emptySection(),
    coordinates: emptySection(),
  };
  for (const issue of report.issues) {
    const name = categoryOf(issue);
    if (name === 'schema' && /本机缺少切章|缺少本机切章|缺少切章产物/.test(issue.message)) {
      continue;
    }
    addItem(sections[name], issue);
  }
  const sampleStatus = collectSampleStatus(root);
  const corpus = mode === 'strict' ? collectCorpus(root) : emptySection();
  return {
    schema: sections.schema,
    references: sections.references,
    quotes: sections.quotes,
    fingerprints: sections.fingerprints,
    coordinates: sections.coordinates,
    sampleStatus,
    corpus,
  };
};
