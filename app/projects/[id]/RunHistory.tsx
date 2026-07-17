import Link from 'next/link';
import type { StoredRun, RunStatus } from '@/lib/runs';
import type { Signal } from '@/lib/signals';

const STATUS_LABELS: Record<RunStatus, string> = {
  complete: 'Complete',
  failed: 'Failed',
  pending: 'In progress…',
  in_progress: 'In progress…',
};

function formatDate(date: Date) {
  return date.toLocaleDateString();
}

function statusClassName(status: RunStatus): string {
  if (status === 'failed') return 'error';
  if (status === 'complete') return 'success';
  return 'muted';
}

function summarizeSignals(signals: Signal[] | null): string {
  if (signals === null) return '—';
  if (signals.length === 0) return 'No signals detected';
  return signals.map((s) => s.message).join(', ');
}

export default function RunHistory({
  projectId,
  runs,
  selectedRunId,
}: {
  projectId: string;
  runs: StoredRun[];
  selectedRunId: string | null;
}) {
  if (runs.length === 0) {
    return <p className="muted">No optimization runs yet — run your first optimization above.</p>;
  }

  return (
    <ul className="project-list">
      {runs.map((run) => {
        const openable = run.status === 'complete' || run.status === 'failed';
        const viewingSuffix = run.id === selectedRunId ? ' (viewing)' : '';
        const dateLabel = formatDate(run.createdAt) + viewingSuffix;

        return (
          <li key={run.id}>
            {openable ? (
              <Link href={`/projects/${projectId}?run=${run.id}`}>{dateLabel}</Link>
            ) : (
              <span>{dateLabel}</span>
            )}
            <p className={statusClassName(run.status)}>{STATUS_LABELS[run.status]}</p>
            <p className="muted">{summarizeSignals(run.signals)}</p>
          </li>
        );
      })}
    </ul>
  );
}
