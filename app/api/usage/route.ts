import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';
import { getUsage } from '@/lib/services/usage';
import { getUserSettings } from '@/lib/services/settings';
import { isUsageAdmin } from '@/lib/auth/admin';

/**
 * Per-user counters for the signed-in user. Nothing here is a cap: the numbers
 * are informational and the request path no longer enforces a daily limit.
 */
export async function GET() {
  try {
    const { user } = await requireUser();
    const [usage, settings] = await Promise.all([getUsage(user.id), getUserSettings(user.id)]);

    return NextResponse.json(
      {
        ...usage,
        builtInAvailable: settings.llm.builtInAvailable,
        usingOwnKey: settings.llm.hasApiKey,
        isAdmin: isUsageAdmin({ id: user.id, email: user.email }),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Usage API', 'Failed to load usage');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
