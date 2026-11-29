import { NextRequest, NextResponse } from 'next/server';
import { createServiceToken } from '@/lib/services/tokens';
import { handleApiError } from '@/lib/utils/api-response';
import { requireUser } from '@/lib/auth/guards';

export async function POST(request: NextRequest) {
  try {
    const { user } = await requireUser();
    const body = await request.json();
    const provider = typeof body?.provider === 'string' ? body.provider : '';
    const token = typeof body?.token === 'string' ? body.token : '';
    const name = typeof body?.name === 'string' ? body.name : '';

    const record = await createServiceToken(user.id, provider, token, name);
    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    return handleApiError(error, 'Tokens API', 'Failed to save token');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
