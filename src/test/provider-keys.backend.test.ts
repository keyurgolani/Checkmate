/**
 * Saved AI and web research keys stay on the server.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import type PocketBase from 'pocketbase';
import { LLMProvider, WebResearchProvider, type LLMSettings } from '@/lib/pocketbase-types';
import {
  connectSuperuser, cookieJar, createAccount, forgedToken, jsonRequest, signInAs, putSession, type Account,
} from './route-helpers';

vi.mock('next/headers', async () => ({ cookies: async () => (await import('./route-helpers')).cookieJar }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

const LLM_KEY = 'sk-test-llm-0123456789-WXYZ';
const WEB_KEY = 'tvly-test-web-0123456789-QRST';

const settings = (overrides: Partial<LLMSettings> = {}): LLMSettings => ({
  provider: LLMProvider.OPENAI,
  apiKey: LLM_KEY,
  baseUrl: null,
  selectedModel: 'gpt-4o',
  selfHosted: false,
  webResearch: { enabled: true, provider: WebResearchProvider.TAVILY, apiKey: WEB_KEY, baseUrl: null, selfHosted: false },
  ...overrides,
});

let superuser: PocketBase;
let user: Account;

const save = async (llmSettings: LLMSettings) =>
  (await import('@/app/(dashboard)/settings/actions')).updateLLMSettings({ llmSettings });
const storedPreferences = async (account = user) =>
  (await superuser.collection('users').getOne(account.record.id)).preferences;
const secretsOf = (account = user) =>
  superuser.collection('providerSecrets').getFullList({ filter: `user = "${account.record.id}"` });
const resolve = async (stored: LLMSettings, account = user) =>
  (await import('@/lib/services/provider-keys')).resolveLLMSettings(superuser, account.record.id, stored);

/** Everything a browser or a database reader could see. */
function expectNoKeys(value: unknown) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  expect(text).not.toContain(LLM_KEY);
  expect(text).not.toContain(WEB_KEY);
}

beforeAll(async () => {
  vi.stubEnv('PROVIDER_KEY_SECRET', 'p'.repeat(40));
  vi.stubEnv('RELAY_TOKEN_SECRET', 'r'.repeat(40));
  superuser = await connectSuperuser();
});

afterAll(() => vi.unstubAllEnvs());

beforeEach(async () => {
  cookieJar.clear();
  vi.restoreAllMocks();
  vi.stubEnv('PROVIDER_KEY_SECRET', 'p'.repeat(40));
  user = await createAccount(superuser, { preferences: { theme: 'dark' } });
  signInAs(user);
});

describe('saving settings', () => {
  it('encrypts the keys and keeps them out of the user record and the cookie', async () => {
    expect(await save(settings())).toEqual({ success: true });

    const preferences = await storedPreferences();
    expectNoKeys(preferences);
    expectNoKeys(await secretsOf());
    expectNoKeys(cookieJar.get('pb_auth')!.value);
    expect(preferences.theme).toBe('dark');
    expect(preferences.llmSettings).toMatchObject({
      provider: 'openai', apiKey: null, hasApiKey: true, apiKeyLastFour: 'WXYZ',
      webResearch: { provider: 'tavily', apiKey: null, hasApiKey: true, apiKeyLastFour: 'QRST' },
    });
    const resolved = await resolve(preferences.llmSettings);
    expect(resolved.apiKey).toBe(LLM_KEY);
    expect(resolved.webResearch?.apiKey).toBe(WEB_KEY);
  });

  it('keeps a saved key when the field is left empty', async () => {
    await save(settings());
    await save(settings({ apiKey: null, selectedModel: 'gpt-5' }));
    const { llmSettings } = await storedPreferences();
    expect(llmSettings).toMatchObject({ selectedModel: 'gpt-5', hasApiKey: true });
    expect((await resolve(llmSettings)).apiKey).toBe(LLM_KEY);
  });

  it('drops the key when the provider or its address changes', async () => {
    await save(settings());
    await save(settings({ provider: LLMProvider.OPENAI_COMPATIBLE, apiKey: null, baseUrl: 'https://elsewhere.example', webResearch: null }));
    const { llmSettings } = await storedPreferences();
    expect(llmSettings.hasApiKey).toBe(false);
    expect((await resolve(llmSettings)).apiKey).toBeNull();
    expect(await secretsOf()).toEqual([]);
  });

  it('removes the key on request', async () => {
    await save(settings());
    await save(settings({ apiKey: null, removeApiKey: true }));
    expect((await storedPreferences()).llmSettings.hasApiKey).toBe(false);
    expect((await secretsOf()).map((secret) => secret.kind)).toEqual(['webResearch']);
  });

  it('refuses to save a key when the server cannot encrypt it', async () => {
    vi.stubEnv('PROVIDER_KEY_SECRET', '');
    const result = await save(settings());
    expect(result.success).toBe(false);
    expectNoKeys(result);
    expectNoKeys(await storedPreferences());
    expect(await secretsOf()).toEqual([]);
  });

  it('refuses a session PocketBase did not issue', async () => {
    putSession(forgedToken(user.record.id), user.record);
    expect((await save(settings())).success).toBe(false);
    expect(await secretsOf()).toEqual([]);
  });
});

