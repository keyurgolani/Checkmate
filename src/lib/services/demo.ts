/**
 * Demo Account Service (server only)
 *
 * The demo account exists only when DEMO_USER_EMAIL and DEMO_USER_PASSWORD are
 * both set. Its data is wiped when the demo user signs out.
 */
import type PocketBase from 'pocketbase';
import { ClientResponseError } from 'pocketbase';
import { Collections, type User } from '../pocketbase-types';
import { getDemoCredentials, SecretConfigError, type Credentials } from '../server-secrets';
import { getDefaultPreferences } from './preferences';

/** Children first, so that nothing blocks the deletion of its parent. */
const OWNED_DATA = [
  [Collections.RUNS, 'user'],
  [Collections.COLLABORATORS, 'user'],
  [Collections.NOTIFICATIONS, 'user'],
  [Collections.ACTIVITY_LOG, 'user'],
  [Collections.PROVIDER_SECRETS, 'user'],
  [Collections.TEMPLATES, 'owner'],
  [Collections.WORKSPACES, 'owner'],
] as const;

/** Demo credentials, or null when this deployment has no usable demo account. */
export function getDemoAccount(): Credentials | null {
  try {
    return getDemoCredentials();
  } catch (error) {
    if (!(error instanceof SecretConfigError)) throw error;
    console.warn(`[Demo] The demo account is off: ${error.message}`);
    return null;
  }
}

/** `user` must come from getVerifiedServerAuth(). */
export function isDemoUser(user: User | null): user is User {
  const demo = getDemoAccount();
  return Boolean(user && demo && user.email === demo.email);
}

/** Deletes everything the account owns. Throws when something is left over. */
export async function resetDemoUserData(superuser: PocketBase, userId: string): Promise<void> {
  let failures = 0;

  for (const [collection, field] of OWNED_DATA) {
    const records = await superuser.collection(collection).getFullList({
      filter: superuser.filter(`${field} = {:userId}`, { userId }),
      fields: 'id',
      requestKey: null,
    });
    for (const { id } of records) {
      try {
        await superuser.collection(collection).delete(id, { requestKey: null });
      } catch (error) {
        // 404: already gone, for example through another reset.
        if (!(error instanceof ClientResponseError && error.status === 404)) failures++;
      }
    }
  }

  await superuser.collection('users').update(userId, {
    displayName: 'Demo User',
    preferences: getDefaultPreferences(),
  }, { requestKey: null });

  if (failures > 0) throw new Error(`${failures} demo records could not be deleted`);
}
