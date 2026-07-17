import { db } from '@/lib/db';
import type { PageMetric, EventMetric } from './analyticsParser';

export interface StoredAnalyticsUpload {
  id: string;
  projectId: string;
  filename: string;
  format: 'csv' | 'json';
  pages: PageMetric[];
  events: EventMetric[];
  uploadedAt: Date;
}

export async function saveAnalyticsUpload(
  projectId: string,
  input: { filename: string; format: 'csv' | 'json'; pages: PageMetric[]; events: EventMetric[] },
): Promise<{ filename: string; format: string; uploadedAt: Date }> {
  const serialized = {
    filename: input.filename,
    format: input.format,
    pages: JSON.stringify(input.pages),
    events: JSON.stringify(input.events),
  };

  // Prisma's @default(now()) only fires on create, so `uploadedAt` must be set
  // explicitly on update — otherwise a re-upload would keep the original
  // upload's timestamp, contradicting "re-uploading replaces the previous."
  return db.analyticsUpload.upsert({
    where: { projectId },
    create: { projectId, ...serialized },
    update: { ...serialized, uploadedAt: new Date() },
  });
}

export async function getAnalyticsUploadForProject(projectId: string): Promise<StoredAnalyticsUpload | null> {
  const row = await db.analyticsUpload.findUnique({ where: { projectId } });
  if (!row) return null;
  return {
    ...row,
    format: row.format as 'csv' | 'json',
    pages: JSON.parse(row.pages),
    events: JSON.parse(row.events),
  };
}
