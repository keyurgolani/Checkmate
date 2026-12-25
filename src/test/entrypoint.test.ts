/**
 * First start of the PocketBase container, run with a stand-in binary.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const ENTRYPOINT = path.resolve(__dirname, '../../docker/pocketbase/entrypoint.sh');
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'checkmate-entrypoint-'));
  fs.mkdirSync(path.join(root, 'pb_data'));
  // Records its arguments; "superuser" fails when FAIL_SUPERUSER is set.
  fs.writeFileSync(path.join(root, 'pocketbase'), `#!/bin/sh
echo "$1" >> "${root}/calls"
if [ "$1" = superuser ] && [ -n "$FAIL_SUPERUSER" ]; then exit 1; fi
`, { mode: 0o755 });
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function run(env: Record<string, string>) {
  const result = spawnSync('sh', [ENTRYPOINT], {
    env: { PATH: process.env.PATH!, PB_ROOT: root, ...env } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  const calls = path.join(root, 'calls');
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [],
    initialized: fs.existsSync(path.join(root, 'pb_data/.setup_complete')),
  };
}

const EMAIL = 'root@example.com';
// In parts, so that the repository no longer contains the value itself.
const RETIRED_DEFAULT = ['checkmate', 'admin', '2026'].join('_');

describe('PocketBase entrypoint', () => {
  it.each([
    ['no password', { PB_ADMIN_EMAIL: EMAIL }],
    ['no email', { PB_ADMIN_PASSWORD: 'a-private-password' }],
    ['the default of earlier versions', { PB_ADMIN_EMAIL: EMAIL, PB_ADMIN_PASSWORD: RETIRED_DEFAULT }],
    ['a password that is too short', { PB_ADMIN_EMAIL: EMAIL, PB_ADMIN_PASSWORD: 'short' }],
  ])('refuses a first start with %s', (_name, env) => {
    const result = run(env as Record<string, string>);
    expect(result.status).not.toBe(0);
    expect(result.calls).toEqual([]);
    expect(result.initialized).toBe(false);
    expect(result.output).toContain('PB_ADMIN_');
  });

  it('creates the superuser before it serves, and never prints the password', () => {
    const result = run({ PB_ADMIN_EMAIL: EMAIL, PB_ADMIN_PASSWORD: 'a-private-password' });
    expect(result.status).toBe(0);
    expect(result.calls).toEqual(['superuser', 'serve']);
    expect(result.initialized).toBe(true);
    expect(result.output).not.toContain('a-private-password');
  });

  it('stops when the superuser cannot be created', () => {
    const result = run({ PB_ADMIN_EMAIL: EMAIL, PB_ADMIN_PASSWORD: 'a-private-password', FAIL_SUPERUSER: '1' });
    expect(result.status).not.toBe(0);
    expect(result.calls).toEqual(['superuser']);
    expect(result.initialized).toBe(false);
  });

  it('starts an existing database without touching the superuser', () => {
    fs.writeFileSync(path.join(root, 'pb_data/.setup_complete'), '');
    expect(run({}).calls).toEqual(['serve']);
  });

  it('warns when an existing database is configured with the old default', () => {
    fs.writeFileSync(path.join(root, 'pb_data/.setup_complete'), '');
    const result = run({ PB_ADMIN_EMAIL: EMAIL, PB_ADMIN_PASSWORD: RETIRED_DEFAULT });
    expect(result.calls).toEqual(['serve']);
    expect(result.output).toContain('WARNING');
    expect(result.output).not.toContain(RETIRED_DEFAULT);
  });
});
