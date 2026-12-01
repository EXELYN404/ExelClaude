import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';
import {
  EXELYN_1P_MODEL_ID,
  EXELYN_1P_MODEL_NAME,
  EXELYN_FREE_MODEL_ID,
  EXELYN_FREE_MODEL_NAME,
} from '@/lib/constants/exelyn';

export async function GET() {
  try {
    await requireUser();
    // One virtual model: the gateways behind it are never advertised.
    return NextResponse.json(
      {
        autoFree: { id: EXELYN_FREE_MODEL_ID, name: EXELYN_FREE_MODEL_NAME },
        models: [
          { id: EXELYN_FREE_MODEL_ID, name: EXELYN_FREE_MODEL_NAME, contextLength: null },
          { id: EXELYN_1P_MODEL_ID, name: EXELYN_1P_MODEL_NAME, contextLength: null },
        ],
        count: 2,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Free Models API', 'Failed to load free models');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
