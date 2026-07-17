import { describe, it, expect } from 'vitest';
import {
  computeSignalMetrics,
  detectSignals,
  BOUNCE_RATE_THRESHOLD,
  CTA_CTR_THRESHOLD,
  AVG_SESSION_DURATION_THRESHOLD_SECONDS,
  CONVERSION_RATE_THRESHOLD,
} from './signals';
import type { PageMetric, EventMetric } from './analyticsParser';

describe('computeSignalMetrics', () => {
  it('sessions-weights bounceRate and avgSessionDuration across multiple page rows', () => {
    const pages: PageMetric[] = [
      { pagePath: '/a', sessions: 300, bounceRate: 0.9, avgSessionDuration: 10, conversions: 0 },
      { pagePath: '/b', sessions: 100, bounceRate: 0.1, avgSessionDuration: 50, conversions: 0 },
    ];
    const metrics = computeSignalMetrics(pages, []);
    // weighted bounce: (0.9*300 + 0.1*100) / 400 = 280/400 = 0.7
    expect(metrics.bounceRate).toBeCloseTo(0.7);
    // weighted duration: (10*300 + 50*100) / 400 = 8000/400 = 20
    expect(metrics.avgSessionDuration).toBeCloseTo(20);
  });

  it('computes ctaCtr and conversionRate from summed totals, not per-row averages', () => {
    const pages: PageMetric[] = [
      { pagePath: '/a', sessions: 100, bounceRate: 0.3, avgSessionDuration: 40, conversions: 5 },
      { pagePath: '/b', sessions: 300, bounceRate: 0.3, avgSessionDuration: 40, conversions: 15 },
    ];
    const events: EventMetric[] = [
      { eventName: 'cta_click', eventCount: 8 },
      { eventName: 'cta_click_2', eventCount: 4 },
    ];
    const metrics = computeSignalMetrics(pages, events);
    // totalConversions=20, totalSessions=400 -> 0.05
    expect(metrics.conversionRate).toBeCloseTo(0.05);
    // totalEventCount=12, totalSessions=400 -> 0.03
    expect(metrics.ctaCtr).toBeCloseTo(0.03);
  });

  it('returns all-zero metrics for zero-session input without throwing or NaN', () => {
    const pages: PageMetric[] = [{ pagePath: '/a', sessions: 0, bounceRate: 0.5, avgSessionDuration: 10, conversions: 0 }];
    const metrics = computeSignalMetrics(pages, []);
    expect(metrics).toEqual({ bounceRate: 0, ctaCtr: 0, avgSessionDuration: 0, conversionRate: 0 });
  });

  it('returns all-zero metrics for an empty pages array', () => {
    const metrics = computeSignalMetrics([], []);
    expect(metrics).toEqual({ bounceRate: 0, ctaCtr: 0, avgSessionDuration: 0, conversionRate: 0 });
  });

  it('normalizes a >1 bounceRate as a percentage and a <=1 bounceRate as a fraction to the same value', () => {
    const asPercentage: PageMetric[] = [{ pagePath: '/a', sessions: 100, bounceRate: 65, avgSessionDuration: 40, conversions: 0 }];
    const asFraction: PageMetric[] = [{ pagePath: '/a', sessions: 100, bounceRate: 0.65, avgSessionDuration: 40, conversions: 0 }];
    expect(computeSignalMetrics(asPercentage, []).bounceRate).toBeCloseTo(0.65);
    expect(computeSignalMetrics(asFraction, []).bounceRate).toBeCloseTo(0.65);
  });
});

describe('detectSignals', () => {
  const baseMetrics = {
    bounceRate: 0,
    ctaCtr: 1,
    avgSessionDuration: 1000,
    conversionRate: 1,
  };

  it('fires bounce_rate just above the threshold, not at or below it', () => {
    expect(detectSignals({ ...baseMetrics, bounceRate: BOUNCE_RATE_THRESHOLD + 0.001 })).toEqual([
      { type: 'bounce_rate', message: 'Hero messaging may be weak', metricValue: BOUNCE_RATE_THRESHOLD + 0.001 },
    ]);
    expect(detectSignals({ ...baseMetrics, bounceRate: BOUNCE_RATE_THRESHOLD })).toEqual([]);
    expect(detectSignals({ ...baseMetrics, bounceRate: BOUNCE_RATE_THRESHOLD - 0.001 })).toEqual([]);
  });

  it('fires cta_ctr just below the threshold, not at or above it', () => {
    expect(detectSignals({ ...baseMetrics, ctaCtr: CTA_CTR_THRESHOLD - 0.001 })).toEqual([
      { type: 'cta_ctr', message: 'CTA copy may be ineffective', metricValue: CTA_CTR_THRESHOLD - 0.001 },
    ]);
    expect(detectSignals({ ...baseMetrics, ctaCtr: CTA_CTR_THRESHOLD })).toEqual([]);
    expect(detectSignals({ ...baseMetrics, ctaCtr: CTA_CTR_THRESHOLD + 0.001 })).toEqual([]);
  });

  it('fires avg_session_duration just below the threshold, not at or above it', () => {
    expect(detectSignals({ ...baseMetrics, avgSessionDuration: AVG_SESSION_DURATION_THRESHOLD_SECONDS - 1 })).toEqual([
      {
        type: 'avg_session_duration',
        message: 'Above-the-fold content may not resonate',
        metricValue: AVG_SESSION_DURATION_THRESHOLD_SECONDS - 1,
      },
    ]);
    expect(detectSignals({ ...baseMetrics, avgSessionDuration: AVG_SESSION_DURATION_THRESHOLD_SECONDS })).toEqual([]);
    expect(detectSignals({ ...baseMetrics, avgSessionDuration: AVG_SESSION_DURATION_THRESHOLD_SECONDS + 1 })).toEqual([]);
  });

  it('fires conversion_rate just below the threshold, not at or above it', () => {
    expect(detectSignals({ ...baseMetrics, conversionRate: CONVERSION_RATE_THRESHOLD - 0.001 })).toEqual([
      { type: 'conversion_rate', message: 'Value proposition may not be convincing', metricValue: CONVERSION_RATE_THRESHOLD - 0.001 },
    ]);
    expect(detectSignals({ ...baseMetrics, conversionRate: CONVERSION_RATE_THRESHOLD })).toEqual([]);
    expect(detectSignals({ ...baseMetrics, conversionRate: CONVERSION_RATE_THRESHOLD + 0.001 })).toEqual([]);
  });

  it('fires all 4 signals together when every metric crosses its threshold', () => {
    const signals = detectSignals({ bounceRate: 0.99, ctaCtr: 0, avgSessionDuration: 0, conversionRate: 0 });
    expect(signals).toHaveLength(4);
    expect(signals.map((s) => s.type)).toEqual(['bounce_rate', 'cta_ctr', 'avg_session_duration', 'conversion_rate']);
  });

  it('fires none when every metric is comfortably within bounds', () => {
    expect(detectSignals(baseMetrics)).toEqual([]);
  });
});
