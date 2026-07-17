import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { getProjectForUser } from '@/lib/projects';
import { detectFormat, parseCsvAnalytics, parseJsonAnalytics, MAX_UPLOAD_BYTES } from '@/lib/analyticsParser';
import { saveAnalyticsUpload } from '@/lib/analytics';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Defense-in-depth only: middleware.ts's matcher already covers this path, so
  // an unauthenticated request is redirected to /login before this handler runs
  // in normal operation. This branch is exercised directly by this route's own
  // unit tests, which call POST() without going through middleware.
  const session = await getSessionUser(request.cookies);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  // Collapses "doesn't exist" and "exists but isn't yours" into the same 404,
  // same enumeration-avoidance rule app/projects/[id]/page.tsx applies.
  const project = await getProjectForUser(id, session.userId);
  if (!project) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const formData = await request.formData();
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'Choose a CSV or JSON file to upload.' }, { status: 400 });
  }

  // Checked from file.size/file.name (metadata only) before ever calling
  // file.text(), so an oversized or wrong-extension file never has its content
  // read into memory.
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: 'File exceeds the 10 MB limit.' }, { status: 400 });
  }

  const format = detectFormat(file.name);
  if (format === null) {
    return NextResponse.json({ error: 'Unsupported file type — upload a .csv or .json file.' }, { status: 400 });
  }

  const text = await file.text();
  const result = format === 'csv' ? parseCsvAnalytics(text) : parseJsonAnalytics(text);
  if (!result.ok) {
    return NextResponse.json({ error: result.error, missingColumns: result.missingColumns ?? [] }, { status: 400 });
  }

  const upload = await saveAnalyticsUpload(project.id, {
    filename: file.name,
    format,
    pages: result.pages,
    events: result.events,
  });

  return NextResponse.json({
    upload: {
      filename: upload.filename,
      format: upload.format,
      pageCount: result.pages.length,
      eventCount: result.events.length,
      uploadedAt: upload.uploadedAt,
    },
  });
}
