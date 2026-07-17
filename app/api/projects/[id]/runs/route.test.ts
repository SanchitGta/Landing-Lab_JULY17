import { describe, it, expect, beforeEach, vi } from 'vitest';
import { db } from '@/lib/db';
import { hashPassword, signSessionToken, buildSessionCookie } from '@/lib/auth';
import { saveAnalyticsUpload } from '@/lib/analytics';
import { PageFetchError } from '@/lib/pageFetcher';
import { GeminiGenerationError } from '@/lib/gemini';

vi.mock('@/lib/pageFetcher', async () => {
  const actual = await vi.importActual<typeof import('@/lib/pageFetcher')>('@/lib/pageFetcher');
  return { ...actual, fetchPageCopy: vi.fn() };
});
vi.mock('@/lib/gemini', async () => {
  const actual = await vi.importActual<typeof import('@/lib/gemini')>('@/lib/gemini');
  return { ...actual, generateVariants: vi.fn() };
});

import { POST } from './route';
import { fetchPageCopy } from '@/lib/pageFetcher';
import { generateVariants } from '@/lib/gemini';

const samplePageCopy = {
  headline: 'Headline',
  subHeadline: 'Sub',
  bodyCopy: 'Body copy here.',
  ctaText: 'Sign Up',
  socialProof: 'Trusted',
};

const sampleVariants = [
  {
    rank: 1 as const,
    approach: 'highest_confidence' as const,
    headline: 'New Headline',
    subHeadline: 'New Sub',
    bodyCopy: 'New body.',
    ctaText: 'Get Started',
    socialProof: 'Loved by many',
    changeExplanation: 'Sharpened messaging.',
    impact: 'High' as const,
    impactRationale: 'Addresses weak hero signal.',
  },
];

async function createSessionUser(email: string) {
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword('password123') },
  });
  const token = await signSessionToken(user.id, user.email);
  const cookie = buildSessionCookie(token);
  return { user, cookieHeader: `${cookie.name}=${cookie.value}` };
}

function makeRequest(projectId: string, cookieHeader?: string) {
  const headers: Record<string, string> = {};
  if (cookieHeader) headers.Cookie = cookieHeader;
  return new Request(`http://localhost/api/projects/${projectId}/runs`, {
    method: 'POST',
    headers,
  }) as Parameters<typeof POST>[0];
}

function callPost(projectId: string, cookieHeader?: string) {
  return POST(makeRequest(projectId, cookieHeader), { params: Promise.resolve({ id: projectId }) });
}

describe('POST /api/projects/[id]/runs', () => {
  let userId: string;
  let cookieHeader: string;
  let projectId: string;

  beforeEach(async () => {
    vi.mocked(fetchPageCopy).mockReset();
    vi.mocked(generateVariants).mockReset();
    await db.optimizationRun.deleteMany();
    await db.analyticsUpload.deleteMany();
    await db.project.deleteMany();
    await db.user.deleteMany();
    const session = await createSessionUser('owner@example.com');
    userId = session.user.id;
    cookieHeader = session.cookieHeader;
    const project = await db.project.create({ data: { url: 'https://a.com', name: 'a', userId } });
    projectId = project.id;
    await saveAnalyticsUpload(projectId, {
      filename: 'export.csv',
      format: 'csv',
      pages: [{ pagePath: '/home', sessions: 100, bounceRate: 0.9, avgSessionDuration: 10, conversions: 0 }],
      events: [],
    });
  });

  it('full success path: 200, run complete, signals and variants populated', async () => {
    vi.mocked(fetchPageCopy).mockResolvedValue(samplePageCopy);
    vi.mocked(generateVariants).mockResolvedValue(sampleVariants);

    const res = await callPost(projectId, cookieHeader);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.run.status).toBe('complete');
    expect(body.run.signals).not.toBeNull();
    expect(body.run.variants).toEqual(sampleVariants);

    const row = await db.optimizationRun.findUnique({ where: { id: body.run.id } });
    expect(row?.status).toBe('complete');
  });

  it('fetchPageCopy rejects with PageFetchError -> failed, reason set, signals null, variants null', async () => {
    vi.mocked(fetchPageCopy).mockRejectedValue(new PageFetchError('Could not reach the landing page URL.'));

    const res = await callPost(projectId, cookieHeader);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.run.status).toBe('failed');
    expect(body.run.failureReason).toBe('Could not reach the landing page URL.');
    expect(body.run.signals).toBeNull();
    expect(body.run.variants).toBeNull();
  });

  it('generateVariants rejects with GeminiGenerationError -> failed, reason set, signals populated (partial progress)', async () => {
    vi.mocked(fetchPageCopy).mockResolvedValue(samplePageCopy);
    vi.mocked(generateVariants).mockRejectedValue(new GeminiGenerationError('AI variant generation returned invalid output after a retry.'));

    const res = await callPost(projectId, cookieHeader);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.run.status).toBe('failed');
    expect(body.run.failureReason).toBe('AI variant generation returned invalid output after a retry.');
    expect(body.run.signals).not.toBeNull();
    expect(body.run.variants).toBeNull();
  });

  it('returns 400 and creates no run when no analytics uploaded', async () => {
    const noUploadProject = await db.project.create({ data: { url: 'https://c.com', name: 'c', userId } });
    const res = await callPost(noUploadProject.id, cookieHeader);
    expect(res.status).toBe(400);

    const runs = await db.optimizationRun.findMany({ where: { projectId: noUploadProject.id } });
    expect(runs).toHaveLength(0);
  });

  it('returns 401 with no session cookie', async () => {
    const res = await callPost(projectId);
    expect(res.status).toBe(401);
  });

  it('returns 404 for a project owned by a different user', async () => {
    const other = await createSessionUser('other@example.com');
    const res = await callPost(projectId, other.cookieHeader);
    expect(res.status).toBe(404);
  });

  it('returns 404 for a nonexistent project id', async () => {
    const res = await callPost('nonexistent-id', cookieHeader);
    expect(res.status).toBe(404);
  });
});
