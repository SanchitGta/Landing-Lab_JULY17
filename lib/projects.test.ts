import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { deriveProjectName, listProjectsForUser, getProjectForUser } from './projects';

describe('deriveProjectName', () => {
  it('strips a leading www.', () => {
    expect(deriveProjectName('https://www.example.com')).toBe('example.com');
  });

  it('leaves a bare domain unchanged', () => {
    expect(deriveProjectName('https://example.com')).toBe('example.com');
  });

  it('drops the port from a host:port URL', () => {
    expect(deriveProjectName('http://localhost:3000')).toBe('localhost');
  });

  it('ignores path, query, and hash', () => {
    expect(deriveProjectName('https://example.com/a/b?x=1#frag')).toBe('example.com');
  });
});

describe('listProjectsForUser / getProjectForUser', () => {
  let userA: { id: string };
  let userB: { id: string };

  beforeEach(async () => {
    await db.project.deleteMany();
    await db.user.deleteMany();
    userA = await db.user.create({
      data: { email: 'a@example.com', passwordHash: await hashPassword('password123') },
    });
    userB = await db.user.create({
      data: { email: 'b@example.com', passwordHash: await hashPassword('password123') },
    });
  });

  it('returns only the requested user\'s projects, ordered newest-first', async () => {
    const first = await db.project.create({
      data: { url: 'https://a1.com', name: 'a1', userId: userA.id },
    });
    const second = await db.project.create({
      data: { url: 'https://a2.com', name: 'a2', userId: userA.id },
    });
    await db.project.create({ data: { url: 'https://b1.com', name: 'b1', userId: userB.id } });

    const result = await listProjectsForUser(userA.id);
    expect(result.map((p) => p.id)).toEqual([second.id, first.id]);
  });

  it('returns the project for its owner', async () => {
    const project = await db.project.create({
      data: { url: 'https://a1.com', name: 'a1', userId: userA.id },
    });
    const result = await getProjectForUser(project.id, userA.id);
    expect(result?.id).toBe(project.id);
  });

  it('returns null for a project owned by a different user', async () => {
    const project = await db.project.create({
      data: { url: 'https://a1.com', name: 'a1', userId: userA.id },
    });
    const result = await getProjectForUser(project.id, userB.id);
    expect(result).toBeNull();
  });

  it('returns null for a nonexistent project id', async () => {
    const result = await getProjectForUser('nonexistent-id', userA.id);
    expect(result).toBeNull();
  });
});
