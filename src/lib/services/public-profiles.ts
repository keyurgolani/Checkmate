/**
 * Public Profiles (server only)
 *
 * Account records are readable only by their owner. Pages that show who wrote
 * or shares something get these few fields instead of the record.
 */
import type PocketBase from 'pocketbase';
import type { User } from '../pocketbase-types';

export interface PublicProfile {
  id: string;
  displayName: string | null;
  avatarUrl: string | null;
  /** Empty unless the person made it visible. */
  email: string;
}

/** Profiles by user id. Unknown ids are missing from the result. */
export async function getPublicProfiles(superuser: PocketBase, userIds: string[]): Promise<Map<string, PublicProfile>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const profiles = new Map<string, PublicProfile>();

  // In chunks, because the ids travel in the URL.
  for (let i = 0; i < ids.length; i += 50) {
    const users = await superuser.collection('users').getFullList<User>({
      filter: ids.slice(i, i + 50).map((id) => superuser.filter('id = {:id}', { id })).join(' || '),
      fields: 'id,displayName,avatarUrl,email,emailVisibility',
      requestKey: null,
    });
    for (const user of users) {
      profiles.set(user.id, {
        id: user.id,
        displayName: user.displayName || null,
        avatarUrl: user.avatarUrl || null,
        email: user.emailVisibility ? user.email : '',
      });
    }
  }
  return profiles;
}
