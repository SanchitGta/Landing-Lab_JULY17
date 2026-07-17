import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { signupSchema } from '@/lib/validation';
import { hashPassword, signSessionToken, buildSessionCookie } from '@/lib/auth';

export async function POST(request: NextRequest) {
  const body = await request.json();
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }

  const { email, password } = parsed.data;

  let user;
  try {
    const passwordHash = await hashPassword(password);
    user = await db.user.create({ data: { email, passwordHash } });
  } catch (err) {
    // Rely on the DB unique constraint + Prisma's P2002 error rather than a
    // findUnique-then-create check, to avoid a TOCTOU race on concurrent signups.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });
    }
    throw err;
  }

  const token = await signSessionToken(user.id, user.email);
  const response = NextResponse.json({ user: { id: user.id, email: user.email } }, { status: 201 });
  const cookie = buildSessionCookie(token);
  response.cookies.set(cookie.name, cookie.value, cookie.options);
  return response;
}
