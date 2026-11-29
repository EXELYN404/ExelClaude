import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';
import { getUsage } from '@/lib/services/usage';
import { getUserSettings } from '@/lib/services/settings';

export async function GET() {
  try {
    const { user } = await requireUser();
    const [usage, settings] = await Promise.all([getUsage(user.id), getUserSettings(user.id)]);

    return NextResponse.json(
      {
        ...usage,
        builtInAvailable: settings.llm.builtInAvailable,
        usingOwnKey: settings.llm.hasApiKey,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Usage API', 'Failed to load usage');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
