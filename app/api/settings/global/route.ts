import { NextRequest, NextResponse } from 'next/server';
import {
  getUserSettings,
  normalizeCliSettings,
  updateGlobalSettings,
  updateUserLlmSettings,
} from '@/lib/services/settings';
import { requireUser } from '@/lib/auth/guards';
import { handleApiError } from '@/lib/utils/api-response';

function serialize(settings: Awaited<ReturnType<typeof getUserSettings>>) {
  return {
    ...settings,
    defaultCli: settings.default_cli,
    cliSettings: settings.cli_settings,
  };
}

export async function GET() {
  try {
    const { user } = await requireUser();
    const settings = await getUserSettings(user.id);
    return NextResponse.json(serialize(settings));
  } catch (error) {
    return handleApiError(error, 'Settings API', 'Failed to load settings');
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user } = await requireUser();
    const body = await request.json();
    const candidate = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};

    const update: { default_cli?: string; cli_settings?: Record<string, Record<string, unknown>> } = {};

    const defaultCli = candidate.default_cli ?? candidate.defaultCli;
    if (typeof defaultCli === 'string') {
      update.default_cli = defaultCli;
    }

    const cliSettingsRaw = candidate.cli_settings ?? candidate.cliSettings;
    const cliSettings = normalizeCliSettings(cliSettingsRaw as Record<string, unknown> | undefined);
    if (cliSettings) {
      update.cli_settings = cliSettings;
    }

    if (Object.keys(update).length > 0) {
      await updateGlobalSettings(user.id, update);
    }

    const llmRaw = candidate.llm;
    if (llmRaw && typeof llmRaw === 'object') {
      const llm = llmRaw as Record<string, unknown>;
      await updateUserLlmSettings(user.id, {
        provider: typeof llm.provider === 'string' ? llm.provider : undefined,
        baseUrl: typeof llm.baseUrl === 'string' || llm.baseUrl === null ? llm.baseUrl : undefined,
        model: typeof llm.model === 'string' || llm.model === null ? llm.model : undefined,
        apiKey: typeof llm.apiKey === 'string' || llm.apiKey === null ? llm.apiKey : undefined,
      });
    }

    const nextSettings = await getUserSettings(user.id);
    return NextResponse.json(serialize(nextSettings));
  } catch (error) {
    return handleApiError(error, 'Settings API', 'Failed to update settings');
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
