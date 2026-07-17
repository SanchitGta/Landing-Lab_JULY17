import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { createRun, updateRun, getLatestRunForProject, getRunsForProject } from './runs';
import type { Signal } from './signals';
import type { Variant } from './gemini';

const signals: Signal[] = [{ type: 'bounce_rate', message: 'Hero messaging may be weak', metricValue: 0.8 }];
const variants: Variant[] = [
  {
    rank: 1,
    approach: 'highest_confidence',
    headline: 'New Headline',
    subHeadline: 'New Sub',
    bodyCopy: 'New body copy.',
    ctaText: 'Get Started',
    socialProof: 'Loved by thousands',
    changeExplanation: 'Sharpened messaging.',
    impact: 'High',
    impactRationale: 'Addresses the weak hero signal.',
  },
];

describe('lib/runs', () => {
  let projectA: { id: string };
  let projectB: { id: string };

  beforeEach(async () => {
    await db.optimizationRun.deleteMany();
    await db.project.deleteMany();
    await db.user.deleteMany();
    const user = await db.user.create({
      data: { email: 'owner@example.com', passwordHash: await hashPassword('password123') },
    });
    projectA = await db.project.create({ data: { url: 'https://a.com', name: 'a', userId: user.id } });
    projectB = await db.project.create({ data: { url: 'https://b.com', name: 'b', userId: user.id } });
  });

  it('createRun creates a row with status pending and signals/variants both null', async () => {
    const run = await createRun(projectA.id);
    expect(run.status).toBe('pending');
    expect(run.signals).toBeNull();
    expect(run.variants).toBeNull();
  });

  it('updateRun serializes signals/variants to JSON and round-trips them back via deserialize', async () => {
    const run = await createRun(projectA.id);
    const updated = await updateRun(run.id, { status: 'complete', signals, variants, completedAt: new Date() });
    expect(updated.signals).toEqual(signals);
    expect(updated.variants).toEqual(variants);
    expect(updated.status).toBe('complete');
  });

  it('updateRun with only status leaves existing signals/variants untouched', async () => {
    const run = await createRun(projectA.id);
    await updateRun(run.id, { signals, variants });
    const afterStatusOnly = await updateRun(run.id, { status: 'in_progress' });
    expect(afterStatusOnly.signals).toEqual(signals);
    expect(afterStatusOnly.variants).toEqual(variants);
  });

  it('getLatestRunForProject returns the most recently created run for a project with several', async () => {
    await createRun(projectA.id);
    const second = await createRun(projectA.id);
    const latest = await getLatestRunForProject(projectA.id);
    expect(latest?.id).toBe(second.id);
  });

  it('getLatestRunForProject returns null for a project with none', async () => {
    const latest = await getLatestRunForProject(projectA.id);
    expect(latest).toBeNull();
  });

  it('getRunsForProject returns all runs for a project ordered newest-first, excluding other projects', async () => {
    const first = await createRun(projectA.id);
    const second = await createRun(projectA.id);
    await createRun(projectB.id);

    const runs = await getRunsForProject(projectA.id);
    expect(runs.map((r) => r.id)).toEqual([second.id, first.id]);
  });
});
