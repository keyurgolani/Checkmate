/**
 * What the app does to PocketBase when it starts. Uses its own server, because
 * it changes the whole database.
 */
import PocketBase from 'pocketbase';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPocketBase } from './pocketbase-server';
import { ensureSchemaInitialized, resetSchemaInitialization } from '@/lib/services/schema-init';

const DEMO_EMAIL = 'demo@startup.test';
const OLD_PASSWORD = 'an-older-demo-password';
const NEW_PASSWORD = 'the-configured-demo-password';

let server: Awaited<ReturnType<typeof startPocketBase>>;
let superuser: PocketBase;

const start = () => {
  resetSchemaInitialization();
  return ensureSchemaInitialized();
};
const signIn = (password: string) =>
  new PocketBase(server.url).collection('users').authWithPassword(DEMO_EMAIL, password).then(() => true, () => false);

beforeAll(async () => {
  server = await startPocketBase();
  superuser = new PocketBase(server.url);
  superuser.autoCancellation(false);
  await superuser.collection('_superusers').authWithPassword(server.adminEmail, server.adminPassword);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await server.stop();
});

beforeEach(() => {
  vi.stubEnv('POCKETBASE_URL', server.url);
  vi.stubEnv('PB_ADMIN_EMAIL', server.adminEmail);
  vi.stubEnv('PB_ADMIN_PASSWORD', server.adminPassword);
  vi.stubEnv('DEMO_USER_EMAIL', '');
  vi.stubEnv('DEMO_USER_PASSWORD', '');
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});

describe('starting the app', () => {
  it('creates no demo account unless one is configured', async () => {
    expect(await start()).toBe(true);
    expect(await superuser.collection('users').getFullList()).toEqual([]);
  });

  it('restores the access rules and keeps the data', async () => {
    const user = await superuser.collection('users').create({
      email: 'owner@startup.test', password: OLD_PASSWORD, passwordConfirm: OLD_PASSWORD,
    });
    const workspace = await superuser.collection('workspaces').create({ owner: user.id, name: 'Kept' });
    await superuser.collections.update('workspaces', { listRule: '' });

    expect(await start()).toBe(true);

    expect((await superuser.collections.getOne('workspaces')).listRule).toContain('@request.auth.id');
    expect((await superuser.collection('workspaces').getOne(workspace.id)).name).toBe('Kept');
  });

  it('gives an existing demo account the configured password', async () => {
    await superuser.collection('users').create({ email: DEMO_EMAIL, password: OLD_PASSWORD, passwordConfirm: OLD_PASSWORD });
    vi.stubEnv('DEMO_USER_EMAIL', DEMO_EMAIL);
    vi.stubEnv('DEMO_USER_PASSWORD', NEW_PASSWORD);

    expect(await start()).toBe(true);

    expect(await signIn(OLD_PASSWORD)).toBe(false);
    expect(await signIn(NEW_PASSWORD)).toBe(true);
  });

  it('fails without admin credentials, and never logs the values', async () => {
    vi.stubEnv('PB_ADMIN_PASSWORD', 'not-the-right-password');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await start()).toBe(false);
    vi.stubEnv('PB_ADMIN_PASSWORD', '');
    expect(await start()).toBe(false);
    expect(JSON.stringify(errors.mock.calls)).not.toContain('not-the-right-password');
  });
});

describe('checking the secrets at startup', () => {
  const check = async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit'); }) as never);
    try {
      (await import('@/lib/startup-check')).checkSecrets();
      return 'started';
    } catch {
      return 'stopped';
    } finally {
      exit.mockRestore();
    }
  };

  it('stops the server without an admin password', async () => {
    vi.stubEnv('PB_ADMIN_PASSWORD', '');
    expect(await check()).toBe('stopped');
  });

  it('only warns about the optional secrets', async () => {
    vi.stubEnv('PROVIDER_KEY_SECRET', '');
    vi.stubEnv('RELAY_TOKEN_SECRET', '');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await check()).toBe('started');
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
