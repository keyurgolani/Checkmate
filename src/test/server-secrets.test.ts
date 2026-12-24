/**
 * Deployment secrets must come from the deployment, never from the repository.
 */
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RETIRED_DEFAULT_DIGESTS,
  getAdminCredentials,
  getDemoCredentials,
  getProviderKeySecret,
  getRelaySecret,
} from '@/lib/server-secrets';
import { open, seal } from '@/lib/sealed-box';

const ROOT = path.resolve(__dirname, '../..');
const LONG = 'x'.repeat(32);

afterEach(() => vi.unstubAllEnvs());

describe('deployment secrets', () => {
  it.each([
    ['PB_ADMIN_PASSWORD', getAdminCredentials],
    ['RELAY_TOKEN_SECRET', getRelaySecret],
    ['PROVIDER_KEY_SECRET', getProviderKeySecret],
  ])('refuses to continue without %s', (name, read) => {
    vi.stubEnv('PB_ADMIN_EMAIL', 'root@example.com');
    vi.stubEnv(name, '');
    expect(read).toThrow(name);
  });

  it('refuses short signing and encryption secrets', () => {
    vi.stubEnv('RELAY_TOKEN_SECRET', 'short');
    vi.stubEnv('PROVIDER_KEY_SECRET', 'short');
    expect(getRelaySecret).toThrow('32');
    expect(getProviderKeySecret).toThrow('32');
  });

  it('refuses a value that was once published as a default', () => {
    const published = 'published-once-'.padEnd(40, 'x');
    RETIRED_DEFAULT_DIGESTS.add(createHash('sha256').update(published).digest('hex'));
    vi.stubEnv('PB_ADMIN_EMAIL', 'root@example.com');
    vi.stubEnv('PB_ADMIN_PASSWORD', published);
    vi.stubEnv('RELAY_TOKEN_SECRET', published);
    expect(getAdminCredentials).toThrow('PB_ADMIN_PASSWORD');
    expect(getRelaySecret).toThrow('RELAY_TOKEN_SECRET');
  });

  it('never puts the rejected value in the error', () => {
    vi.stubEnv('RELAY_TOKEN_SECRET', 'my-short-value');
    expect(getRelaySecret).not.toThrow('my-short-value');
  });

  it('returns values set by the operator', () => {
    vi.stubEnv('PB_ADMIN_EMAIL', 'root@example.com');
    vi.stubEnv('PB_ADMIN_PASSWORD', 'a-private-password');
    vi.stubEnv('RELAY_TOKEN_SECRET', LONG);
    expect(getAdminCredentials()).toEqual({ email: 'root@example.com', password: 'a-private-password' });
    expect(getRelaySecret()).toBe(LONG);
  });

  it('keeps the demo account off unless it is fully configured', () => {
    vi.stubEnv('DEMO_USER_EMAIL', 'demo@example.com');
    vi.stubEnv('DEMO_USER_PASSWORD', '');
    expect(getDemoCredentials()).toBeNull();
    vi.stubEnv('DEMO_USER_PASSWORD', 'demo-password');
    expect(getDemoCredentials()).toEqual({ email: 'demo@example.com', password: 'demo-password' });
  });
});

describe('repository contents', () => {
  it('contains no published default secret', () => {
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((file) => file && fs.existsSync(path.join(ROOT, file)) && !/\.(png|ico|svg)$|package-lock\.json$/.test(file));
    expect(files.length).toBeGreaterThan(100);
    const hits: string[] = [];
    for (const file of files) {
      const words = new Set(fs.readFileSync(path.join(ROOT, file), 'utf8').split(/[\s'"`=,;:(){}<>|]+/));
      for (const word of words) {
        for (const candidate of [word, word.replace(/^-+/, '')]) {
          if (RETIRED_DEFAULT_DIGESTS.has(createHash('sha256').update(candidate).digest('hex'))) hits.push(file);
        }
      }
    }
    expect([...new Set(hits)]).toEqual([]);
  });

  it('leaves every secret in the example environment file empty', () => {
    const lines = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8').split('\n');
    const secrets = lines.filter((line) => /^[A-Z_]*(PASSWORD|SECRET|TOKEN)=/.test(line));
    expect(secrets.map((line) => line.split('=')[0]).sort()).toEqual([
      'CLOUDFLARE_TUNNEL_TOKEN', 'DEMO_USER_PASSWORD', 'PB_ADMIN_PASSWORD', 'PROVIDER_KEY_SECRET', 'RELAY_TOKEN_SECRET',
    ]);
    expect(secrets.filter((line) => !line.endsWith('='))).toEqual([]);
  });
});

describe('sealed values', () => {
  it('round-trip with the same secret and context', () => {
    expect(open(seal('hello', LONG, 'a'), LONG, 'a')).toBe('hello');
  });

  it('do not contain the plain text', () => {
    const sealed = seal('hello-world', LONG, 'a');
    expect(sealed).not.toContain('hello-world');
    expect(Buffer.from(sealed.split('.')[1]!, 'base64url').toString('latin1')).not.toContain('hello-world');
  });

  it('cannot be opened with another secret, another context or after a change', () => {
    const sealed = seal('hello', LONG, 'a');
    expect(() => open(sealed, 'y'.repeat(32), 'a')).toThrow();
    expect(() => open(sealed, LONG, 'b')).toThrow();
    const body = Buffer.from(sealed.split('.')[1]!, 'base64url');
    body[body.length - 1]! ^= 1;
    expect(() => open(`v1.${body.toString('base64url')}`, LONG, 'a')).toThrow();
  });
});