describe('using a saved key', () => {
  it('works only for the account and address it was saved for', async () => {
    await save(settings());
    const other = await createAccount(superuser);
    expect((await resolve(settings({ apiKey: null }), other)).apiKey).toBeNull();
    expect((await resolve(settings({ apiKey: null, baseUrl: 'https://elsewhere.example' }))).apiKey).toBeNull();
  });

  it('does not open a record that was copied to another account', async () => {
    await save(settings());
    const other = await createAccount(superuser);
    const [secret] = await secretsOf();
    await superuser.collection('providerSecrets').create({
      user: other.record.id, kind: secret!.kind, provider: secret!.provider, baseUrl: secret!.baseUrl, ciphertext: secret!.ciphertext,
    });
    const resolved = await resolve(settings({ apiKey: null }), other);
    expect([resolved.apiKey, resolved.webResearch?.apiKey]).toEqual([null, null]);
  });

  it('is not possible after the encryption secret changed', async () => {
    await save(settings());
    vi.stubEnv('PROVIDER_KEY_SECRET', 'q'.repeat(40));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await resolve(settings({ apiKey: null }))).apiKey).toBeNull();
  });
});

describe('AI routes', () => {
  const generate = async (body: unknown) =>
    (await import('@/app/api/llm/generate/route')).POST(jsonRequest(body) as NextRequest);
  const models = async (body: unknown) =>
    (await import('@/app/api/llm/models/route')).POST(jsonRequest(body) as NextRequest);

  /** Lets PocketBase calls through and answers everything else. */
  function interceptProvider() {
    const calls: Array<{ url: string; headers: string }> = [];
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith(process.env.POCKETBASE_URL!)) return realFetch(input, init);
      calls.push({ url, headers: JSON.stringify(init?.headers ?? {}) });
      return Response.json({ data: [{ id: 'gpt-4o' }] });
    });
    return calls;
  }

  it('refuse a session PocketBase did not issue', async () => {
    await save(settings());
    putSession(forgedToken(user.record.id), user.record);
    const calls = interceptProvider();
    expect((await generate({ query: 'x' })).status).toBe(401);
    expect((await models({ provider: 'openai' })).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('use the saved key without the browser sending it', async () => {
    await save(settings());
    const calls = interceptProvider();
    const response = await models({ provider: 'openai', apiKey: null, baseUrl: null, selectedModel: null });
    expect(response.status).toBe(200);
    expectNoKeys(await response.text());
    expect(calls[0]!.headers).toContain(LLM_KEY);
  });

  it('never send the saved key to an address from the request', async () => {
    await save(settings());
    const calls = interceptProvider();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await models({ provider: 'openai-compatible', baseUrl: 'https://elsewhere.example', selectedModel: null });
    await generate({ query: 'x', settings: { provider: 'openai-compatible', baseUrl: 'https://elsewhere.example', selectedModel: 'm' } });
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls.filter(({ url }) => url.includes('elsewhere.example'))) expectNoKeys(call.headers);
    expect(calls.filter(({ url }) => url.includes('elsewhere.example')).length).toBeLessThanOrEqual(1);
  });
});

