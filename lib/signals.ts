import type { PageMetric, EventMetric } from './analyticsParser';

export interface SignalMetrics {
  bounceRate: number;
  ctaCtr: number;
  avgSessionDuration: number;
  conversionRate: number;
}

export type SignalType = 'bounce_rate' | 'cta_ctr' | 'avg_session_duration' | 'conversion_rate';

export interface Signal {
  type: SignalType;
  message: string;
  metricValue: number;
}

export const BOUNCE_RATE_THRESHOLD = 0.7;
export const CTA_CTR_THRESHOLD = 0.02;
export const AVG_SESSION_DURATION_THRESHOLD_SECONDS = 30;
export const CONVERSION_RATE_THRESHOLD = 0.02;

// GA4-style exports represent bounce rate inconsistently as either a fraction
// (0.654) or a percentage (65.4). Bounce rate cannot legitimately exceed 100%,
// so a single >1 comparison unambiguously separates the two common encodings
// for every value that isn't pathologically close to the 1/100% boundary.
function normalizeBounceRate(raw: number): number {
  return raw > 1 ? raw / 100 : raw;
}

export function computeSignalMetrics(pages: PageMetric[], events: EventMetric[]): SignalMetrics {
  const totalSessions = pages.reduce((sum, p) => sum + p.sessions, 0);
  if (totalSessions === 0) {
    return { bounceRate: 0, ctaCtr: 0, avgSessionDuration: 0, conversionRate: 0 };
  }

  const weightedBounce =
    pages.reduce((sum, p) => sum + normalizeBounceRate(p.bounceRate) * p.sessions, 0) / totalSessions;
  const weightedDuration = pages.reduce((sum, p) => sum + p.avgSessionDuration * p.sessions, 0) / totalSessions;
  const totalConversions = pages.reduce((sum, p) => sum + p.conversions, 0);
  const totalEventCount = events.reduce((sum, e) => sum + e.eventCount, 0);

  return {
    bounceRate: weightedBounce,
    avgSessionDuration: weightedDuration,
    conversionRate: totalConversions / totalSessions,
    ctaCtr: totalEventCount / totalSessions,
  };
}

export function detectSignals(metrics: SignalMetrics): Signal[] {
  const signals: Signal[] = [];

  if (metrics.bounceRate > BOUNCE_RATE_THRESHOLD) {
    signals.push({ type: 'bounce_rate', message: 'Hero messaging may be weak', metricValue: metrics.bounceRate });
  }
  if (metrics.ctaCtr < CTA_CTR_THRESHOLD) {
    signals.push({ type: 'cta_ctr', message: 'CTA copy may be ineffective', metricValue: metrics.ctaCtr });
  }
  if (metrics.avgSessionDuration < AVG_SESSION_DURATION_THRESHOLD_SECONDS) {
    signals.push({
      type: 'avg_session_duration',
      message: 'Above-the-fold content may not resonate',
      metricValue: metrics.avgSessionDuration,
    });
  }
  if (metrics.conversionRate < CONVERSION_RATE_THRESHOLD) {
    signals.push({
      type: 'conversion_rate',
      message: 'Value proposition may not be convincing',
      metricValue: metrics.conversionRate,
    });
  }

  return signals;
}
