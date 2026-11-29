import { NextResponse } from 'next/server';
import { ForbiddenError, requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';
import { getUsageSummary } from '@/lib/services/usage';
import { resolveRangeParams } from '@/lib/usage/range';
import { resolveUsageScope } from '@/lib/usage/scope';
import { isUsageAdmin } from '@/lib/auth/admin';

/**
 * Cross-tenant usage. Requires an administrator configured through
 * ADMIN_USER_IDS / ADMIN_EMAILS; without an allowlist this stays closed.
 */
export async function GET(request: Request) {
  try {
    const { user } = await requireUser();
    const searchParams = new URL(request.url).searchParams;

    const scope = resolveUsageScope({
      callerId: user.id,
      isAdmin: isUsageAdmin({ id: user.id, email: user.email }),
      searchParams,
      allowCrossTenant: true,
    });
    if (!scope.ok) {
      throw new ForbiddenError('Cross-account usage is restricted to administrators.');
    }

    const range = resolveRangeParams(searchParams);
    if (!range) {
      return NextResponse.json(
        { error: 'Invalid range. Use range=today|7d|30d, or range=custom with from/to inside 92 days.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const summary = await getUsageSummary(range, { userId: scope.userId });
    return NextResponse.json(
      { ...summary, scope: { userId: scope.userId, crossTenant: scope.crossTenant } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Usage admin summary API', 'Failed to load usage summary');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
