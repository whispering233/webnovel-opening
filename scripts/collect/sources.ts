import { resolve } from 'node:path';
import { loadDotEnv, resolveDaoSearchConfig } from './daosearch.ts';
import { readFileIfExists, writeFileAtomic } from './file-io.ts';
import { runSourcesSync, type SourcesSyncDeps } from './sources-sync.ts';

const main = async (): Promise<number> => {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write('用法：pnpm data:sources\n同步 DaoSearch /sources 到 data/library/platforms.json（缓存 24 小时，缓存在 .data/daosearch/sources.json）。\n');
    return 0;
  }
  const config = resolveDaoSearchConfig({ fileEnv: loadDotEnv(), env: process.env });
  const deps: SourcesSyncDeps = {
    libraryRoot: resolve('data', 'library'),
    cachePath: resolve('.data', 'daosearch', 'sources.json'),
    config,
    readFile: readFileIfExists,
    writeFile: writeFileAtomic,
    now: () => new Date().toISOString(),
    log: (message) => process.stdout.write(`${message}\n`),
  };
  const result = await runSourcesSync(deps);
  process.stdout.write(
    `完成：平台 ${result.platformCount} 个，${result.written ? '已写盘' : '无变化'}${result.fromCache ? '（来自缓存）' : ''}\n`,
  );
  return 0;
};

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
