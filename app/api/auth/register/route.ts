import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getSupabaseServiceEnv } from '@/lib/supabase/env';
import { prisma } from '@/lib/db/client';

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(72),
  name: z.string().trim().max(80).optional(),
});

export async function POST(request: Request) {
  const payload = await request.json().catch(() => null);
  const parsed = registerSchema.safeParse(payload);

  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Enter a valid email and a password of at least 8 characters.' },
      { status: 400 },
    );
  }

  const { email, password, name } = parsed.data;

  try {
    const { url, serviceRoleKey } = getSupabaseServiceEnv();
    const admin = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Email is confirmed at creation so signup grants immediate access without OTP.
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: name ? { full_name: name } : undefined,
    });

    if (error || !data.user) {
      console.error('[auth/register] createUser failed:', error);
      const alreadyExists = /already|registered|exists/i.test(error?.message ?? '');
      return NextResponse.json(
        {
          success: false,
          error: alreadyExists
            ? 'An account with this email already exists. Sign in instead.'
            : 'Could not create your account. Please try again.',
        },
        { status: alreadyExists ? 409 : 400 },
      );
    }

    try {
      await prisma.user.upsert({
        where: { id: data.user.id },
        create: {
          id: data.user.id,
          email,
          displayName: name || null,
        },
        update: { email },
      });
    } catch (profileError) {
      // Auth is already created; requireUser() will retry the profile upsert on first API call.
      console.error('[auth/register] profile upsert failed:', profileError);
    }

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error('[auth/register] registration failed:', error);
    return NextResponse.json(
      { success: false, error: 'Authentication is not configured correctly. Please try again later.' },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
