/**
 * Starts throwaway PocketBase servers for tests.
 *
 * Every server gets its own temporary data directory, a free port and a random
 * superuser password, so tests never touch a real database.
 */
import { execFileSync, spawn, type ChildProcess } from 'child_process';
import { randomBytes } from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
export const MIGRATIONS_DIR = path.join(ROOT, 'docker/pocketbase/pb_migrations');

export interface TestServer {
  url: string;
  adminEmail: string;
  adminPassword: string;
  /** Stops the server and starts it again on the same data. */
  restart(options?: { migrationsDir?: string }): Promise<void>;
  stop(): Promise<void>;
}

export function pocketBaseBinary(): string {
  const bin = process.env.POCKETBASE_BIN || path.join(ROOT, '.cache/pocketbase');
  if (!fs.existsSync(bin)) {
    throw new Error('PocketBase binary not found. Run `npm run test:setup` first (needs Docker), or set POCKETBASE_BIN.');
  }
  return bin;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

export async function startPocketBase(options: { migrationsDir?: string } = {}): Promise<TestServer> {
  const bin = pocketBaseBinary();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checkmate-pb-'));
  const emptyMigrations = path.join(dir, 'no_migrations');
  fs.mkdirSync(emptyMigrations);
  const dataDir = path.join(dir, 'pb_data');
  const adminEmail = 'superuser@test.local';
  const adminPassword = randomBytes(18).toString('base64url');
  let child: ChildProcess | null = null;
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;

  // --automigrate=0: admin API calls must not write files into the repository.
  const flags = (migrationsDir = emptyMigrations) => [
    `--dir=${dataDir}`,
    `--migrationsDir=${migrationsDir}`,
    '--automigrate=0',
  ];

  const start = async (migrationsDir?: string) => {
    child = spawn(bin, ['serve', `--http=127.0.0.1:${port}`, ...flags(migrationsDir)], { stdio: 'pipe' });
    let output = '';
    child.stdout?.on('data', (chunk) => { output += chunk; });
    child.stderr?.on('data', (chunk) => { output += chunk; });
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) break;
      try {
        if ((await fetch(`${url}/api/health`)).ok) return;
      } catch {
        // not listening yet
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`PocketBase did not start:\n${output}`);
  };

  const halt = async () => {
    const running = child;
    child = null;
    if (!running || running.exitCode !== null) return;
    const exited = new Promise((resolve) => running.once('exit', resolve));
    running.kill('SIGTERM');
    await exited;
  };

  execFileSync(bin, ['superuser', 'upsert', adminEmail, adminPassword, ...flags()], { stdio: 'pipe' });
  await start(options.migrationsDir);

  return {
    url,
    adminEmail,
    adminPassword,
    restart: async (next = {}) => {
      await halt();
      await start(next.migrationsDir);
    },
    stop: async () => {
      await halt();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