describe('requests relayed through the browser', () => {
  const start = async (body: unknown) =>
    (await import('@/app/api/relay/start/route')).POST(jsonRequest(body) as NextRequest);
  const next = async (body: unknown) =>
    (await import('@/app/api/relay/next/route')).POST(jsonRequest(body) as NextRequest);

  const relayed = () => settings({
    webResearch: { enabled: true, provider: WebResearchProvider.SEARXNG, apiKey: null, baseUrl: 'http://localhost:8888', selfHosted: true },
  });

  it('carry no key, not even inside the token', async () => {
    await save(relayed());
    const response = await start({ operation: 'generate', query: 'x' });
    const text = await response.text();
    expect(JSON.parse(text).relay).toBe(true);
    expectNoKeys(text);
    for (const part of (JSON.parse(text).token as string).split('.')) {
      expectNoKeys(Buffer.from(part, 'base64url').toString('latin1'));
    }
  });

  it('can only be continued by the account that started them', async () => {
    await save(relayed());
    const { token } = await (await start({ operation: 'generate', query: 'x' })).json();
    signInAs(await createAccount(superuser));
    expect((await next({ token, response: '{"results":[]}' })).status).toBe(401);
  });

  it('are off when the server has no relay secret', async () => {
    await save(relayed());
    vi.stubEnv('RELAY_TOKEN_SECRET', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await start({ operation: 'generate', query: 'x' })).status).toBe(503);
    vi.stubEnv('RELAY_TOKEN_SECRET', 'r'.repeat(40));
  });

  it('are not used for a local service that needs a key', async () => {
    const { needsRelay } = await import('@/lib/relay-utils');
    const local = { provider: LLMProvider.OPENAI_COMPATIBLE, apiKey: null, selectedModel: 'm', baseUrl: 'http://localhost:1234', selfHosted: true };
    expect(needsRelay(local)).toBe(true);
    expect(needsRelay({ ...local, hasApiKey: true })).toBe(false);
    expect(needsRelay({ ...local, apiKey: 'typed' })).toBe(false);
  });
});

describe('keys saved by an earlier version', () => {
  const oldPreferences = () => ({ theme: 'dark', llmSettings: settings() });

  it('are moved out of the user record, once', async () => {
    const old = await createAccount(superuser, { preferences: oldPreferences() });
    const { migrateStoredKeys } = await import('@/lib/services/provider-keys');
    expect(await migrateStoredKeys(superuser)).toMatchObject({ migrated: 1, failed: [] });

    const preferences = await storedPreferences(old);
    expectNoKeys(preferences);
    expect(preferences.theme).toBe('dark');
    const resolved = await resolve(preferences.llmSettings, old);
    expect([resolved.apiKey, resolved.webResearch?.apiKey]).toEqual([LLM_KEY, WEB_KEY]);
    expect(await migrateStoredKeys(superuser)).toMatchObject({ migrated: 0, failed: [] });
  });

  it('are reported, not lost, when they cannot be encrypted', async () => {
    const old = await createAccount(superuser, { preferences: oldPreferences() });
    vi.stubEnv('PROVIDER_KEY_SECRET', '');
    const { migrateStoredKeys } = await import('@/lib/services/provider-keys');
    expect(await migrateStoredKeys(superuser)).toMatchObject({ migrated: 0, failed: [old.record.id] });
    expect((await storedPreferences(old)).llmSettings.apiKey).toBe(LLM_KEY);
  });

  it('are hidden from pages even before they are moved', async () => {
    const old = await createAccount(superuser, { preferences: oldPreferences() });
    signInAs(old);
    const { getServerAuth } = await import('@/lib/server-auth');
    const { getAuthCookie } = await import('@/lib/auth-cookies');
    const { PreferencesService } = await import('@/lib/services/preferences');
    const auth = await getServerAuth();
    expectNoKeys(auth.user);
    expectNoKeys(await getAuthCookie());
    expectNoKeys(await new PreferencesService(auth.pb).getPreferences());
    expect(auth.user!.preferences!.llmSettings!.hasApiKey).toBe(true);
  });
});
