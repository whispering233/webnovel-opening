import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const readFileIfExists = (path: string): string | null => (existsSync(path) ? readFileSync(path, 'utf8') : null);

export const writeFileAtomic = (path: string, content: string): void => {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const temp = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(temp, content, 'utf8');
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
