import { describe, it, expect, beforeEach } from 'vitest';
import { POST } from './route';
import { db } from '@/lib/db';

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as Parameters<typeof POST>[0];
}

describe('POST /api/auth/signup', () => {
  beforeEach(async () => {
    await db.user.deleteMany();
  });

  it('creates a new account, hashes the password, and sets a session cookie', async () => {
    const res = await POST(makeRequest({ email: 'new@example.com', password: 'password123' }));
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.user.email).toBe('new@example.com');
    expect(res.headers.get('set-cookie')).toContain('landinglab_session=');

    const user = await db.user.findUnique({ where: { email: 'new@example.com' } });
    expect(user).not.toBeNull();
    expect(user?.passwordHash).not.toBe('password123');
  });

  it('rejects a duplicate email with 409', async () => {
    await POST(makeRequest({ email: 'dup@example.com', password: 'password123' }));
    const res = await POST(makeRequest({ email: 'dup@example.com', password: 'password123' }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('An account with this email already exists.');
  });

  it('treats emails as case-insensitively unique', async () => {
    await POST(makeRequest({ email: 'user@x.com', password: 'password123' }));
    const res = await POST(makeRequest({ email: 'User@x.com', password: 'password123' }));
    expect(res.status).toBe(409);
  });

  it('rejects an invalid email format with 400', async () => {
    const res = await POST(makeRequest({ email: 'not-an-email', password: 'password123' }));
    expect(res.status).toBe(400);
  });

  it('rejects a password under 8 characters with 400', async () => {
    const res = await POST(makeRequest({ email: 'short@example.com', password: 'short' }));
    expect(res.status).toBe(400);
  });
});
