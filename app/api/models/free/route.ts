import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';
import { getFreeModels } from '@/lib/llm/openrouter';
import { EXELYN_FREE_MODEL_ID, EXELYN_FREE_MODEL_NAME } from '@/lib/constants/exelyn';

export async function GET(request: NextRequest) {
  try {
    await requireUser();
    const force = request.nextUrl.searchParams.get('refresh') === '1';
    const models = await getFreeModels(force);

    return NextResponse.json(
      {
        autoFree: { id: EXELYN_FREE_MODEL_ID, name: EXELYN_FREE_MODEL_NAME },
        models,
        count: models.length,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Free Models API', 'Failed to load free models');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
