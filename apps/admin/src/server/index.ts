import { createServer } from 'node:http';
import { createApp } from './app.ts';

const HOST = '127.0.0.1';
const port = Number(process.env.ADMIN_PORT ?? '4322');
const app = createApp();

const server = createServer(async (req, res) => {
  try {
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    }
    const hostHeader = req.headers.host ?? `${HOST}:${port}`;
    const requestUrl = `http://${hostHeader}${req.url ?? '/'}`;
    let body: Uint8Array<ArrayBuffer> | undefined;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      body = new Uint8Array(Buffer.concat(chunks));
    }
    const request = new Request(requestUrl, {
      method: req.method ?? 'GET',
      headers,
      ...(body === undefined ? {} : { body }),
    });
    const response = await app.fetch(request);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    const payload = Buffer.from(await response.arrayBuffer());
    res.end(payload);
  } catch (error) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ code: '1004', msg: '校验失败', data: { message: error instanceof Error ? error.message : String(error) } }));
  }
});

server.requestTimeout = 600_000;

server.listen(port, HOST, () => {
  process.stdout.write(`admin server listening on http://${HOST}:${port}\n`);
});
