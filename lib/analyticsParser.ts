export interface PageMetric {
  pagePath: string;
  sessions: number;
  bounceRate: number;
  avgSessionDuration: number;
  conversions: number;
}

export interface EventMetric {
  eventName: string;
  eventCount: number;
}

export type ParseResult =
  | { ok: true; pages: PageMetric[]; events: EventMetric[] }
  | { ok: false; error: string; missingColumns?: string[] };

// Single source of truth for "required columns" — both the missing-column error
// this module reports and the UI copy documenting required columns render from
// this same table, so the documented and enforced requirements can't drift apart.
export const REQUIRED_COLUMN_GROUPS: { label: string; columns: string[] }[] = [
  { label: 'Page path or page title', columns: ['page_path', 'page_title'] },
  { label: 'Sessions', columns: ['sessions'] },
  { label: 'Bounce rate', columns: ['bounce_rate'] },
  { label: 'Avg. session duration', columns: ['avg_session_duration'] },
  { label: 'Conversions or goal completions', columns: ['conversions', 'goal_completions'] },
  { label: 'Event name', columns: ['event_name'] },
  { label: 'Event count', columns: ['event_count'] },
];

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function detectFormat(filename: string): 'csv' | 'json' | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.json')) return 'json';
  return null;
}

function findMissingColumns(observed: Set<string>): string[] {
  return REQUIRED_COLUMN_GROUPS.filter((group) => !group.columns.some((c) => observed.has(c))).map(
    (group) => group.label,
  );
}

function toNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// Hand-rolled RFC4180-style scanner (no CSV library — Implement skill disallows
// installing packages). `"` toggles quote state, except a doubled `""` inside a
// quoted field emits one literal `"` and stays quoted. `,` outside quotes ends a
// field; `\r\n`/`\n` outside quotes ends a record. Inside quotes both are literal
// characters, so embedded newlines within a quoted cell are preserved.
function splitCsvIntoRecords(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += char;
      i += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (char === ',') {
      record.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (char === '\r' && text[i + 1] === '\n') {
      record.push(field);
      records.push(record);
      record = [];
      field = '';
      i += 2;
      continue;
    }
    if (char === '\n') {
      record.push(field);
      records.push(record);
      record = [];
      field = '';
      i += 1;
      continue;
    }
    field += char;
    i += 1;
  }

  if (inQuotes) {
    throw new Error('Unbalanced quote in CSV input.');
  }

  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  return records;
}

export function parseCsvAnalytics(text: string): ParseResult {
  let records: string[][];
  try {
    records = splitCsvIntoRecords(text);
  } catch {
    return { ok: false, error: 'Could not parse file as valid CSV.' };
  }

  if (records.length === 0) {
    return { ok: false, error: 'File is empty.' };
  }

  const headers = records[0].map((h) => h.trim().toLowerCase());
  const dataRows = records.slice(1).filter((row) => row.some((cell) => cell.trim() !== ''));

  const missing = findMissingColumns(new Set(headers));
  if (missing.length > 0) {
    return { ok: false, error: `Missing required columns: ${missing.join(', ')}`, missingColumns: missing };
  }

  const pages: PageMetric[] = [];
  const events: EventMetric[] = [];

  for (const row of dataRows) {
    const cell = (name: string) => {
      const idx = headers.indexOf(name);
      return idx === -1 ? '' : (row[idx] ?? '').trim();
    };

    const pagePath = cell('page_path') || cell('page_title');
    if (pagePath !== '') {
      pages.push({
        pagePath,
        sessions: toNumber(cell('sessions')),
        bounceRate: toNumber(cell('bounce_rate')),
        avgSessionDuration: toNumber(cell('avg_session_duration')),
        conversions: toNumber(cell('conversions') || cell('goal_completions')),
      });
    }

    const eventName = cell('event_name');
    if (eventName !== '') {
      events.push({ eventName, eventCount: toNumber(cell('event_count')) });
    }
  }

  return { ok: true, pages, events };
}

function unionKeys(arr: unknown[]): Set<string> {
  const keys = new Set<string>();
  for (const item of arr) {
    if (item && typeof item === 'object') {
      for (const key of Object.keys(item)) {
        keys.add(key);
      }
    }
  }
  return keys;
}

export function parseJsonAnalytics(text: string): ParseResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Could not parse file as valid JSON.' };
  }

  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, error: 'Invalid analytics JSON — expected a top-level object.' };
  }

  const obj = json as Record<string, unknown>;

  if (obj.pages !== undefined && !Array.isArray(obj.pages)) {
    return { ok: false, error: "Invalid analytics JSON — 'pages' must be an array." };
  }
  if (obj.events !== undefined && !Array.isArray(obj.events)) {
    return { ok: false, error: "Invalid analytics JSON — 'events' must be an array." };
  }

  const rawPages = Array.isArray(obj.pages) ? obj.pages : [];
  const rawEvents = Array.isArray(obj.events) ? obj.events : [];

  const observed = new Set<string>([...unionKeys(rawPages), ...unionKeys(rawEvents)]);
  const missing = findMissingColumns(observed);
  if (missing.length > 0) {
    return { ok: false, error: `Missing required columns: ${missing.join(', ')}`, missingColumns: missing };
  }

  const pages: PageMetric[] = rawPages.map((p: Record<string, unknown>) => ({
    pagePath: String(p.page_path ?? p.page_title ?? ''),
    sessions: toNumber(p.sessions),
    bounceRate: toNumber(p.bounce_rate),
    avgSessionDuration: toNumber(p.avg_session_duration),
    conversions: toNumber(p.conversions ?? p.goal_completions),
  }));

  const events: EventMetric[] = rawEvents.map((e: Record<string, unknown>) => ({
    eventName: String(e.event_name ?? ''),
    eventCount: toNumber(e.event_count),
  }));

  return { ok: true, pages, events };
}
