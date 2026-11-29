import { NextRequest, NextResponse } from 'next/server';
import { deleteServiceToken, getServiceToken } from '@/lib/services/tokens';
import { deleteGithubCredential, hasGithubCredential } from '@/lib/auth/provider-token';
import { requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ segments?: string[] }>;
}

function isProvider(value: string): boolean {
  return value === 'github' || value === 'supabase' || value === 'vercel';
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const { user } = await requireUser();
    const { segments = [] } = await params;

    if (segments.length !== 1) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const provider = segments[0];
    if (!isProvider(provider)) {
      return NextResponse.json({ success: false, error: 'Invalid provider' }, { status: 400 });
    }

    const record = await getServiceToken(user.id, provider);
    if (record) {
      // Token values are never returned to the browser; only a masked preview.
      return NextResponse.json(record);
    }

    if (provider === 'github' && (await hasGithubCredential(user.id))) {
      return NextResponse.json({
        id: 'github-oauth',
        provider: 'github',
        name: 'GitHub OAuth',
        token: '••••••••',
        created_at: new Date().toISOString(),
        last_used: null,
      });
    }

    return NextResponse.json({ success: false, error: 'Token not found' }, { status: 404 });
  } catch (error) {
    return handleApiError(error, 'Tokens API', 'Failed to load token');
  }
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  try {
    const { user } = await requireUser();
    const { segments = [] } = await params;

    if (segments.length !== 1) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const target = segments[0];
    const record = isProvider(target) ? await getServiceToken(user.id, target) : null;
    const deleted = record ? await deleteServiceToken(user.id, record.id) : false;

    if (!deleted && target === 'github' && (await hasGithubCredential(user.id))) {
      await deleteGithubCredential(user.id);
      return NextResponse.json({ success: true, message: 'GitHub connection removed' });
    }

    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Token not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: 'Token deleted successfully' });
  } catch (error) {
    return handleApiError(error, 'Tokens API', 'Failed to delete token');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
