import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export type SpawnResult = { code: number; stdout: string; stderr: string };

export type SpawnFn = (command: string, args: string[], timeoutMs: number) => Promise<SpawnResult>;

export type BrowserCandidate = { path: string; source: string };

const candidatesFor = (env: NodeJS.ProcessEnv): BrowserCandidate[] => {
  const list: BrowserCandidate[] = [];
  const fromEnv = env.COLLECT_BROWSER_PATH;
  if (fromEnv) list.push({ path: fromEnv, source: '环境变量 COLLECT_BROWSER_PATH' });

  const home = homedir();
  list.push(
    { path: join(home, '.betterwright', 'chromium', 'win-x64', 'betterchromium.exe'), source: 'BetterWright 自带 Chromium' },
    { path: 'C:/Program Files/Google/Chrome/Application/chrome.exe', source: 'Chrome' },
    { path: 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', source: 'Chrome (x86)' },
    { path: 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', source: 'Edge' },
    { path: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', source: 'Edge (x86)' },
    { path: '/usr/bin/google-chrome', source: 'Chrome (Linux)' },
    { path: '/usr/bin/chromium', source: 'Chromium (Linux)' },
    { path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', source: 'Chrome (macOS)' },
  );
  return list;
};

export const browserCandidates = candidatesFor;

export const resolveBrowser = (env: NodeJS.ProcessEnv = process.env, exists: (path: string) => boolean = existsSync): string => {
  const candidates = candidatesFor(env);
  for (const candidate of candidates) {
    if (exists(candidate.path)) return candidate.path;
  }
  const listed = candidates.map((candidate) => `  - ${candidate.path}（${candidate.source}）`).join('\n');
  throw new Error(`找不到可用的无头浏览器。请安装 Chrome/Edge，或设置 COLLECT_BROWSER_PATH。候选路径：\n${listed}`);
};

export const spawnOnce: SpawnFn = (command, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    // command 只能来自 resolveBrowser() 的候选列表：绝对路径且文件存在。
    // 参数以 argv 传入且 shell: false，不经过 shell 解释。
    if (!isAbsolute(command) || !existsSync(command)) {
      reject(new Error(`浏览器路径不可用：${command}`));
      return;
    }
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`浏览器超时（${timeoutMs} ms）`));
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutChunks.push(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        code: code ?? -1,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });
  });

export type FetchDomOptions = {
  browserPath: string;
  timeoutMs?: number;
  virtualTimeBudgetMs?: number;
  spawnFn?: SpawnFn;
};

export const buildBrowserArgs = (url: string, profileDir: string, virtualTimeBudgetMs: number): string[] => [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  `--user-data-dir=${profileDir}`,
  `--virtual-time-budget=${virtualTimeBudgetMs}`,
  '--dump-dom',
  url,
];

export const fetchDom = async (url: string, options: FetchDomOptions): Promise<string> => {
  if (!/^https?:\/\//u.test(url)) {
    throw new Error(`只接受 http(s) 地址，收到：${url}`);
  }
  const timeoutMs = options.timeoutMs ?? 30_000;
  const virtualTimeBudgetMs = options.virtualTimeBudgetMs ?? 8_000;
  const spawnFn = options.spawnFn ?? spawnOnce;
  const profileDir = mkdtempSync(join(tmpdir(), 'collect-profile-'));

  try {
    const result = await spawnFn(options.browserPath, buildBrowserArgs(url, profileDir, virtualTimeBudgetMs), timeoutMs);
    if (result.code !== 0) {
      throw new Error(`浏览器退出码 ${result.code}：${result.stderr.trim().slice(0, 400)}`);
    }
    if (!/<html/i.test(result.stdout)) {
      throw new Error('浏览器没有返回 HTML，可能被挑战页拦截');
    }
    return result.stdout;
  } finally {
    rmSync(profileDir, { recursive: true, force: true });
  }
};

export const fetchDomWithRetry = async (url: string, options: FetchDomOptions): Promise<string> => {
  let lastError: unknown;
  for (let attempt = 0; attempt <= 1; attempt += 1) {
    try {
      return await fetchDom(url, options);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
};
