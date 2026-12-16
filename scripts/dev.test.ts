import { describe, it, expect } from 'bun:test';
import { existsSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { runTogether } from './dev';

const BUN = process.execPath;
const quiet = () => {};

function freePort(): number {
  const server = Bun.serve({ port: 0, fetch: () => new Response('') });
  const port = server.port;
  server.stop(true);
  if (port === undefined) throw new Error('Bun.serve did not report a port');
  return port;
}

function serverCommand(port: number) {
  return { name: 'server', cmd: [BUN, '-e', `Bun.serve({ port: ${port}, fetch: () => new Response('ok') })`] };
}

async function answers(url: string): Promise<boolean> {
  try {
    const response = await Bun.fetch(url);
    await response.body?.cancel();
    return true;
  } catch {
    return false;
  }
}

describe('runTogether', () => {
  it('starts the client once the server answers, and stops the server when the client exits', async () => {
    const port = freePort();
    const url = `http://localhost:${port}`;
    const handle = runTogether({
      server: serverCommand(port),
      client: { name: 'client', cmd: [BUN, '-e', `const r = await fetch('${url}'); process.exit(r.ok ? 0 : 9)`] },
      waitUrl: url,
      log: quiet,
    });
    expect(await handle.done).toBe(0);
    expect(await answers(url)).toBe(false);
  });

  it("returns the client's exit code when the client exits first", async () => {
    const port = freePort();
    const handle = runTogether({
      server: serverCommand(port),
      client: { name: 'client', cmd: [BUN, '-e', 'process.exit(7)'] },
      waitUrl: `http://localhost:${port}`,
      log: quiet,
    });
    expect(await handle.done).toBe(7);
  });

  it('never starts the client if the server dies before it comes up', async () => {
    const marker = path.join(mkdtempSync(path.join(tmpdir(), 'dev-test-')), 'client-ran');
    const handle = runTogether({
      server: { name: 'server', cmd: [BUN, '-e', 'process.exit(3)'] },
      client: { name: 'client', cmd: [BUN, '-e', `await Bun.write('${marker}', 'x')`] },
      waitUrl: `http://localhost:${freePort()}`,
      log: quiet,
    });
    expect(await handle.done).toBe(3);
    await Bun.sleep(400); // longer than one poll interval
    expect(existsSync(marker)).toBe(false);
  });

  it('stop() kills a server that never came up and reports the given code', async () => {
    const handle = runTogether({
      server: { name: 'server', cmd: [BUN, '-e', 'setInterval(() => {}, 1000)'] },
      client: { name: 'client', cmd: [BUN, '-e', 'process.exit(0)'] },
      waitUrl: `http://localhost:${freePort()}`,
      log: quiet,
    });
    await Bun.sleep(300);
    handle.stop(130);
    expect(await handle.done).toBe(130);
  });
});
