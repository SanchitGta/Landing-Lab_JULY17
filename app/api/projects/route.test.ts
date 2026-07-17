import { describe, it, expect, beforeEach } from 'vitest';
import { POST } from './route';
import { db } from '@/lib/db';
import { hashPassword, signSessionToken, buildSessionCookie } from '@/lib/auth';
import { deriveProjectName } from '@/lib/projects';

async function createSessionUser(email: string) {
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword('password123') },
  });
  const token = await signSessionToken(user.id, user.email);
  const cookie = buildSessionCookie(token);
  return { user, cookieHeader: `${cookie.name}=${cookie.value}` };
}

function makeRequest(body: unknown, cookieHeader?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cookieHeader) headers.Cookie = cookieHeader;
  return new Request('http://localhost/api/projects', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  }) as Parameters<typeof POST>[0];
}

describe('POST /api/projects', () => {
  beforeEach(async () => {
    await db.project.deleteMany();
    await db.user.deleteMany();
  });

  it('creates a project with a valid URL and explicit name', async () => {
    const { user, cookieHeader } = await createSessionUser('owner@example.com');
    const res = await POST(makeRequest({ url: 'https://example.com', name: 'My Project' }, cookieHeader));
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.project.name).toBe('My Project');

    const stored = await db.project.findUnique({ where: { id: body.project.id } });
    expect(stored?.userId).toBe(user.id);
  });

  it('defaults the name to the derived domain when name is omitted', async () => {
    const { cookieHeader } = await createSessionUser('owner2@example.com');
    const res = await POST(makeRequest({ url: 'https://www.example.com/page' }, cookieHeader));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.project.name).toBe(deriveProjectName('https://www.example.com/page'));
  });

  it('falls back to the derived name when name is an empty/whitespace-only string', async () => {
    const { cookieHeader } = await createSessionUser('owner3@example.com');
    const res = await POST(makeRequest({ url: 'https://example.com', name: '   ' }, cookieHeader));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.project.name).toBe(deriveProjectName('https://example.com'));
  });

  it('rejects a URL missing an http/https scheme with 400', async () => {
    const { cookieHeader } = await createSessionUser('owner4@example.com');
    const res = await POST(makeRequest({ url: 'example.com' }, cookieHeader));
    expect(res.status).toBe(400);
  });

  it('rejects a non-http(s) scheme with 400', async () => {
    const { cookieHeader } = await createSessionUser('owner5@example.com');
    const res = await POST(makeRequest({ url: 'javascript:alert(1)' }, cookieHeader));
    expect(res.status).toBe(400);
  });

  it('rejects a malformed URL string with 400', async () => {
    const { cookieHeader } = await createSessionUser('owner6@example.com');
    const res = await POST(makeRequest({ url: 'not a url at all' }, cookieHeader));
    expect(res.status).toBe(400);
  });

  it('rejects a missing url field with 400', async () => {
    const { cookieHeader } = await createSessionUser('owner7@example.com');
    const res = await POST(makeRequest({}, cookieHeader));
    expect(res.status).toBe(400);
  });

  it('rejects a request with no session cookie with 401', async () => {
    const res = await POST(makeRequest({ url: 'https://example.com' }));
    expect(res.status).toBe(401);
  });
});
