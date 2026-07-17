'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

interface LatestRunSummary {
  status: string;
  failureReason: string | null;
  createdAt: string;
  variantCount: number;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString();
}

export default function RunOptimizationForm({
  projectId,
  hasAnalytics,
  latestRun,
}: {
  projectId: string;
  hasAnalytics: boolean;
  latestRun: LatestRunSummary | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onClick() {
    setSubmitting(true);
    setError(null);

    const res = await fetch(`/api/projects/${projectId}/runs`, { method: 'POST' });
    const body = await res.json();

    if (!res.ok) {
      setError(body.error);
      setSubmitting(false);
      return;
    }

    setSubmitting(false);
    router.refresh();
  }

  return (
    <>
      <button onClick={onClick} disabled={!hasAnalytics || submitting}>
        {submitting ? 'Running…' : 'Run optimization'}
      </button>
      {!hasAnalytics && <p className="muted">Upload analytics before running an optimization.</p>}
      {error && <p className="error">{error}</p>}
      {latestRun && (
        <p className={latestRun.status === 'failed' ? 'error' : latestRun.status === 'complete' ? 'success' : 'muted'}>
          {latestRun.status === 'complete' && `Latest run complete — ${latestRun.variantCount} variants generated.`}
          {latestRun.status === 'failed' && `Latest run failed: ${latestRun.failureReason}`}
          {(latestRun.status === 'pending' || latestRun.status === 'in_progress') && 'Latest run in progress…'}
          {' '}({formatDate(latestRun.createdAt)})
        </p>
      )}
    </>
  );
}
