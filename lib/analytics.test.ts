import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { saveAnalyticsUpload, getAnalyticsUploadForProject } from './analytics';
import type { PageMetric, EventMetric } from './analyticsParser';

const pages: PageMetric[] = [
  { pagePath: '/home', sessions: 100, bounceRate: 0.5, avgSessionDuration: 30, conversions: 5 },
];
const events: EventMetric[] = [{ eventName: 'cta_click', eventCount: 3 }];

describe('saveAnalyticsUpload / getAnalyticsUploadForProject', () => {
  let projectA: { id: string };
  let projectB: { id: string };

  beforeEach(async () => {
    await db.analyticsUpload.deleteMany();
    await db.project.deleteMany();
    await db.user.deleteMany();
    const user = await db.user.create({
      data: { email: 'owner@example.com', passwordHash: await hashPassword('password123') },
    });
    projectA = await db.project.create({ data: { url: 'https://a.com', name: 'a', userId: user.id } });
    projectB = await db.project.create({ data: { url: 'https://b.com', name: 'b', userId: user.id } });
  });

  it('creates a new row when none exists, and round-trips pages/events', async () => {
    await saveAnalyticsUpload(projectA.id, { filename: 'export.csv', format: 'csv', pages, events });
    const result = await getAnalyticsUploadForProject(projectA.id);
    expect(result?.filename).toBe('export.csv');
    expect(result?.format).toBe('csv');
    expect(result?.pages).toEqual(pages);
    expect(result?.events).toEqual(events);
  });

  it('results in exactly one row when called twice for the same project, using the second call\'s content', async () => {
    const first = await saveAnalyticsUpload(projectA.id, { filename: 'first.csv', format: 'csv', pages, events });
    const secondPages: PageMetric[] = [
      { pagePath: '/pricing', sessions: 50, bounceRate: 0.2, avgSessionDuration: 45, conversions: 2 },
    ];
    const second = await saveAnalyticsUpload(projectA.id, {
      filename: 'second.json',
      format: 'json',
      pages: secondPages,
      events: [],
    });

    const rows = await db.analyticsUpload.findMany({ where: { projectId: projectA.id } });
    expect(rows).toHaveLength(1);

    const result = await getAnalyticsUploadForProject(projectA.id);
    expect(result?.filename).toBe('second.json');
    expect(result?.pages).toEqual(secondPages);
    expect(second.uploadedAt.getTime()).toBeGreaterThanOrEqual(first.uploadedAt.getTime());
  });

  it('returns null for a project with no upload yet', async () => {
    const result = await getAnalyticsUploadForProject(projectA.id);
    expect(result).toBeNull();
  });

  it('isolates uploads between different projects', async () => {
    await saveAnalyticsUpload(projectA.id, { filename: 'a.csv', format: 'csv', pages, events });
    const resultB = await getAnalyticsUploadForProject(projectB.id);
    expect(resultB).toBeNull();
  });
});
