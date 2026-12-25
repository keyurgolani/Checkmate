/**
 * Routes that act with superuser rights must decide on their own who is asking.
 */
import fs from 'fs';
import path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import type PocketBase from 'pocketbase';
import {
  connectSuperuser, cookieJar, createAccount, forgedToken, jsonRequest, signInAs, putSession, type Account,
} from './route-helpers';

vi.mock('next/headers', async () => ({ cookies: async () => (await import('./route-helpers')).cookieJar }));

const DEMO = { email: 'demo@test.local', password: 'demo-password-for-tests' };

let superuser: PocketBase;
let demo: Account;
let victim: Account;

async function addData(account: Account) {
  const owner = account.record.id;
  const workspace = await superuser.collection('workspaces').create({ owner, name: 'Work' });
  const blueprint = await superuser.collection('blueprints').create({ owner, workspace: workspace.id, title: 'Plan', visibility: 'private' });
  await superuser.collection('items').create({ blueprint: blueprint.id, path: '1', itemType: 'task', content: 'Step', position: 1 });
  await superuser.collection('instances').create({ blueprint: blueprint.id, user: owner, name: 'Run' });
  await superuser.collection('notifications').create({ user: owner, type: 'system', title: 'Hi' });
}

async function countData(account: Account): Promise<number> {
  const count = async (name: string, field: string) =>
    (await superuser.collection(name).getList(1, 1, { filter: `${field} = "${account.record.id}"` })).totalItems;
  return await count('workspaces', 'owner') + await count('blueprints', 'owner') + await count('instances', 'user') + await count('notifications', 'user');
}

async function clearData(account: Account) {
  for (const [name, field] of [['instances', 'user'], ['workspaces', 'owner'], ['notifications', 'user']] as const) {
    for (const record of await superuser.collection(name).getFullList({ filter: `${field} = "${account.record.id}"` })) {
      await superuser.collection(name).delete(record.id);
    }
  }
}

const demoReset = async (body?: unknown) => {
  const { POST } = await import('@/app/api/auth/demo-reset/route');
  // Next.js passes the request to every handler, even one that does not declare it.
  return (POST as (request: Request) => ReturnType<typeof POST>)(jsonRequest(body));
};
const signOut = async () => (await import('@/app/api/auth/signout/route')).POST();

beforeAll(async () => {
  vi.stubEnv('DEMO_USER_EMAIL', DEMO.email);
  vi.stubEnv('DEMO_USER_PASSWORD', DEMO.password);
  superuser = await connectSuperuser();
  demo = await createAccount(superuser, { ...DEMO, passwordConfirm: DEMO.password });
  victim = await createAccount(superuser);
});

afterAll(() => vi.unstubAllEnvs());

beforeEach(async () => {
  cookieJar.clear();
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await clearData(demo);
  await clearData(victim);
  await addData(demo);
  await addData(victim);
});

