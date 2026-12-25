import PocketBase from 'pocketbase';

// PocketBase URLs from environment variables
// - NEXT_PUBLIC_POCKETBASE_URL: Used by browser (client-side) - must be accessible from user's browser
// - POCKETBASE_URL: Used by server (SSR) - can use internal Docker network hostname
const getServerUrl = () => process.env.POCKETBASE_URL || process.env.NEXT_PUBLIC_POCKETBASE_URL || 'http://127.0.0.1:8090';
const getClientUrl = () => process.env.NEXT_PUBLIC_POCKETBASE_URL || 'http://127.0.0.1:8090';

/**
 * Creates a new PocketBase client instance.
 * Uses appropriate URL based on execution context (server vs client).
 */
export function createPocketBaseClient(): PocketBase {
  const url = typeof window === 'undefined' ? getServerUrl() : getClientUrl();
  return new PocketBase(url);
}

/**
 * Singleton PocketBase client for client-side usage.
 * Use this for browser-side operations where state persistence is desired.
 */
let browserClient: PocketBase | null = null;

export function getPocketBaseClient(): PocketBase {
  if (typeof window === 'undefined') {
    // Server-side: always create a new instance
    return createPocketBaseClient();
  }

  // Client-side: reuse the same instance
  if (!browserClient) {
    browserClient = createPocketBaseClient();
  }

  return browserClient;
}

/**
 * Creates a client with superuser rights, which bypass all access rules.
 * Decide who is asking (getVerifiedServerAuth) before using it for a caller.
 * Throws when the credentials are missing or refused.
 */
export async function createSuperuserClient(): Promise<PocketBase> {
  // Imported here because this file is also part of the browser bundle.
  const { getAdminCredentials } = await import('./server-secrets');
  const { email, password } = getAdminCredentials();
  const pb = createPocketBaseClient();
  await pb.collection('_superusers').authWithPassword(email, password);
  return pb;
}

/**
 * Like createSuperuserClient, but returns an unauthenticated client on failure,
 * for pages that can still show what is public.
 */
export async function createAdminClient(): Promise<PocketBase> {
  try {
    return await createSuperuserClient();
  } catch (error) {
    console.error('Failed to authenticate as admin:', error instanceof Error ? error.message : 'unknown error');
    return createPocketBaseClient();
  }
}

export default PocketBase;
