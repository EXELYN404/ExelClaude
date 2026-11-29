import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { listUserRepositories } from '@/lib/services/github';

export async function GET() {
  try {
    const { user } = await requireUser();
    const repositories = await listUserRepositories(user.id);
    return NextResponse.json({ success: true, repositories });
  } catch (error) {
    console.error('[API] Failed to list GitHub repositories:', error);
    const status =
      error instanceof Error && 'status' in error
        ? (error as { status?: number }).status ?? 500
        : 500;
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to list GitHub repositories',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
