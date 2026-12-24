/**
 * Authenticated encryption (AES-256-GCM) for small values.
 *
 * `context` is bound to the result: a value sealed for one purpose or owner
 * cannot be opened as another.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';

const VERSION = 'v1';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, '', 'checkmate sealed-box v1', 32));
}

export function seal(plainText: string, secret: string, context: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`;
}

export function open(sealed: string, secret: string, context: string): string {
  const [version, data, ...rest] = sealed.split('.');
  if (version !== VERSION || !data || rest.length > 0) throw new Error('Invalid sealed value format');
  const bytes = Buffer.from(data, 'base64url');
  if (bytes.length < IV_LENGTH + TAG_LENGTH) throw new Error('Invalid sealed value format');
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret), bytes.subarray(0, IV_LENGTH), { authTagLength: TAG_LENGTH });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(bytes.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
  try {
    return Buffer.concat([decipher.update(bytes.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Invalid sealed value');
  }
}
