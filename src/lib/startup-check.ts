/**
 * Checks the secrets once when the server starts (server only).
 */
import { getAdminCredentials, getProviderKeySecret, getRelaySecret, SecretConfigError } from './server-secrets';

function problemWith(read: () => unknown): string | null {
  try {
    read();
    return null;
  } catch (error) {
    if (error instanceof SecretConfigError) return error.message;
    throw error;
  }
}

/** Stops the server when it has no usable admin credentials. */
export function checkSecrets(): void {
  const admin = problemWith(getAdminCredentials);
  if (admin) {
    console.error(`[Startup] ❌ ${admin}. CheckMate cannot start without its own admin credentials.`);
    process.exit(1);
  }

  const providerKeys = problemWith(getProviderKeySecret);
  if (providerKeys) console.warn(`[Startup] ⚠️  ${providerKeys}. AI and web research keys cannot be saved or used.`);

  const relay = problemWith(getRelaySecret);
  if (relay) console.warn(`[Startup] ⚠️  ${relay}. AI services on a local network are off.`);
}
