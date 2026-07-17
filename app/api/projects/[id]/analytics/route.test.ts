import { describe, it, expect, beforeEach } from 'vitest';
import { POST } from './route';
import { db } from '@/lib/db';
import { hashPassword, signSessionToken, buildSessionCookie } from '@/lib/auth';

const FULL_CSV_HEADER = 'page_path,sessions,bounce_rate,avg_session_duration,conversions,event_name,event_count';
const VALID_CSV = `${FULL_CSV_HEADER}\n/home,100,0.5,30,5,cta_click,3`;
const VALID_JSON = JSON.stringify({
  pages: [{ page_path: '/home', sessions: 100, bounce_rate: 0.5, avg_session_duration: 30, conversions: 5 }],
  events: [{ event_name: 'cta_click', event_count: 3 }],
});

async function createSessionUser(email: string) {
  const user = await db.user.create({
    data: { email, passwordHash: await hashPassword('password123') },
  });
  const token = await signSessionToken(user.id, user.email);
  const cookie = buildSessionCookie(token);
  return { user, cookieHeader: `${cookie.name}=${cookie.value}` };
}

function makeRequest(projectId: string, formData: FormData, cookieHeader?: string) {
  const headers: Record<string, string> = {};
  if (cookieHeader) headers.Cookie = cookieHeader;
  return new Request(`http://localhost/api/projects/${projectId}/analytics`, {
    method: 'POST',
    headers,
    body: formData,
  }) as Parameters<typeof POST>[0];
}

function withFile(content: string, filename: string, type = 'text/plain') {
  const formData = new FormData();
  formData.append('file', new File([content], filename, { type }));
  return formData;
}

function callPost(projectId: string, formData: FormData, cookieHeader?: string) {
  return POST(makeRequest(projectId, formData, cookieHeader), { params: Promise.resolve({ id: projectId }) });
}

describe('POST /api/projects/[id]/analytics', () => {
  let userId: string;
  let cookieHeader: string;
  let projectId: string;

  beforeEach(async () => {
    await db.analyticsUpload.deleteMany();
    await db.project.deleteMany();
    await db.user.deleteMany();
    const session = await createSessionUser('owner@example.com');
    userId = session.user.id;
    cookieHeader = session.cookieHeader;
    const project = await db.project.create({ data: { url: 'https://a.com', name: 'a', userId } });
    projectId = project.id;
  });

  it('accepts a valid CSV with both page and event columns, and round-trips stored data', async () => {
    const res = await callPost(projectId, withFile(VALID_CSV, 'export.csv'), cookieHeader);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.upload.pageCount).toBe(1);
    expect(body.upload.eventCount).toBe(1);

    const stored = await db.analyticsUpload.findUnique({ where: { projectId } });
    expect(JSON.parse(stored!.pages)).toEqual([
      { pagePath: '/home', sessions: 100, bounceRate: 0.5, avgSessionDuration: 30, conversions: 5 },
    ]);
    expect(JSON.parse(stored!.events)).toEqual([{ eventName: 'cta_click', eventCount: 3 }]);
  });

  it('accepts a valid JSON file', async () => {
    const res = await callPost(projectId, withFile(VALID_JSON, 'export.json'), cookieHeader);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.upload.pageCount).toBe(1);
    expect(body.upload.eventCount).toBe(1);
  });

  it('accepts either/or column alternates (page_title, goal_completions)', async () => {
    const headers = 'page_title,sessions,bounce_rate,avg_session_duration,goal_completions,event_name,event_count';
    const csv = `${headers}\nHome,100,0.5,30,5,cta_click,3`;
    const res = await callPost(projectId, withFile(csv, 'export.csv'), cookieHeader);
    expect(res.status).toBe(200);
  });

  it('rejects a CSV missing a required column with the missing column named', async () => {
    const headers = 'page_path,sessions,avg_session_duration,conversions,event_name,event_count';
    const csv = `${headers}\n/home,100,30,5,cta_click,3`;
    const res = await callPost(projectId, withFile(csv, 'export.csv'), cookieHeader);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.missingColumns).toContain('Bounce rate');
  });

  it('rejects JSON where every pages[] element omits a required key', async () => {
    const json = JSON.stringify({
      pages: [{ page_path: '/home', sessions: 100, avg_session_duration: 30, conversions: 5 }],
      events: [{ event_name: 'cta_click', event_count: 3 }],
    });
    const res = await callPost(projectId, withFile(json, 'export.json'), cookieHeader);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.missingColumns).toContain('Bounce rate');
  });

  it('rejects JSON with an empty pages array', async () => {
    const json = JSON.stringify({ pages: [], events: [{ event_name: 'cta_click', event_count: 3 }] });
    const res = await callPost(projectId, withFile(json, 'export.json'), cookieHeader);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.missingColumns).toContain('Sessions');
  });

  it('rejects malformed CSV with the parse-failure message and no missingColumns', async () => {
    const csv = `${FULL_CSV_HEADER}\n"/home,100,0.5,30,5,cta_click,3`;
    const res = await callPost(projectId, withFile(csv, 'export.csv'), cookieHeader);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Could not parse file as valid CSV.');
    expect(body.missingColumns).toEqual([]);
  });

  it('rejects malformed JSON', async () => {
    const res = await callPost(projectId, withFile('{not valid json', 'export.json'), cookieHeader);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Could not parse file as valid JSON.');
  });

  it('rejects an unsupported file extension', async () => {
    const res = await callPost(projectId, withFile(VALID_CSV, 'report.txt'), cookieHeader);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Unsupported file type — upload a .csv or .json file.');
  });

  it('rejects a file over the 10 MB limit', async () => {
    const oversized = 'a'.repeat(10 * 1024 * 1024 + 1);
    const res = await callPost(projectId, withFile(oversized, 'export.csv'), cookieHeader);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('File exceeds the 10 MB limit.');
  });

  it('rejects a request with no file field', async () => {
    const res = await callPost(projectId, new FormData(), cookieHeader);
    expect(res.status).toBe(400);
  });

  it('replaces the previous upload on re-upload, keeping exactly one row', async () => {
    await callPost(projectId, withFile(VALID_CSV, 'first.csv'), cookieHeader);
    const secondCsv = `${FULL_CSV_HEADER}\n/pricing,50,0.2,45,2,signup,1`;
    await callPost(projectId, withFile(secondCsv, 'second.csv'), cookieHeader);

    const rows = await db.analyticsUpload.findMany({ where: { projectId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].filename).toBe('second.csv');
  });

  it('isolates uploads across projects', async () => {
    const otherProject = await db.project.create({ data: { url: 'https://b.com', name: 'b', userId } });
    await callPost(projectId, withFile(VALID_CSV, 'a.csv'), cookieHeader);

    const otherUpload = await db.analyticsUpload.findUnique({ where: { projectId: otherProject.id } });
    expect(otherUpload).toBeNull();
  });

  it('rejects a request with no session cookie with 401', async () => {
    const res = await callPost(projectId, withFile(VALID_CSV, 'export.csv'));
    expect(res.status).toBe(401);
  });

  it('returns 404 for a project owned by a different user', async () => {
    const other = await createSessionUser('other@example.com');
    const res = await callPost(projectId, withFile(VALID_CSV, 'export.csv'), other.cookieHeader);
    expect(res.status).toBe(404);
  });

  it('returns 404 for a nonexistent project id', async () => {
    const res = await callPost('nonexistent-id', withFile(VALID_CSV, 'export.csv'), cookieHeader);
    expect(res.status).toBe(404);
  });
});
