import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { describeGithubConnection } from '@/lib/auth/provider-token';

/** Connection summary for the Integrations screen. The token never leaves the server. */
export async function GET() {
  try {
    const { user } = await requireUser();
    const connection = await describeGithubConnection(user.id);
    return NextResponse.json({ success: true, connection });
  } catch (error) {
    console.error('[API] Failed to read GitHub connection:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to read GitHub connection' },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
