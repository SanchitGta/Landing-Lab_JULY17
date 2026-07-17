import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { getSessionUser } from '@/lib/auth';
import { getProjectForUser } from '@/lib/projects';

function formatDate(date: Date) {
  return date.toLocaleDateString();
}

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionUser(await cookies());
  if (!session) {
    redirect('/login');
  }

  const { id } = await params;
  // Collapses "doesn't exist" and "exists but isn't yours" into the same 404,
  // so a signed-in user can't enumerate other users' project IDs.
  const project = await getProjectForUser(id, session.userId);
  if (!project) {
    notFound();
  }

  return (
    <main className="wide">
      <p>
        <Link href="/dashboard">← Projects</Link>
      </p>
      <h1>{project.name}</h1>
      <p className="muted">
        <a href={project.url} target="_blank" rel="noreferrer">
          {project.url}
        </a>
      </p>
      <p className="muted">Created {formatDate(project.createdAt)}</p>
      <section>
        <h2>Optimization runs</h2>
        <p className="muted">No optimization runs yet.</p>
      </section>
    </main>
  );
}
