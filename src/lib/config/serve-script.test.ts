import { afterEach, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Stands in for the built server: the same exports, one slow page. */
const ENTRY = `
import http from 'node:http';
export function startServer() {
  const server = http.createServer((req, res) => {
    res.write('begin ');
    setTimeout(() => res.end('end'), 400);
  });
  const done = new Promise((resolve) => server.on('close', resolve));
  server.listen(0, '127.0.0.1', () => console.log('port ' + server.address().port));
  return { server: { server }, done };
}
if (process.env.ASTRO_NODE_AUTOSTART !== 'disabled') startServer();
`;

describe('scripts/serve.mjs', () => {
  const root = mkdtempSync(join(tmpdir(), 'serve-'));
  let child: ChildProcess | undefined;
  afterEach(() => {
    // Left alive after a failure it would keep the whole test run from ending.
    child?.kill('SIGKILL');
    rmSync(root, { recursive: true, force: true });
  });

  it('finishes the open answer and leaves when it gets SIGTERM', async () => {
    mkdirSync(join(root, 'dist/server'), { recursive: true });
    writeFileSync(join(root, 'dist/server/entry.mjs'), ENTRY);
    cpSync('scripts/serve.mjs', join(root, 'scripts/serve.mjs'));

    const started = spawn(process.execPath, [join(root, 'scripts/serve.mjs')], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    child = started;
    const exited = once(started, 'exit');
    const [line] = (await once(started.stdout, 'data')) as [Buffer];
    // One server only: the entry must not have started a second one by itself.
    const ports = String(line).trim().split('\n');
    expect(ports).toHaveLength(1);

    const request = http.get({ host: '127.0.0.1', port: Number(ports[0].replace('port ', '')) });
    const [response] = (await once(request, 'response')) as [http.IncomingMessage];
    started.kill('SIGTERM');
    let body = '';
    for await (const part of response) body += String(part);
    expect(body).toBe('begin end');
    expect(await exited).toEqual([0, null]);
  });
});
