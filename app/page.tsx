import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';

export default async function RootPage() {
  const session = await getSessionUser(await cookies());
  redirect(session ? '/dashboard' : '/login');
}
