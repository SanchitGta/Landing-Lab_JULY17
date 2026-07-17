import { describe, it, expect, afterEach } from 'vitest';
import { SignJWT } from 'jose';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  getSecretKey,
} from './auth';

describe('password hashing', () => {
  it('hashes and verifies a matching password', async () => {
    const hash = await hashPassword('correct-horse-battery-staple');
    expect(hash).not.toBe('correct-horse-battery-staple');
    await expect(verifyPassword('correct-horse-battery-staple', hash)).resolves.toBe(true);
  });

  it('rejects a non-matching password', async () => {
    const hash = await hashPassword('correct-horse-battery-staple');
    await expect(verifyPassword('wrong-password', hash)).resolves.toBe(false);
  });
});

describe('session tokens', () => {
  it('signs and verifies a round trip', async () => {
    const token = await signSessionToken('user-1', 'user@example.com');
    const session = await verifySessionToken(token);
    expect(session).toEqual({ userId: 'user-1', email: 'user@example.com' });
  });

  it('returns null for a malformed token', async () => {
    await expect(verifySessionToken('not-a-real-token')).resolves.toBeNull();
  });

  it('returns null for an expired token', async () => {
    const token = await new SignJWT({ email: 'user@example.com' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(getSecretKey());
    await expect(verifySessionToken(token)).resolves.toBeNull();
  });

  it('returns null for a token signed with the wrong secret', async () => {
    const wrongKey = new TextEncoder().encode('a-completely-different-secret-key');
    const token = await new SignJWT({ email: 'user@example.com' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuedAt()
      .setExpirationTime('7d')
      .sign(wrongKey);
    await expect(verifySessionToken(token)).resolves.toBeNull();
  });
});

describe('getSecretKey', () => {
  const original = process.env.SESSION_SECRET;

  afterEach(() => {
    process.env.SESSION_SECRET = original;
  });

  it('throws when SESSION_SECRET is unset', () => {
    delete process.env.SESSION_SECRET;
    expect(() => getSecretKey()).toThrow();
  });
});
