import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { createProjectSchema } from '@/lib/validation';
import { deriveProjectName } from '@/lib/projects';

export async function POST(request: NextRequest) {
  // Defense-in-depth only: middleware.ts's matcher already covers /api/projects,
  // so an unauthenticated request is redirected to /login before this handler
  // runs in normal operation. This branch is exercised directly by this route's
  // own unit tests, which call POST() without going through middleware.
  const session = await getSessionUser(request.cookies);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json();
  const parsed = createProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }

  const { url, name } = parsed.data;
  const finalName = name && name.length > 0 ? name : deriveProjectName(url);

  const project = await db.project.create({
    data: { url, name: finalName, userId: session.userId },
  });

  return NextResponse.json(
    { project: { id: project.id, url: project.url, name: project.name, createdAt: project.createdAt } },
    { status: 201 },
  );
}
