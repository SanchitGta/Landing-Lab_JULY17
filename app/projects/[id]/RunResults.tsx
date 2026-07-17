import type { StoredRun } from '@/lib/runs';
import type { Variant, Approach } from '@/lib/gemini';
import type { Signal } from '@/lib/signals';

const APPROACH_LABELS: Record<Approach, string> = {
  highest_confidence: 'Highest Confidence',
  alternative: 'Alternative',
  experimental: 'Experimental',
};

function formatSignals(signals: Signal[]): string[] {
  if (signals.length === 0) {
    return ['No specific performance issues were detected against the fixed benchmark thresholds.'];
  }
  return signals.map((s) => s.message);
}

export default function RunResults({ run }: { run: StoredRun | null }) {
  if (run === null) {
    return null;
  }

  if (run.status === 'pending' || run.status === 'in_progress') {
    return <p className="muted">Analyzing your landing page and generating variants…</p>;
  }

  if (run.status === 'failed') {
    return <p className="error">Optimization failed: {run.failureReason}</p>;
  }

  const orderedVariants = [...(run.variants as Variant[])].sort((a, b) => a.rank - b.rank);

  return (
    <>
      <h3>Detected signals</h3>
      <ul className="signal-list">
        {formatSignals(run.signals ?? []).map((msg) => (
          <li key={msg}>{msg}</li>
        ))}
      </ul>
      <div className="variant-grid">
        {orderedVariants.map((variant) => (
          <article className="variant-card" key={variant.rank}>
            <h3>
              Variant {variant.rank} — {APPROACH_LABELS[variant.approach]}
            </h3>
            <dl>
              <dt>Headline</dt>
              <dd>{variant.headline}</dd>
              <dt>Sub-headline</dt>
              <dd>{variant.subHeadline}</dd>
              <dt>Body Copy</dt>
              <dd className="variant-body">{variant.bodyCopy}</dd>
              <dt>CTA</dt>
              <dd>{variant.ctaText}</dd>
              <dt>Social Proof</dt>
              <dd>{variant.socialProof}</dd>
            </dl>
            <p>
              <strong>Why this change:</strong> {variant.changeExplanation}
            </p>
            <p>
              <span className={`impact-badge impact-${variant.impact.toLowerCase()}`}>{variant.impact} impact</span>{' '}
              {variant.impactRationale}
            </p>
          </article>
        ))}
      </div>
    </>
  );
}
