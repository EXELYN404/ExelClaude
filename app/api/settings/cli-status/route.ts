/**
 * GET /api/settings/cli-status
 *
 * The desktop CLIs no longer run in the cloud build. Every assistant profile is
 * served by the configured LLM API, so all of them are reported as available.
 */

import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import type { CLIStatus } from '@/types/backend';
import { CLAUDE_MODEL_DEFINITIONS } from '@/lib/constants/claudeModels';
import { CODEX_MODEL_DEFINITIONS } from '@/lib/constants/codexModels';
import { CURSOR_MODEL_DEFINITIONS } from '@/lib/constants/cursorModels';
import { QWEN_MODEL_DEFINITIONS } from '@/lib/constants/qwenModels';
import { GLM_MODEL_DEFINITIONS } from '@/lib/constants/glmModels';

export async function GET() {
  try {
    await requireUser();

    const available = (models: string[]) => ({
      installed: true,
      checking: false,
      available: true,
      configured: true,
      version: 'cloud',
      models,
    });

    const status: CLIStatus = {
      claude: available(CLAUDE_MODEL_DEFINITIONS.map((model) => model.id)),
      codex: available(CODEX_MODEL_DEFINITIONS.map((model) => model.id)),
      cursor: available(CURSOR_MODEL_DEFINITIONS.map((model) => model.id)),
      gemini: available(['gemini-2.5-pro', 'gemini-2.5-flash']),
      qwen: available(QWEN_MODEL_DEFINITIONS.map((model) => model.id)),
      glm: available(GLM_MODEL_DEFINITIONS.map((model) => model.id)),
    };

    return NextResponse.json(status);
  } catch (error) {
    console.error('[API] Failed to build assistant status:', error);
    return NextResponse.json(
      {
        error: 'Failed to build assistant status',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
