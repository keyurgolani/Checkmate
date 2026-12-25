/**
 * Helpers to call Next.js route handlers against the test PocketBase server.
 *
 * Test files must mock next/headers with `cookieJar`:
 *   vi.mock('next/headers', async () => ({ cookies: async () => (await import('./route-helpers')).cookieJar }));
 */
import { randomBytes } from 'node:crypto';
import type PocketBase from 'pocketbase';
import type { RecordModel } from 'pocketbase';
import { createAdminTestClient, createTestClient, testDataFactory } from './pocketbase-helpers';

const store = new Map<string, string>();

export const cookieJar = {
  get: (name: string) => (store.has(name) ? { name, value: store.get(name)! } : undefined),
  set: (name: string, value: string) => void store.set(name, value),
  delete: (name: string) => void store.delete(name),
  clear: () => store.clear(),
};

export interface Account {
  pb: PocketBase;
  record: RecordModel;
}

/**
 * A superuser client. Also gives this test file's environment a superuser of its
 * own, because the routes under test read their admin credentials from there.
 */
export async function connectSuperuser(): Promise<PocketBase> {
  const pb = createAdminTestClient();
  const email = `routes-${randomBytes(6).toString('hex')}@fixture.test`;
  const password = randomBytes(24).toString('hex');
  await pb.collection('_superusers').create({ email, password, passwordConfirm: password });
  process.env.PB_ADMIN_EMAIL = email;
  process.env.PB_ADMIN_PASSWORD = password;
  return pb;
}

export async function createAccount(superuser: PocketBase, data: Record<string, unknown> = {}): Promise<Account> {
  const email = testDataFactory.email();
  const password = testDataFactory.password();
  await superuser.collection('users').create({ email, password, passwordConfirm: password, ...data });
  const pb = createTestClient();
  pb.autoCancellation(false);
  const { record } = await pb.collection('users').authWithPassword((data.email as string) ?? email, (data.password as string) ?? password);
  return { pb, record };
}

/** Puts a session cookie in the jar. `model` can claim anything, as a caller could. */
export function putSession(token: string, model: Record<string, unknown>): void {
  cookieJar.set('pb_auth', JSON.stringify({ token, model }));
}

export function signInAs({ pb, record }: Account): void {
  putSession(pb.authStore.token, record);
}

/** A token that looks valid (well-formed, not expired) but was not issued by PocketBase. */
export function forgedToken(id: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ id, exp, type: 'auth' })}.${encode({ no: 'signature' })}`;
}

export function jsonRequest(body?: unknown): Request {
  return new Request('http://localhost/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
