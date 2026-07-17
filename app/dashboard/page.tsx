import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import LogoutButton from './LogoutButton';

// Middleware already guarantees a valid session for this path, but the page
// re-checks defensively rather than assuming the network layer is infallible.
export default async function DashboardPage() {
  const session = await getSessionUser(await cookies());
  if (!session) {
    redirect('/login');
  }

  return (
    <main>
      <h1>Welcome, {session.email}</h1>
      <LogoutButton />
    </main>
  );
}
