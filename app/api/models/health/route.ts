import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';
import { gatewayHealthSnapshot } from '@/lib/llm/gateways';

export async function GET() {
  try {
    await requireUser();
    return NextResponse.json(
      { success: true, ...gatewayHealthSnapshot() },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Gateway Health API', 'Failed to read gateway health');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
