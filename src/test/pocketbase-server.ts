/**
 * A PocketBase fixture of its own for suites that change the whole database or
 * sign in with superuser credentials. It starts empty, without the schema.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT } from './fixture/binary';
import { startPocketBase as startFixture } from './fixture/pocketbase';

export const MIGRATIONS_DIR = path.join(REPO_ROOT, 'docker/pocketbase/pb_migrations');

export interface TestServer {
  url: string;
  adminEmail: string;
  adminPassword: string;
  /** Stops the server and starts it again on the same data. */
  restart(options?: { migrationsDir?: string }): Promise<void>;
  stop(): Promise<void>;
}

export async function startPocketBase(options: { migrationsDir?: string } = {}): Promise<TestServer> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'checkmate-superuser-'));
  const superuserFile = path.join(dir, 'superuser.json');
  try {
    const fixture = await startFixture({ ...options, schema: 'none', superuserFile });
    const { email, password } = JSON.parse(await fs.readFile(superuserFile, 'utf8')) as { email: string; password: string };
    return {
      url: fixture.url,
      adminEmail: email,
      adminPassword: password,
      restart: (next) => fixture.restart(next),
      stop: () => fixture.stop(),
    };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
