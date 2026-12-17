import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';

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

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const noop = (): void => undefined;

const removeTempDir = async (dir: string): Promise<void> => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      await sleep(100);
    }
  }
};

const safeRemoveTempDir = async (dir: string, cleanup?: (dir: string) => void | Promise<void>): Promise<void> => {
  try {
    if (cleanup) await cleanup(dir);
    else await removeTempDir(dir);
  } catch {
    return;
  }
};

export type FetchDomOptions = {
  browserPath: string;
  timeoutMs?: number;
  virtualTimeBudgetMs?: number;
  spawnFn?: SpawnFn;
  cleanup?: (dir: string) => void | Promise<void>;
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
    await safeRemoveTempDir(profileDir, options.cleanup);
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

export type FetchBytesInput = {
  url: string;
  pageUrl?: string;
  browserPath: string;
  timeoutMs?: number;
};

export type FetchBytesResult = {
  bytes: Uint8Array;
  fileName: string | null;
};

type CdpMessage = { id?: number; method?: string; result?: unknown; error?: { message?: string } };

const connectCdp = async (wsUrl: string): Promise<{
  send: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
  events: CdpMessage[];
  close: () => void;
}> => {
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP WebSocket 连接超时')), 10_000);
    ws.onopen = () => {
      clearTimeout(timer);
      resolve();
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('CDP WebSocket 连接失败'));
    };
  });
  let nextId = 0;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (reason: unknown) => void }>();
  const events: CdpMessage[] = [];
  ws.onmessage = (event) => {
    let data: CdpMessage;
    try {
      data = JSON.parse(String(event.data)) as CdpMessage;
    } catch {
      return;
    }
    if (typeof data.id === 'number' && pending.has(data.id)) {
      const handler = pending.get(data.id);
      pending.delete(data.id);
      if (!handler) return;
      if (data.error) handler.reject(new Error(data.error.message ?? 'CDP 调用失败'));
      else handler.resolve(data.result);
      return;
    }
    if (typeof data.method === 'string') events.push(data);
  };
  const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP 调用超时：${method}`));
      }, 20_000);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (reason) => {
          clearTimeout(timer);
          reject(reason);
        },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { send, events, close: () => ws.close() };
};

const waitForCdpPort = async (profileDir: string, timeoutMs: number): Promise<number> => {
  const portFile = join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(portFile)) {
      const content = readFileSync(portFile, 'utf8').trim();
      const firstLine = content.split(/\r?\n/u)[0] ?? '';
      const port = Number(firstLine);
      if (Number.isInteger(port) && port > 0) return port;
    }
    await sleep(100);
  }
  throw new Error('浏览器未在限定时间内启动（缺少 DevToolsActivePort）');
};

const waitForLoad = async (events: CdpMessage[], startIndex: number, timeoutMs: number): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (events.slice(startIndex).some((event) => event.method === 'Page.loadEventFired')) return;
    await sleep(100);
  }
  throw new Error('浏览器页面加载超时');
};

const waitForDownloadedFile = async (downloadDir: string, timeoutMs: number): Promise<string> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const names = readdirSync(downloadDir);
    const pending = names.some((name) => name.endsWith('.crdownload') || name.endsWith('.tmp'));
    const completed = names.find((name) => !name.endsWith('.crdownload') && !name.endsWith('.tmp'));
    if (!pending && completed) {
      const filePath = join(downloadDir, completed);
      const size = statSync(filePath).size;
      if (size > 0) return filePath;
    }
    await sleep(100);
  }
  throw new Error('浏览器下载超时或没有产生文件');
};

export type SearchFormViaBrowserInput = {
  pageUrl: string;
  fieldName: string;
  query: string;
  browserPath: string;
  timeoutMs?: number;
  cleanup?: (dir: string) => void | Promise<void>;
};

export const buildSearchFormScript = (fieldName: string, query: string): string => `(() => {
  const field = ${JSON.stringify(fieldName)};
  const value = ${JSON.stringify(query)};
  const input = [...document.querySelectorAll('input')].find((item) => item.name === field);
  if (!input) return { ok: false, reason: '未找到搜索输入框' };
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (setter) setter.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const form = input.form ?? input.closest('form');
  if (!form) return { ok: false, reason: '未找到搜索表单' };
  const button = form.querySelector('button, input[type="submit"], input[type="button"]');
  if (button) {
    setTimeout(() => { button.click(); }, 0);
    return { ok: true, mode: 'button' };
  }
  setTimeout(() => {
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.submit();
  }, 0);
  return { ok: true, mode: 'form' };
})()`;

type EvaluateResult = {
  result?: { value?: unknown };
  exceptionDetails?: { text?: string; exception?: { description?: string } };
};

export const searchFormViaBrowser = async (input: SearchFormViaBrowserInput): Promise<string> => {
  if (!/^https?:\/\//u.test(input.pageUrl)) {
    throw new Error(`只接受 http(s) 地址，收到：${input.pageUrl}`);
  }
  if (!isAbsolute(input.browserPath) || !existsSync(input.browserPath)) {
    throw new Error(`浏览器路径不可用：${input.browserPath}`);
  }
  if (input.fieldName.trim() === '') throw new Error('搜索表单字段名不能为空');
  const timeoutMs = input.timeoutMs ?? 60_000;
  const profileDir = mkdtempSync(join(tmpdir(), 'search-form-profile-'));
  const child = spawn(
    input.browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      'about:blank',
    ],
    { stdio: 'ignore', shell: false },
  );
  let wsClient: Awaited<ReturnType<typeof connectCdp>> | null = null;
  try {
    const port = await waitForCdpPort(profileDir, Math.min(timeoutMs, 15_000));
    const targets = (await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json())) as Array<{
      type?: string;
      webSocketDebuggerUrl?: string;
    }>;
    const page = targets.find((target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string');
    if (!page?.webSocketDebuggerUrl) throw new Error('浏览器没有可用的页面调试目标');
    wsClient = await connectCdp(page.webSocketDebuggerUrl);
    await wsClient.send('Page.enable');
    await wsClient.send('Runtime.enable');
    const openStart = wsClient.events.length;
    await wsClient.send('Page.navigate', { url: input.pageUrl });
    await waitForLoad(wsClient.events, openStart, timeoutMs);
    const submitStart = wsClient.events.length;
    const filled = (await wsClient.send('Runtime.evaluate', {
      expression: buildSearchFormScript(input.fieldName, input.query),
      returnByValue: true,
    })) as EvaluateResult;
    if (filled.exceptionDetails) {
      const detail = filled.exceptionDetails.exception?.description ?? filled.exceptionDetails.text ?? '未知错误';
      throw new Error(`搜索表单填写失败：${detail}`);
    }
    const fillValue = filled.result?.value as { ok?: boolean; reason?: string } | undefined;
    if (!fillValue?.ok) throw new Error(`搜索表单提交失败：${fillValue?.reason ?? '未知原因'}`);
    await waitForLoad(wsClient.events, submitStart, timeoutMs);
    const deadline = Date.now() + Math.min(timeoutMs, 5_000);
    for (;;) {
      const rendered = (await wsClient.send('Runtime.evaluate', {
        expression: 'document.documentElement.outerHTML',
        returnByValue: true,
      })) as EvaluateResult;
      const html = typeof rendered.result?.value === 'string' ? rendered.result.value : '';
      if (html.includes('txt-list-row5') || html.includes('间隔时间不得少于') || Date.now() >= deadline) return html;
      await sleep(100);
    }
  } finally {
    try {
      wsClient?.close();
    } catch {
      noop();
    }
    try {
      child.kill('SIGKILL');
    } catch {
      noop();
    }
    await safeRemoveTempDir(profileDir, input.cleanup);
  }
};

export const fetchBytesViaBrowser = async (input: FetchBytesInput): Promise<FetchBytesResult> => {
  if (!/^https?:\/\//u.test(input.url)) {
    throw new Error(`只接受 http(s) 地址，收到：${input.url}`);
  }
  if (input.pageUrl !== undefined && !/^https?:\/\//u.test(input.pageUrl)) {
    throw new Error(`只接受 http(s) 地址，收到：${input.pageUrl}`);
  }
  if (!isAbsolute(input.browserPath) || !existsSync(input.browserPath)) {
    throw new Error(`浏览器路径不可用：${input.browserPath}`);
  }
  const timeoutMs = input.timeoutMs ?? 60_000;
  const profileDir = mkdtempSync(join(tmpdir(), 'fetch-bytes-profile-'));
  const downloadDir = mkdtempSync(join(tmpdir(), 'fetch-bytes-download-'));
  const child = spawn(
    input.browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      'about:blank',
    ],
    { stdio: 'ignore', shell: false },
  );
  let wsClient: Awaited<ReturnType<typeof connectCdp>> | null = null;
  try {
    const port = await waitForCdpPort(profileDir, Math.min(timeoutMs, 15_000));
    const targets = (await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json())) as Array<{
      type?: string;
      webSocketDebuggerUrl?: string;
    }>;
    const page = targets.find((target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string');
    if (!page?.webSocketDebuggerUrl) throw new Error('浏览器没有可用的页面调试目标');
    wsClient = await connectCdp(page.webSocketDebuggerUrl);
    await wsClient.send('Page.enable');
    await wsClient.send('Runtime.enable');
    try {
      await wsClient.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir, eventsEnabled: true });
    } catch {
      await wsClient.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
    }
    if (input.pageUrl !== undefined) {
      const start = wsClient.events.length;
      await wsClient.send('Page.navigate', { url: input.pageUrl });
      await waitForLoad(wsClient.events, start, timeoutMs);
    }
    await wsClient.send('Page.navigate', { url: input.url });
    const filePath = await waitForDownloadedFile(downloadDir, timeoutMs);
    return { bytes: new Uint8Array(readFileSync(filePath)), fileName: basename(filePath) };
  } finally {
    try {
      wsClient?.close();
    } catch {
      noop();
    }
    try {
      child.kill('SIGKILL');
    } catch {
      noop();
    }
    await safeRemoveTempDir(downloadDir);
    await safeRemoveTempDir(profileDir);
  }
};
