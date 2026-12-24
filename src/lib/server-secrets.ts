/**
 * Secrets the server needs from its environment.
 *
 * There are no fallbacks. A missing, short or once-published value throws, and
 * the message names the variable but never contains its value.
 */
import { createHash } from 'crypto';

const MIN_KEY_LENGTH = 32;

/**
 * SHA-256 digests of defaults that earlier versions shipped. They are public,
 * so a deployment that still uses one of them is treated as not configured.
 */
export const RETIRED_DEFAULT_DIGESTS = new Set([
  'dbea884e6adcb2de51dc48d327630336fdc386561a3787199ce7754efc5aef47',
  '63976e090b1781a192362ca1ae28698f997bbde94cd5fc31190b9c0d2984f735',
  '40c287c29943e8dd3e5f58b142feb513f932ffd3e02aa4a98e17a66f016ffcbd',
  'a4dd5658ec0219465b705ea7c7435d9786a3c66d4f448cabd7488dabceafb699',
  '83fcd3f7129b081faeb043dc07262e63fea599da4be6869a7a1780f7084a15b4',
]);

export class SecretConfigError extends Error {
  constructor(name: string, problem: string) {
    super(`${name} ${problem}`);
    this.name = 'SecretConfigError';
  }
}

function readSecret(name: string, minLength = 1): string {
  const value = process.env[name];
  if (!value) throw new SecretConfigError(name, 'is not set');
  if (RETIRED_DEFAULT_DIGESTS.has(createHash('sha256').update(value).digest('hex'))) {
    throw new SecretConfigError(name, 'is a published default and must be changed');
  }
  if (value.length < minLength) {
    throw new SecretConfigError(name, `must have at least ${minLength} characters`);
  }
  return value;
}

export interface Credentials {
  email: string;
  password: string;
}

export function getAdminCredentials(): Credentials {
  return { email: readSecret('PB_ADMIN_EMAIL'), password: readSecret('PB_ADMIN_PASSWORD') };
}

/** The demo account is optional: null means this deployment has none. */
export function getDemoCredentials(): Credentials | null {
  if (!process.env.DEMO_USER_EMAIL || !process.env.DEMO_USER_PASSWORD) return null;
  return { email: readSecret('DEMO_USER_EMAIL'), password: readSecret('DEMO_USER_PASSWORD') };
}

/** Protects the state of AI requests that pass through the browser. */
export function getRelaySecret(): string {
  return readSecret('RELAY_TOKEN_SECRET', MIN_KEY_LENGTH);
}

/** Encrypts the AI and web research keys that users save. */
export function getProviderKeySecret(): string {
  return readSecret('PROVIDER_KEY_SECRET', MIN_KEY_LENGTH);
}
