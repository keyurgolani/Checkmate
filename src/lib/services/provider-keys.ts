/**
 * Provider Keys Service (server only)
 *
 * AI and web research keys are stored encrypted in `providerSecrets`, which
 * only the superuser client can read. A key is bound to its owner, its
 * provider and the address it was saved for, and is only used with those.
 */
import type PocketBase from 'pocketbase';
import type { RecordModel } from 'pocketbase';
import { Collections, type LLMSettings, type UserPreferences, type WebResearchSettings } from '../pocketbase-types';
import { open, seal } from '../sealed-box';
import { getProviderKeySecret } from '../server-secrets';

const COLLECTION = Collections.PROVIDER_SECRETS;
const MIN_LENGTH_FOR_HINT = 12;

type Kind = 'llm' | 'webResearch';
type KeyHolder = LLMSettings | WebResearchSettings;

const normalizeUrl = (url: string | null | undefined) => (url ?? '').trim().replace(/\/+$/, '');

const lastFourOf = (key: string) => (key.length >= MIN_LENGTH_FOR_HINT ? key.slice(-4) : '');

const contextOf = (userId: string, kind: Kind, provider: string, baseUrl: string) =>
  JSON.stringify(['provider-key', userId, kind, provider, baseUrl]);

const isFor = (secret: RecordModel, holder: KeyHolder) =>
  secret.provider === holder.provider && secret.baseUrl === normalizeUrl(holder.baseUrl);

async function findSecrets(superuser: PocketBase, userId: string): Promise<Partial<Record<Kind, RecordModel>>> {
  const records = await superuser.collection(COLLECTION).getFullList({
    filter: superuser.filter('user = {:userId}', { userId }),
    requestKey: null,
  });
  return Object.fromEntries(records.map((record) => [record.kind, record]));
}

function openKey(secret: RecordModel | undefined, holder: KeyHolder, userId: string, kind: Kind): string | null {
  if (!secret || !isFor(secret, holder)) return null;
  try {
    return open(secret.ciphertext, getProviderKeySecret(), contextOf(userId, kind, secret.provider, secret.baseUrl));
  } catch (error) {
    console.warn(`[Provider Keys] A saved key could not be opened: ${error instanceof Error ? error.message : 'unknown error'}`);
    return null;
  }
}

/** Adds the user's saved keys to `settings`. Keys already in `settings` are ignored. */
export async function resolveLLMSettings(
  superuser: PocketBase,
  userId: string,
  settings: LLMSettings
): Promise<LLMSettings> {
  const secrets = await findSecrets(superuser, userId);
  const { webResearch } = settings;
  return {
    ...settings,
    apiKey: openKey(secrets.llm, settings, userId, 'llm'),
    webResearch: webResearch && {
      ...webResearch,
      apiKey: openKey(secrets.webResearch, webResearch, userId, 'webResearch'),
    },
  };
}

interface KeyChange {
  /** Runs the database change; absent when nothing changes. */
  apply?: () => Promise<unknown>;
  hasApiKey: boolean;
  apiKeyLastFour: string | null;
}

function planKeyChange(
  superuser: PocketBase,
  userId: string,
  kind: Kind,
  holder: KeyHolder | null | undefined,
  previous: KeyHolder | null | undefined,
  secret: RecordModel | undefined
): KeyChange {
  const secrets = superuser.collection(COLLECTION);
  const none: KeyChange = {
    apply: secret && (() => secrets.delete(secret.id)),
    hasApiKey: false,
    apiKeyLastFour: null,
  };
  if (!holder?.provider || holder.provider === 'ollama' || holder.removeApiKey) return none;

  const { provider } = holder;
  const baseUrl = normalizeUrl(holder.baseUrl);
  // A key an earlier version left in the preferences counts as saved.
  const unmoved = previous?.apiKey && previous.provider === provider && normalizeUrl(previous.baseUrl) === baseUrl
    ? previous.apiKey
    : null;
  const key = holder.apiKey?.trim() || unmoved;

  if (key) {
    const apiKeyLastFour = lastFourOf(key);
    const data = {
      user: userId, kind, provider, baseUrl, lastFour: apiKeyLastFour,
      ciphertext: seal(key, getProviderKeySecret(), contextOf(userId, kind, provider, baseUrl)),
    };
    return {
      apply: () => (secret ? secrets.update(secret.id, data) : secrets.create(data)),
      hasApiKey: true,
      apiKeyLastFour,
    };
  }
  if (secret && isFor(secret, holder)) return { hasApiKey: true, apiKeyLastFour: secret.lastFour || null };
  return none;
}

/**
 * Saves, keeps or removes the keys in `settings` and returns the settings to
 * store in the user record, without keys. Throws before changing anything
 * when a key cannot be encrypted.
 */
export async function saveProviderKeys(
  superuser: PocketBase,
  userId: string,
  settings: LLMSettings,
  previous?: LLMSettings
): Promise<LLMSettings> {
  const secrets = await findSecrets(superuser, userId);
  const llm = planKeyChange(superuser, userId, 'llm', settings, previous, secrets.llm);
  const web = planKeyChange(superuser, userId, 'webResearch', settings.webResearch, previous?.webResearch, secrets.webResearch);
  await llm.apply?.();
  await web.apply?.();

  const withoutKey = <T extends KeyHolder>(holder: T, change: KeyChange): T => {
    const stored = { ...holder, apiKey: null, hasApiKey: change.hasApiKey, apiKeyLastFour: change.apiKeyLastFour };
    delete stored.removeApiKey;
    return stored;
  };
  return {
    ...withoutKey(settings, llm),
    webResearch: settings.webResearch ? withoutKey(settings.webResearch, web) : null,
  };
}

/**
 * Moves keys that earlier versions stored in user preferences. Users whose
 * keys cannot be moved are left unchanged and returned in `failed`.
 */
export async function migrateStoredKeys(superuser: PocketBase): Promise<{ migrated: number; failed: string[] }> {
  const users = await superuser.collection('users').getFullList({ fields: 'id,preferences', requestKey: null });
  const failed: string[] = [];
  let migrated = 0;

  for (const user of users) {
    const preferences = user.preferences as UserPreferences | null;
    const settings = preferences?.llmSettings;
    if (!settings || !(settings.apiKey || settings.webResearch?.apiKey)) continue;
    try {
      const llmSettings = await saveProviderKeys(superuser, user.id, settings);
      await superuser.collection('users').update(user.id, { preferences: { ...preferences, llmSettings } });
      migrated++;
    } catch {
      failed.push(user.id);
    }
  }
  return { migrated, failed };
}
