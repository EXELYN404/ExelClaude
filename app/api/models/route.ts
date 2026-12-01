import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';
import {
  EXELYN_1P_MODEL_ID,
  EXELYN_1P_MODEL_NAME,
  EXELYN_FREE_MODEL_ID,
  EXELYN_FREE_MODEL_NAME,
} from '@/lib/constants/exelyn';

/**
 * The only model catalogue the product exposes. Every gateway and upstream model
 * behind it is an implementation detail: listing them would leak the routing.
 */
export async function GET() {
  try {
    await requireUser();
    return NextResponse.json(
      {
        data: {
          models: [
            {
              id: EXELYN_FREE_MODEL_ID,
              name: EXELYN_FREE_MODEL_NAME,
              object: 'model',
              owned_by: 'exelyn',
              capabilities: ['chat', 'code', 'tools', 'vision', 'image'],
            },
            {
              id: EXELYN_1P_MODEL_ID,
              name: EXELYN_1P_MODEL_NAME,
              object: 'model',
              owned_by: 'exelyn',
              capabilities: ['chat', 'code', 'tools'],
            },
          ],
        },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Models API', 'Failed to load models');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
