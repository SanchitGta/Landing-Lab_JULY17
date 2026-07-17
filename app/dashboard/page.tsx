import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getSessionUser } from '@/lib/auth';
import { listProjectsForUser } from '@/lib/projects';
import LogoutButton from './LogoutButton';
import NewProjectForm from './NewProjectForm';

function formatDate(date: Date) {
  return date.toLocaleDateString();
}

// Middleware already guarantees a valid session for this path, but the page
// re-checks defensively rather than assuming the network layer is infallible.
export default async function DashboardPage() {
  const session = await getSessionUser(await cookies());
  if (!session) {
    redirect('/login');
  }

  const projects = await listProjectsForUser(session.userId);

  return (
    <main className="wide">
      <h1>Projects</h1>
      <LogoutButton />
      <NewProjectForm />
      {projects.length === 0 ? (
        <p className="muted">No projects yet — create your first one above.</p>
      ) : (
        <ul className="project-list">
          {projects.map((project) => (
            <li key={project.id}>
              <Link href={`/projects/${project.id}`}>{project.name}</Link>
              <p className="muted">{project.url}</p>
              <p className="muted">Created {formatDate(project.createdAt)}</p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
