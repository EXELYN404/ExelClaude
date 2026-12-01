import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { EXELYN_1P_MODEL_ID, EXELYN_FREE_MODEL_ID } from '@/lib/constants/exelyn';

/** OpenAI-compatible model list: one virtual model, nothing else. */
export async function GET() {
  await requireUser();
  return NextResponse.json(
    {
      object: 'list',
      data: [
        {
          id: EXELYN_FREE_MODEL_ID,
          object: 'model',
          created: 0,
          owned_by: 'exelyn',
        },
        {
          id: EXELYN_1P_MODEL_ID,
          object: 'model',
          created: 0,
          owned_by: 'exelyn',
        },
      ],
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
