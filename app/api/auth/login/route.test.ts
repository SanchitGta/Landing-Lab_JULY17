import { describe, it, expect, beforeEach } from 'vitest';
import { POST } from './route';
import { db } from '@/lib/db';
import { hashPassword } from '@/lib/auth';

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as Parameters<typeof POST>[0];
}

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await db.user.deleteMany();
    await db.user.create({
      data: {
        email: 'existing@example.com',
        passwordHash: await hashPassword('correct-password'),
      },
    });
  });

  it('logs in with correct credentials and sets a session cookie', async () => {
    const res = await POST(makeRequest({ email: 'existing@example.com', password: 'correct-password' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.email).toBe('existing@example.com');
    expect(res.headers.get('set-cookie')).toContain('landinglab_session=');
  });

  it('rejects a wrong password with a generic 401', async () => {
    const res = await POST(makeRequest({ email: 'existing@example.com', password: 'wrong-password' }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('Invalid email or password.');
  });

  it('rejects a nonexistent email with the identical generic 401', async () => {
    const res = await POST(makeRequest({ email: 'nobody@example.com', password: 'whatever1' }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('Invalid email or password.');
  });

  it('rejects missing fields with 400', async () => {
    const res = await POST(makeRequest({ email: 'existing@example.com' }));
    expect(res.status).toBe(400);
  });
});
