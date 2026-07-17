import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { getProjectForUser } from '@/lib/projects';
import { getAnalyticsUploadForProject } from '@/lib/analytics';
import { createRun, updateRun, type StoredRun } from '@/lib/runs';
import { fetchPageCopy, PageFetchError } from '@/lib/pageFetcher';
import { computeSignalMetrics, detectSignals, type Signal } from '@/lib/signals';
import { generateVariants, GeminiGenerationError } from '@/lib/gemini';

function serializeRun(run: StoredRun) {
  return {
    ...run,
    createdAt: run.createdAt.toISOString(),
    completedAt: run.completedAt?.toISOString() ?? null,
  };
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Defense-in-depth only, same as every other route in this codebase —
  // unreachable through normal browser traffic (middleware.ts already
  // redirects). Exercised directly by this route's own unit tests.
  const session = await getSessionUser(request.cookies);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  // Same 404-not-403 enumeration-avoidance rule stories #8/#9 established.
  const project = await getProjectForUser(id, session.userId);
  if (!project) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const upload = await getAnalyticsUploadForProject(project.id);
  if (!upload) {
    return NextResponse.json({ error: 'Upload analytics before running an optimization.' }, { status: 400 });
  }

  let run = await createRun(project.id);
  run = await updateRun(run.id, { status: 'in_progress' });

  let computedSignals: Signal[] | null = null;
  try {
    const pageCopy = await fetchPageCopy(project.url);
    const metrics = computeSignalMetrics(upload.pages, upload.events);
    computedSignals = detectSignals(metrics);
    const variants = await generateVariants(pageCopy, computedSignals);
    run = await updateRun(run.id, {
      status: 'complete',
      signals: computedSignals,
      variants,
      completedAt: new Date(),
    });
  } catch (err) {
    const reason =
      err instanceof PageFetchError || err instanceof GeminiGenerationError
        ? err.message
        : 'Optimization run failed unexpectedly.';
    run = await updateRun(run.id, {
      status: 'failed',
      ...(computedSignals ? { signals: computedSignals } : {}),
      failureReason: reason,
      completedAt: new Date(),
    });
  }

  return NextResponse.json({ run: serializeRun(run) });
}
