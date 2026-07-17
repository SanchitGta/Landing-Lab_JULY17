import { describe, it, expect } from 'vitest';
import {
  detectFormat,
  parseCsvAnalytics,
  parseJsonAnalytics,
  REQUIRED_COLUMN_GROUPS,
} from './analyticsParser';

const FULL_CSV_HEADER = 'page_path,sessions,bounce_rate,avg_session_duration,conversions,event_name,event_count';

describe('detectFormat', () => {
  it('detects .csv', () => {
    expect(detectFormat('export.csv')).toBe('csv');
  });

  it('detects .json', () => {
    expect(detectFormat('export.json')).toBe('json');
  });

  it('returns null for an unsupported extension', () => {
    expect(detectFormat('export.txt')).toBeNull();
  });

  it('returns null for no extension', () => {
    expect(detectFormat('export')).toBeNull();
  });

  it('is case-insensitive', () => {
    expect(detectFormat('Report.CSV')).toBe('csv');
  });
});

describe('parseCsvAnalytics', () => {
  it('extracts PageMetric and EventMetric from a well-formed file', () => {
    const csv = `${FULL_CSV_HEADER}\n/home,100,0.5,30,5,cta_click,3`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages).toEqual([
      { pagePath: '/home', sessions: 100, bounceRate: 0.5, avgSessionDuration: 30, conversions: 5 },
    ]);
    expect(result.events).toEqual([{ eventName: 'cta_click', eventCount: 3 }]);
  });

  it('coerces a blank or non-numeric cell to 0', () => {
    const csv = `${FULL_CSV_HEADER}\n/home,,N/A,30,5,cta_click,`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages[0].sessions).toBe(0);
    expect(result.pages[0].bounceRate).toBe(0);
    expect(result.events[0].eventCount).toBe(0);
  });

  it('parses a quoted field with an embedded comma as one field', () => {
    const csv = `${FULL_CSV_HEADER}\n"/products, list",100,0.5,30,5,cta_click,3`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages[0].pagePath).toBe('/products, list');
  });

  it('produces a page entry and no event entry when only page columns are populated', () => {
    const csv = `${FULL_CSV_HEADER}\n/home,100,0.5,30,5,,`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages).toHaveLength(1);
    expect(result.events).toHaveLength(0);
  });

  it('produces an event entry and no page entry when only event columns are populated', () => {
    const csv = `${FULL_CSV_HEADER}\n,,,,,cta_click,3`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages).toHaveLength(0);
    expect(result.events).toHaveLength(1);
  });

  it('produces one of each when both page and event columns are populated', () => {
    const csv = `${FULL_CSV_HEADER}\n/home,100,0.5,30,5,cta_click,3`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages).toHaveLength(1);
    expect(result.events).toHaveLength(1);
  });

  it.each(REQUIRED_COLUMN_GROUPS)('reports "%s" missing when its header is dropped', (group) => {
    const headers = FULL_CSV_HEADER.split(',').filter((h) => !group.columns.includes(h));
    const csv = `${headers.join(',')}\nvalue`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missingColumns).toContain(group.label);
  });

  it('matches headers case-insensitively and trims whitespace', () => {
    const headers = ' Page_Path , SESSIONS ,bounce_rate,avg_session_duration,conversions,event_name,event_count';
    const csv = `${headers}\n/home,100,0.5,30,5,cta_click,3`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(true);
  });

  it('accepts page_title in place of page_path', () => {
    const headers = 'page_title,sessions,bounce_rate,avg_session_duration,conversions,event_name,event_count';
    const csv = `${headers}\nHome,100,0.5,30,5,cta_click,3`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages[0].pagePath).toBe('Home');
  });

  it('accepts goal_completions in place of conversions', () => {
    const headers = 'page_path,sessions,bounce_rate,avg_session_duration,goal_completions,event_name,event_count';
    const csv = `${headers}\n/home,100,0.5,30,5,cta_click,3`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages[0].conversions).toBe(5);
  });

  it('returns a parse-failure error for an unbalanced quote', () => {
    const csv = `${FULL_CSV_HEADER}\n"/home,100,0.5,30,5,cta_click,3`;
    const result = parseCsvAnalytics(csv);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe('Could not parse file as valid CSV.');
    expect(result.missingColumns).toBeUndefined();
  });

  it('returns an error for an empty file', () => {
    const result = parseCsvAnalytics('');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe('File is empty.');
  });
});

describe('parseJsonAnalytics', () => {
  const fullPage = {
    page_path: '/home',
    sessions: 100,
    bounce_rate: 0.5,
    avg_session_duration: 30,
    conversions: 5,
  };
  const fullEvent = { event_name: 'cta_click', event_count: 3 };

  it('extracts a well-formed { pages, events } payload', () => {
    const result = parseJsonAnalytics(JSON.stringify({ pages: [fullPage], events: [fullEvent] }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages).toEqual([
      { pagePath: '/home', sessions: 100, bounceRate: 0.5, avgSessionDuration: 30, conversions: 5 },
    ]);
    expect(result.events).toEqual([{ eventName: 'cta_click', eventCount: 3 }]);
  });

  it('detects missing columns via the union-of-keys rule, not intersection', () => {
    const pageMissingBounce = { ...fullPage } as Record<string, unknown>;
    delete pageMissingBounce.bounce_rate;
    const pageWithBounce = { ...fullPage };
    const result = parseJsonAnalytics(
      JSON.stringify({ pages: [pageMissingBounce, pageWithBounce], events: [fullEvent] }),
    );
    expect(result.ok).toBe(true);
  });

  it('reports all page-related groups missing for an empty pages array', () => {
    const result = parseJsonAnalytics(JSON.stringify({ pages: [], events: [fullEvent] }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missingColumns).toContain('Page path or page title');
    expect(result.missingColumns).toContain('Sessions');
    expect(result.missingColumns).toContain('Bounce rate');
    expect(result.missingColumns).toContain('Avg. session duration');
    expect(result.missingColumns).toContain('Conversions or goal completions');
  });

  it('reports all page-related groups missing when pages is entirely absent', () => {
    const result = parseJsonAnalytics(JSON.stringify({ events: [fullEvent] }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missingColumns).toContain('Sessions');
  });

  it('returns a parse error for malformed JSON', () => {
    const result = parseJsonAnalytics('{not valid json');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe('Could not parse file as valid JSON.');
  });

  it('returns a structural error, distinct from missing-columns, for a non-array pages value', () => {
    const result = parseJsonAnalytics(JSON.stringify({ pages: 'not-an-array', events: [fullEvent] }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("Invalid analytics JSON — 'pages' must be an array.");
    expect(result.missingColumns).toBeUndefined();
  });
});
