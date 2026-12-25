/**
 * Upgrades a database that still has open rules and checks what it ends up with.
 */
import fs from 'fs';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PocketBase from 'pocketbase';
import { MIGRATIONS_DIR, startPocketBase, type TestServer } from './pocketbase-server';

const RULES = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule'] as const;
const schema: Array<Record<string, unknown> & { name: string }> = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../docker/pocketbase/pb_schema.json'), 'utf8')
);

let server: TestServer;
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await server?.stop();
});

async function superuser(): Promise<PocketBase> {
  const pb = new PocketBase(server.url);
  await pb.collection('_superusers').authWithPassword(server.adminEmail, server.adminPassword);
  return pb;
}

describe('access rule migration', () => {
  it('gives an existing database the shipped rules and keeps its records', async () => {
    server = await startPocketBase();
    vi.stubEnv('POCKETBASE_URL', server.url);
    vi.stubEnv('PB_ADMIN_EMAIL', server.adminEmail);
    vi.stubEnv('PB_ADMIN_PASSWORD', server.adminPassword);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.resetModules();
    const { ensureSchemaInitialized } = await import('@/lib/services/schema-init');
    expect(await ensureSchemaInitialized()).toBe(true);

    let pb = await superuser();
    const upgraded = schema.filter(({ name }) => name !== 'providerSecrets');
    for (const { name } of upgraded) {
      await pb.collections.update(name, Object.fromEntries(RULES.map((rule) => [rule, '@request.auth.id != ""'])));
    }
    const user = await pb.collection('users').create({ email: 'a@test.local', password: 'password-1', passwordConfirm: 'password-1' });
    const workspace = await pb.collection('workspaces').create({ owner: user.id, name: 'Kept' });

    await server.restart({ migrationsDir: MIGRATIONS_DIR });

    pb = await superuser();
    for (const expected of upgraded) {
      const actual = await pb.collections.getOne(expected.name) as unknown as Record<string, unknown>;
      for (const rule of RULES) {
        expect(actual[rule], `${expected.name}.${rule}`).toBe(expected[rule]);
      }
    }
    expect((await pb.collection('workspaces').getOne(workspace.id)).name).toBe('Kept');
  });

  it('does nothing to a new, empty database', async () => {
    server = await startPocketBase({ migrationsDir: MIGRATIONS_DIR });
    const names = (await (await superuser()).collections.getFullList()).map((collection) => collection.name);
    expect(names).not.toContain('blueprints');
  });
});