describe('setup', () => {
  it('is not reachable over HTTP', () => {
    expect(fs.existsSync(path.resolve(__dirname, '../app/api/setup'))).toBe(false);
  });

  it('is not started by creating a client', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { createPocketBaseClient } = await import('@/lib/pocketbase');
    createPocketBaseClient();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('demo reset', () => {
  it('refuses a caller without a session, whatever the body claims', async () => {
    const response = await demoReset({ userId: victim.record.id, email: DEMO.email });
    expect(response.status).toBe(403);
    expect(await countData(victim)).toBe(4);
    expect(await countData(demo)).toBe(4);
  });

  it('refuses another signed-in account', async () => {
    signInAs(victim);
    expect((await demoReset({ userId: demo.record.id, email: DEMO.email })).status).toBe(403);
    expect(await countData(demo)).toBe(4);
    expect(await countData(victim)).toBe(4);
  });

  it('refuses a session cookie with a token PocketBase did not issue', async () => {
    putSession(forgedToken(demo.record.id), demo.record);
    expect((await demoReset()).status).toBe(403);
    expect(await countData(demo)).toBe(4);
  });

  it('ignores the identity written in the cookie and uses the token', async () => {
    putSession(victim.pb.authStore.token, demo.record);
    expect((await demoReset()).status).toBe(403);
    putSession(demo.pb.authStore.token, { ...demo.record, id: victim.record.id });
    expect((await demoReset()).status).toBe(200);
    expect(await countData(victim)).toBe(4);
    expect(await countData(demo)).toBe(0);
  });

  it('clears only the demo account, and can be repeated', async () => {
    signInAs(demo);
    expect((await demoReset({ userId: victim.record.id })).status).toBe(200);
    expect(await countData(demo)).toBe(0);
    expect(await countData(victim)).toBe(4);
    expect((await demoReset()).status).toBe(200);
  });

  it('survives two resets at the same time', async () => {
    signInAs(demo);
    const statuses = (await Promise.all([demoReset(), demoReset()])).map((response) => response.status);
    expect(statuses).toEqual([200, 200]);
    expect(await countData(demo)).toBe(0);
  });

  it('reports data it could not remove', async () => {
    const [blueprint] = await superuser.collection('blueprints').getFullList({ filter: `owner = "${demo.record.id}"` });
    const blocker = await superuser.collection('instances').create({ blueprint: blueprint!.id, user: victim.record.id, name: 'Uses it' });
    signInAs(demo);
    expect((await demoReset()).status).toBe(500);
    await superuser.collection('instances').delete(blocker.id);
    expect((await demoReset()).status).toBe(200);
    expect(await countData(demo)).toBe(0);
  });

  it('is off when no demo account is configured', async () => {
    signInAs(demo);
    vi.stubEnv('DEMO_USER_PASSWORD', '');
    expect((await demoReset()).status).toBe(403);
    vi.stubEnv('DEMO_USER_PASSWORD', DEMO.password);
    expect(await countData(demo)).toBe(4);
  });
});

describe('sign-out', () => {
  it('does not reset anything for a made-up session', async () => {
    putSession(forgedToken(victim.record.id), { ...victim.record, email: DEMO.email });
    expect((await signOut()).status).toBe(200);
    putSession(victim.pb.authStore.token, { ...victim.record, email: DEMO.email });
    expect((await signOut()).status).toBe(200);
    expect(await countData(victim)).toBe(4);
    expect(await countData(demo)).toBe(4);
  });

  it('resets the demo account when the demo user signs out', async () => {
    signInAs(demo);
    expect((await signOut()).status).toBe(200);
    expect(await countData(demo)).toBe(0);
  });
});

describe('demo sign-in', () => {
  const demoSignIn = async () => (await import('@/app/api/auth/demo/route')).POST();

  it('signs in on the server without revealing the password', async () => {
    const response = await demoSignIn();
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('pb_auth=');
    expect((await response.text()) + response.headers.get('set-cookie')).not.toContain(DEMO.password);
  });

  it('is off when no demo account is configured', async () => {
    vi.stubEnv('DEMO_USER_PASSWORD', '');
    expect((await demoSignIn()).status).toBe(404);
    vi.stubEnv('DEMO_USER_PASSWORD', DEMO.password);
  });
});

describe('access requests', () => {
  it('are sent only in the name of a verified account', async () => {
    const { POST } = await import('@/app/api/templates/request-access/route');
    const [blueprint] = await superuser.collection('blueprints').getFullList({ filter: `owner = "${victim.record.id}"` });
    putSession(forgedToken(demo.record.id), demo.record);
    expect((await POST(jsonRequest({ templateId: blueprint!.id }) as NextRequest)).status).toBe(401);
    signInAs(demo);
    expect((await POST(jsonRequest({ templateId: blueprint!.id }) as NextRequest)).status).toBe(200);
  });
});

describe('collaboration', () => {
  it('still notifies the invited person', async () => {
    const { POST } = await import('@/app/api/templates/[id]/collaborators/route');
    const guest = await createAccount(superuser);
    const [blueprint] = await superuser.collection('blueprints').getFullList({ filter: `owner = "${victim.record.id}"` });
    signInAs(victim);
    const response = await POST(
      jsonRequest({ email: guest.record.email, permissionLevel: 'viewer' }) as NextRequest,
      { params: Promise.resolve({ id: blueprint!.id }) },
    );
    expect(response.status).toBe(201);
    const notes = await guest.pb.collection('notifications').getFullList();
    expect(notes.map((note) => note.type)).toEqual(['collaboration_invite']);
  });

  it('lists collaborators with their name, and the email only if they show it', async () => {
    const route = await import('@/app/api/templates/[id]/collaborators/route');
    const guest = await createAccount(superuser, { displayName: 'Guest' });
    const [blueprint] = await superuser.collection('blueprints').getFullList({ filter: `owner = "${victim.record.id}"` });
    await superuser.collection('collaborators').create({
      blueprint: blueprint!.id, user: guest.record.id, permissionLevel: 'viewer', invitedAt: new Date().toISOString(),
    });
    signInAs(victim);
    const list = async () =>
      (await (await route.GET(new Request('http://localhost/api') as NextRequest, { params: Promise.resolve({ id: blueprint!.id }) })).json()).collaborators[0].user;
    expect(await list()).toEqual({ id: guest.record.id, displayName: 'Guest', email: '' });
    await superuser.collection('users').update(guest.record.id, { emailVisibility: true });
    expect((await list()).email).toBe(guest.record.email);
  });

  it('shows who published a template to signed-out visitors, and nothing else about them', async () => {
    const { GET } = await import('@/app/api/search/route');
    await superuser.collection('users').update(victim.record.id, { displayName: 'Template Author' });
    const [blueprint] = await superuser.collection('blueprints').getFullList({ filter: `owner = "${victim.record.id}"` });
    await superuser.collection('blueprints').update(blueprint!.id, { visibility: 'public', title: 'Findable plan' });
    const text = await (await GET(new Request('http://localhost/api/search?q=Findable') as NextRequest)).text();
    expect(JSON.parse(text).templates.map((template: { ownerName: string }) => template.ownerName)).toEqual(['Template Author']);
    expect(text).not.toContain(victim.record.email);
  });
});
