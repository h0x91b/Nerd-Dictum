/**
 * `bun run dev`: start the Vite dev server, wait until it answers, then start
 * Electron against it. Replaces `concurrently --kill-others --success first`
 * + `wait-on`, with the same behaviour:
 *
 * - Electron starts only once Vite's URL returns a 2xx response.
 * - Whichever process exits first decides the exit code, and the other one is
 *   stopped (SIGTERM, then SIGKILL after a grace period). Closing Electron
 *   therefore stops Vite, and Vite dying stops Electron.
 * - Ctrl+C / SIGTERM stops both.
 */

import path from 'path';

const ROOT = path.resolve(import.meta.dir, '..');
const POLL_INTERVAL_MS = 250;
const KILL_GRACE_MS = 5_000;

export interface Command {
  name: string;
  cmd: string[];
  env?: Record<string, string | undefined>;
}

export interface RunTogetherOptions {
  /** Long-running server, started first (Vite). */
  server: Command;
  /** Started once `waitUrl` answers with 2xx (Electron). */
  client: Command;
  waitUrl: string;
  log?: (message: string) => void;
}

export interface RunTogetherHandle {
  /** Resolves with the exit code of whichever process exited first. */
  done: Promise<number>;
  /** Stop everything, e.g. on Ctrl+C. `code` becomes the result unless a process already exited. */
  stop: (code: number) => void;
}

type Child = ReturnType<typeof Bun.spawn>;

function exitCodeOf(child: Child): number {
  if (child.exitCode !== null) return child.exitCode;
  return 1; // killed by a signal before it could report a code
}

async function isUp(url: string): Promise<boolean> {
  try {
    // Bun.fetch, not the global: the test preload swaps the global for happy-dom's.
    const response = await Bun.fetch(url);
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

export function runTogether(options: RunTogetherOptions): RunTogetherHandle {
  const log = options.log ?? ((message: string) => console.log(`[dev] ${message}`));
  const children: Child[] = [];
  let result: number | null = null;
  let resolveDone!: (code: number) => void;
  const done = new Promise<number>((resolve) => {
    resolveDone = resolve;
  });

  function spawn(command: Command): Child {
    const child = Bun.spawn(command.cmd, {
      cwd: ROOT,
      env: { ...process.env, ...command.env },
      stdin: 'inherit',
      stdout: 'inherit',
      stderr: 'inherit',
    });
    children.push(child);
    child.exited.then(() => {
      if (result === null) {
        log(`${command.name} exited with code ${exitCodeOf(child)}, stopping the rest`);
        finish(exitCodeOf(child));
      }
    });
    return child;
  }

  function finish(code: number): void {
    if (result !== null) return;
    result = code;
    const running = children.filter((child) => child.exitCode === null && child.signalCode === null);
    for (const child of running) child.kill('SIGTERM');
    const timer = setTimeout(() => {
      for (const child of running) {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      }
    }, KILL_GRACE_MS);
    Promise.all(running.map((child) => child.exited)).then(() => {
      clearTimeout(timer);
      resolveDone(code);
    });
  }

  spawn(options.server);

  (async () => {
    log(`waiting for ${options.waitUrl}`);
    while (result === null && !(await isUp(options.waitUrl))) {
      await Bun.sleep(POLL_INTERVAL_MS);
    }
    if (result !== null) return; // the server died before it came up
    log(`${options.waitUrl} is up, starting ${options.client.name}`);
    spawn(options.client);
  })();

  return { done, stop: finish };
}

function resolveBin(name: string): string {
  const bin = Bun.which(name, { PATH: path.join(ROOT, 'node_modules', '.bin') });
  if (!bin) throw new Error(`[dev] ${name} not found in node_modules/.bin — run bun install`);
  return bin;
}

if (import.meta.main) {
  const port = process.env.VITE_PORT || '12000';
  const handle = runTogether({
    server: { name: 'vite', cmd: [resolveBin('vite')] },
    client: {
      name: 'electron',
      cmd: [resolveBin('electron'), '.'],
      env: { NODE_ENV: 'development' },
    },
    waitUrl: `http://localhost:${port}`,
  });
  process.on('SIGINT', () => handle.stop(130));
  process.on('SIGTERM', () => handle.stop(143));
  process.exit(await handle.done);
}
