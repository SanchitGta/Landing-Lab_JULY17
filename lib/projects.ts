import { Project } from '@prisma/client';
import { db } from '@/lib/db';

// Assumes `url` has already passed createProjectSchema's isHttpUrl check
// (i.e. `new URL(url)` will not throw) — callers must validate first.
export function deriveProjectName(url: string): string {
  const hostname = new URL(url).hostname;
  return hostname.startsWith('www.') ? hostname.slice(4) : hostname;
}

export async function listProjectsForUser(userId: string): Promise<Project[]> {
  return db.project.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
}

// Collapses "doesn't exist" and "exists but isn't yours" into the same null
// result, so a caller can't use response-shape differences to enumerate
// other users' project IDs — same enumeration-avoidance reasoning as
// login's identical-401 behavior.
export async function getProjectForUser(projectId: string, userId: string): Promise<Project | null> {
  const project = await db.project.findUnique({ where: { id: projectId } });
  if (!project || project.userId !== userId) {
    return null;
  }
  return project;
}
