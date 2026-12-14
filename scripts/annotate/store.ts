import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { writeFileAtomic } from '../collect/file-io.ts';
import { loadValidationContext } from './context.ts';
import { validateDraft, type NormalizedDraft, type NormalizedObservation, type ValidationIssue } from './validate.ts';

export type StoredAnnotationDraft = {
  draftId: string;
  bookId: string;
  producer: string;
  createdAt: string;
  status: 'pending';
  warnings: string[];
  observations: NormalizedObservation[];
};

export type ImportFailure = { ok: false; issues: ValidationIssue[]; exitCode: number };
export type ImportResult = { ok: true; draft: StoredAnnotationDraft; path: string } | ImportFailure;

const buildDraftId = (draft: NormalizedDraft): string => {
  const hash = createHash('sha256')
    .update(JSON.stringify({ bookId: draft.bookId, producer: draft.producer, observations: draft.observations }))
    .digest('hex');
  const prefix = draft.bookId.slice(0, 12).replace(/-+$/u, '');
  return `draft-${prefix}-${hash.slice(0, 12)}`;
};

export const runImport = (input: { root?: string; bookId: string; raw: unknown; now?: string }): ImportResult => {
  const root = resolve(input.root ?? process.cwd());
  const now = input.now ?? new Date().toISOString();
  const loaded = loadValidationContext({ root, bookId: input.bookId, now });
  if (!loaded.ok) return loaded;
  const validated = validateDraft({ raw: input.raw, context: loaded.context });
  if (!validated.ok) {
    const exitCode = validated.issues.some((issue) => issue.code === 'missing-corpus' || issue.code === 'stale-corpus') ? 3 : 1;
    return { ok: false, issues: validated.issues, exitCode };
  }
  const draftId = buildDraftId(validated.draft);
  const stored: StoredAnnotationDraft = {
    draftId,
    bookId: validated.draft.bookId,
    producer: validated.draft.producer,
    createdAt: validated.draft.createdAt,
    status: 'pending',
    warnings: validated.draft.warnings,
    observations: validated.draft.observations,
  };
  const path = resolve(root, '.data', 'annotation-drafts', `${draftId}.json`);
  writeFileAtomic(path, `${JSON.stringify(stored, null, 2)}\n`);
  return { ok: true, draft: stored, path };
};

export const runImportFile = (input: { root?: string; bookId: string; filePath: string; now?: string }): ImportResult => {
  const filePath = resolve(input.filePath);
  if (!existsSync(filePath)) {
    return { ok: false, issues: [{ path: filePath, message: `草稿文件不存在：${filePath}` }], exitCode: 2 };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
  } catch (error) {
    return { ok: false, issues: [{ path: filePath, message: `读取或解析草稿 JSON 失败：${(error as Error).message}` }], exitCode: 2 };
  }
  return runImport({ root: input.root, bookId: input.bookId, raw, now: input.now });
};
