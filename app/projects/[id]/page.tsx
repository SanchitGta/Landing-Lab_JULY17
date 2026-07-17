import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { getSessionUser } from '@/lib/auth';
import { getProjectForUser } from '@/lib/projects';
import { getAnalyticsUploadForProject } from '@/lib/analytics';
import { REQUIRED_COLUMN_GROUPS } from '@/lib/analyticsParser';
import { getRunsForProject } from '@/lib/runs';
import AnalyticsUploadForm from './AnalyticsUploadForm';
import RunOptimizationForm from './RunOptimizationForm';
import RunResults from './RunResults';
import RunHistory from './RunHistory';

function formatDate(date: Date) {
  return date.toLocaleDateString();
}

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ run?: string }>;
}) {
  const session = await getSessionUser(await cookies());
  if (!session) {
    redirect('/login');
  }

  const { id } = await params;
  // Collapses "doesn't exist" and "exists but isn't yours" into the same 404,
  // so a signed-in user can't enumerate other users' project IDs.
  const project = await getProjectForUser(id, session.userId);
  if (!project) {
    notFound();
  }

  const analyticsUpload = await getAnalyticsUploadForProject(project.id);

  const runs = await getRunsForProject(project.id);
  const latestRun = runs[0] ?? null;
  const latestRunSummary = latestRun && {
    status: latestRun.status,
    failureReason: latestRun.failureReason,
    createdAt: latestRun.createdAt.toISOString(),
    variantCount: latestRun.variants?.length ?? 0,
  };

  const { run: selectedRunId } = await searchParams;
  const selectedRun = (selectedRunId && runs.find((r) => r.id === selectedRunId)) || latestRun;

  return (
    <main className="wide">
      <p>
        <Link href="/dashboard">← Projects</Link>
      </p>
      <h1>{project.name}</h1>
      <p className="muted">
        <a href={project.url} target="_blank" rel="noreferrer">
          {project.url}
        </a>
      </p>
      <p className="muted">Created {formatDate(project.createdAt)}</p>
      <section>
        <h2>Analytics</h2>
        <p className="muted">Required columns:</p>
        <ul>
          {REQUIRED_COLUMN_GROUPS.map((g) => (
            <li key={g.label}>{g.label}</li>
          ))}
        </ul>
        {analyticsUpload && (
          <p className="muted">
            Current upload: {analyticsUpload.filename} ({analyticsUpload.format.toUpperCase()}) —{' '}
            {formatDate(analyticsUpload.uploadedAt)}
          </p>
        )}
        <AnalyticsUploadForm projectId={project.id} />
      </section>
      <section>
        <h2>Optimization runs</h2>
        <RunOptimizationForm
          projectId={project.id}
          hasAnalytics={analyticsUpload !== null}
          latestRun={latestRunSummary}
        />
        <h3>Run history</h3>
        <RunHistory projectId={project.id} runs={runs} selectedRunId={selectedRun?.id ?? null} />
        <RunResults run={selectedRun} />
      </section>
    </main>
  );
}
