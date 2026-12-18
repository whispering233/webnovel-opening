import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { platformsFileSchema } from '../../packages/schema/src/index.ts';
import { bindRankFiles, loadBookBindings, loadRankDocuments } from './rank-binding.ts';

const atomicWrite = (path: string, content: string): void => {
  const temp = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(temp, content, 'utf8');
    renameSync(temp, path);
  } catch (error) {
    try {
      if (existsSync(temp)) unlinkSync(temp);
    } catch {
      // 临时文件清理失败不覆盖原始错误
    }
    throw error;
  }
};

const listJson = (dir: string): string[] => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(dir, name));
};

const main = (): number => {
  const libraryRoot = resolve('data', 'library');
  const platformsPath = join(libraryRoot, 'platforms.json');
  if (!existsSync(platformsPath)) throw new Error(`缺少 ${platformsPath}`);
  const platforms = platformsFileSchema.parse(JSON.parse(readFileSync(platformsPath, 'utf8')) as unknown);
  const readFile = (path: string): string | null => (existsSync(path) ? readFileSync(path, 'utf8') : null);
  const books = loadBookBindings({
    listBookFiles: () => listJson(join(libraryRoot, 'books')),
    readFile,
  });
  const rankDocs = loadRankDocuments({
    listRankFiles: () => listJson(join(libraryRoot, 'ranks')),
    readFile,
  });
  if (!rankDocs.ok) throw new Error(`${rankDocs.path}：${rankDocs.error}`);
  const boardPlatformById = new Map(platforms.boards.map((board) => [board.id, board.platformId]));
  const plan = bindRankFiles({
    files: rankDocs.files,
    books,
    boardPlatformById,
  });
  if (!plan.ok) throw new Error(`${plan.path}：${plan.error}`);
  for (const write of plan.writes) atomicWrite(write.path, write.content);
  process.stdout.write(
    `绑定完成：新增 ${plan.boundCount} 条，解除 ${plan.unboundCount} 条，更新 ${plan.writes.length} 个文件${plan.conflicts.length > 0 ? `，跳过冲突 ${plan.conflicts.length} 项` : ''}\n`,
  );
  for (const conflict of plan.conflicts) process.stdout.write(`冲突：${conflict}\n`);
  return 0;
};

try {
  process.exit(main());
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
}
