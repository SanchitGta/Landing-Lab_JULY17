import { db } from '@/lib/db';
import type { Signal } from './signals';
import type { Variant } from './gemini';

export type RunStatus = 'pending' | 'in_progress' | 'complete' | 'failed';

export interface StoredRun {
  id: string;
  projectId: string;
  status: RunStatus;
  signals: Signal[] | null;
  variants: Variant[] | null;
  failureReason: string | null;
  createdAt: Date;
  completedAt: Date | null;
}

interface OptimizationRunRow {
  id: string;
  projectId: string;
  status: string;
  signals: string | null;
  variants: string | null;
  failureReason: string | null;
  createdAt: Date;
  completedAt: Date | null;
}

function deserialize(row: OptimizationRunRow): StoredRun {
  return {
    ...row,
    status: row.status as RunStatus,
    signals: row.signals ? JSON.parse(row.signals) : null,
    variants: row.variants ? JSON.parse(row.variants) : null,
  };
}

export async function createRun(projectId: string): Promise<StoredRun> {
  const row = await db.optimizationRun.create({ data: { projectId, status: 'pending' } });
  return deserialize(row);
}

export async function updateRun(
  runId: string,
  patch: { status?: RunStatus; signals?: Signal[]; variants?: Variant[]; failureReason?: string; completedAt?: Date },
): Promise<StoredRun> {
  const { signals, variants, ...rest } = patch;
  const data: Record<string, unknown> = { ...rest };
  if (signals !== undefined) data.signals = JSON.stringify(signals);
  if (variants !== undefined) data.variants = JSON.stringify(variants);

  const row = await db.optimizationRun.update({ where: { id: runId }, data });
  return deserialize(row);
}

export async function getLatestRunForProject(projectId: string): Promise<StoredRun | null> {
  const row = await db.optimizationRun.findFirst({ where: { projectId }, orderBy: { createdAt: 'desc' } });
  return row ? deserialize(row) : null;
}

export async function getRunsForProject(projectId: string): Promise<StoredRun[]> {
  const rows = await db.optimizationRun.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' } });
  return rows.map(deserialize);
}
