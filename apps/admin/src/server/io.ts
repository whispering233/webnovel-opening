import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export type Envelope<T = unknown> = { code: string; msg: string; data?: T };

export const ERROR_MESSAGES: Record<string, string> = {
  '0': 'success',
  '1001': '参数格式错误',
  '1002': '资源不存在',
  '1003': '语料缺失',
  '1004': '校验失败',
  '1005': '引用被占用，无法删除',
  '1006': '写入冲突',
  '1007': '外部数据源不可用',
  '1008': '额度或速率受限',
};

export const ok = <T>(data: T): Envelope<T> => ({ code: '0', msg: 'success', data });

export const fail = (code: string, data?: unknown, msg = ERROR_MESSAGES[code] ?? '未知错误'): Envelope => ({
  code,
  msg,
  ...(data === undefined ? {} : { data }),
});

export const writeFileAtomic = (path: string, content: string | Uint8Array): void => {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const temp = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(temp, content);
    renameSync(temp, path);
  } catch (error) {
    try {
      if (existsSync(temp)) unlinkSync(temp);
    } catch {
      // 清理临时文件失败不覆盖原始错误
    }
    throw error;
  }
};

export const readTextIfExists = (path: string): string | null => (existsSync(path) ? readFileSync(path, 'utf8') : null);

export const readBytesIfExists = (path: string): Uint8Array | null => (existsSync(path) ? readFileSync(path) : null);

export const readJsonIfExists = (path: string): unknown | null => {
  const text = readTextIfExists(path);
  if (text === null) return null;
  return JSON.parse(text) as unknown;
};

export const sha256Text = (text: string): string =>
  createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

export const sha256Bytes = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

export const resolveRootPath = (root: string, ...parts: string[]): string => resolve(root, ...parts);

export const formatPath = (segments: readonly (string | number)[]): string => {
  let rendered = '';
  for (const segment of segments) {
    if (typeof segment === 'number') rendered += `[${segment}]`;
    else rendered = rendered ? `${rendered}.${segment}` : segment;
  }
  return rendered;
};
