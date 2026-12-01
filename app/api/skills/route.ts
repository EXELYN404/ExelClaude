import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';
import { listSkills, selectSkills, SKILLS_GENERATED_AT } from '@/lib/agent/skills';

export async function GET(request: Request) {
  try {
    await requireUser();
    const query = new URL(request.url).searchParams.get('q')?.trim() ?? '';
    const matches = query ? selectSkills({ message: query, limit: 5, minScore: 0 }) : [];

    return NextResponse.json(
      {
        success: true,
        generatedAt: SKILLS_GENERATED_AT,
        count: listSkills().length,
        skills: listSkills(),
        matches,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Skills API', 'Failed to list installed skills');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
