import 'server-only';

import { prisma } from '@/lib/db/client';
import { decrypt, encrypt, isEncrypted } from '@/lib/crypto';
import { getDefaultModelForCli, normalizeModelId } from '@/lib/constants/cliModels';

export type CLISettings = Record<string, Record<string, unknown>>;

export interface GlobalSettings {
  default_cli: string;
  cli_settings: CLISettings;
}

export interface LlmSettings {
  provider: string | null;
  baseUrl: string | null;
  model: string | null;
  hasApiKey: boolean;
  quotaTokens: number;
}

export interface UserSettingsResponse extends GlobalSettings {
  llm: LlmSettings;
}

const DEFAULT_SETTINGS: GlobalSettings = {
  default_cli: 'claude',
  cli_settings: {
    claude: { model: getDefaultModelForCli('claude') },
    codex: { model: getDefaultModelForCli('codex') },
    cursor: { model: getDefaultModelForCli('cursor') },
    qwen: { model: getDefaultModelForCli('qwen') },
    glm: { model: getDefaultModelForCli('glm') },
  },
};

function defaultQuota(): number {
  const configured = Number(process.env.DEFAULT_USER_QUOTA_TOKENS);
  return Number.isFinite(configured) && configured > 0 ? configured : 200_000;
}

export function normalizeCliSettings(settings: unknown): CLISettings | undefined {
  if (!settings || typeof settings !== 'object') return undefined;

  const normalized: CLISettings = {};
  for (const [cli, config] of Object.entries(settings)) {
    if (config && typeof config === 'object') {
      const entry = { ...(config as Record<string, unknown>) };
      // Never accept ciphertext from the client; keys are encrypted server-side.
      delete entry.apiKeyEnc;
      const model = entry.model as string | undefined;
      if (model) entry.model = normalizeModelId(cli, model);
      normalized[cli] = entry;
    }
  }
  return normalized;
}

async function getOrCreateRow(userId: string) {
  return prisma.userSettings.upsert({
    where: { userId },
    create: {
      userId,
      defaultCli: DEFAULT_SETTINGS.default_cli,
      settingsJson: JSON.stringify({ cli_settings: DEFAULT_SETTINGS.cli_settings }),
      quotaTokens: defaultQuota(),
    },
    update: {},
  });
}

function parseSettingsJson(raw: string): { cli_settings?: CLISettings } {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function sanitizeCliSettings(settings: CLISettings): CLISettings {
  const result: CLISettings = {};
  for (const [cli, config] of Object.entries(settings)) {
    const entry = { ...config };
    entry.hasApiKey = typeof entry.apiKeyEnc === 'string' && entry.apiKeyEnc.length > 0;
    delete entry.apiKeyEnc;
    delete entry.apiKey;
    result[cli] = entry;
  }
  return result;
}


function toGlobalSettings(row: Awaited<ReturnType<typeof getOrCreateRow>>): GlobalSettings {
  const parsed = parseSettingsJson(row.settingsJson);
  return {
    default_cli: row.defaultCli || DEFAULT_SETTINGS.default_cli,
    cli_settings: sanitizeCliSettings({
      ...DEFAULT_SETTINGS.cli_settings,
      ...(parsed.cli_settings ?? {}),
    }),
  };
}

export async function loadGlobalSettings(userId?: string | null): Promise<GlobalSettings> {
  if (!userId) return DEFAULT_SETTINGS;
  const row = await getOrCreateRow(userId);
  return toGlobalSettings(row);
}

export async function updateGlobalSettings(
  userId: string,
  partial: Partial<GlobalSettings>,
): Promise<GlobalSettings> {
  const row = await getOrCreateRow(userId);
  const parsed = parseSettingsJson(row.settingsJson);
  const cliSettings = normalizeCliSettings(partial.cli_settings);

  const nextCliSettings: CLISettings = { ...(parsed.cli_settings ?? {}) };
  if (cliSettings) {
    for (const [cli, config] of Object.entries(cliSettings)) {
      const merged = { ...(nextCliSettings[cli] ?? {}), ...config };
      if (typeof config.apiKey === 'string') {
        const trimmed = config.apiKey.trim();
        if (trimmed) {
          merged.apiKeyEnc = encrypt(trimmed);
        } else {
          delete merged.apiKeyEnc;
        }
      } else if (config.apiKey === null) {
        delete merged.apiKeyEnc;
      }
      delete merged.apiKey;
      nextCliSettings[cli] = merged;
    }
  }

  const defaultCli = partial.default_cli ?? row.defaultCli ?? DEFAULT_SETTINGS.default_cli;

  await prisma.userSettings.update({
    where: { userId },
    data: {
      defaultCli,
      settingsJson: JSON.stringify({ cli_settings: nextCliSettings }),
    },
  });

  return {
    default_cli: defaultCli,
    cli_settings: sanitizeCliSettings({
      ...DEFAULT_SETTINGS.cli_settings,
      ...nextCliSettings,
    }),
  };
}

export async function getUserSettings(userId: string): Promise<UserSettingsResponse> {
  const row = await getOrCreateRow(userId);
  const global = toGlobalSettings(row);
  return {
    ...global,
    llm: {
      provider: row.llmProvider,
      baseUrl: row.llmBaseUrl,
      model: row.llmModel,
      hasApiKey: Boolean(row.llmApiKeyEnc),
      quotaTokens: row.quotaTokens,
    },
  };
}

export interface UpdateLlmSettingsInput {
  provider?: string | null;
  baseUrl?: string | null;
  model?: string | null;
  apiKey?: string | null;
  quotaTokens?: number | null;
}

export async function updateUserLlmSettings(
  userId: string,
  input: UpdateLlmSettingsInput,
): Promise<LlmSettings> {
  await getOrCreateRow(userId);

  const data: Record<string, unknown> = {};
  if (input.provider !== undefined) data.llmProvider = input.provider || null;
  if (input.baseUrl !== undefined) data.llmBaseUrl = input.baseUrl || null;
  if (input.model !== undefined) data.llmModel = input.model || null;
  if (input.apiKey !== undefined) {
    data.llmApiKeyEnc = input.apiKey ? encrypt(input.apiKey) : null;
  }
  if (typeof input.quotaTokens === 'number' && input.quotaTokens >= 0) {
    data.quotaTokens = Math.floor(input.quotaTokens);
  }

  const row = await prisma.userSettings.update({ where: { userId }, data });

  return {
    provider: row.llmProvider,
    baseUrl: row.llmBaseUrl,
    model: row.llmModel,
    hasApiKey: Boolean(row.llmApiKeyEnc),
    quotaTokens: row.quotaTokens,
  };
}

export interface ResolvedLlmConfig {
  provider: string;
  baseUrl: string | null;
  model: string | null;
  apiKey: string;
  source: 'byok' | 'server';
  quotaTokens: number;
}

const CLI_PROVIDER_DEFAULTS: Record<string, { provider: string; baseUrl?: string }> = {
  claude: { provider: 'anthropic' },
  codex: { provider: 'openai' },
  cursor: { provider: 'openrouter' },
  qwen: {
    provider: 'openai-compatible',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  },
  glm: { provider: 'openai-compatible', baseUrl: 'https://api.z.ai/api/paas/v4' },
  gemini: {
    provider: 'openai-compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  },
};

function resolveCliByok(
  row: Awaited<ReturnType<typeof getOrCreateRow>>,
  cliSource?: string | null,
): ResolvedLlmConfig | null {
  const parsed = parseSettingsJson(row.settingsJson);
  const cli = (cliSource || row.defaultCli || 'claude').toLowerCase();
  const config = parsed.cli_settings?.[cli];
  if (!config) return null;

  const encrypted = config.apiKeyEnc;
  if (typeof encrypted !== 'string' || !encrypted) return null;

  let apiKey: string;
  try {
    apiKey = decrypt(encrypted);
  } catch {
    return null;
  }

  const defaults = CLI_PROVIDER_DEFAULTS[cli];
  if (!defaults) return null;

  return {
    provider: defaults.provider,
    baseUrl: defaults.baseUrl ?? null,
    model: typeof config.model === 'string' ? config.model : null,
    apiKey,
    source: 'byok',
    quotaTokens: row.quotaTokens,
  };
}

export async function resolveUserLlmConfig(
  userId: string,
  cliSource?: string | null,
): Promise<ResolvedLlmConfig | null> {
  const row = await getOrCreateRow(userId);

  const cliByok = resolveCliByok(row, cliSource);
  if (cliByok) return cliByok;

  if (row.llmApiKeyEnc) {
    return {
      provider: row.llmProvider || process.env.LLM_PROVIDER || 'openrouter',
      baseUrl: row.llmBaseUrl || null,
      model: row.llmModel || process.env.LLM_MODEL || null,
      apiKey: decrypt(row.llmApiKeyEnc),
      source: 'byok',
      quotaTokens: row.quotaTokens,
    };
  }

  const serverKey = process.env.LLM_API_KEY;
  if (!serverKey) return null;

  return {
    provider: process.env.LLM_PROVIDER || 'openrouter',
    baseUrl: process.env.LLM_BASE_URL || null,
    model: process.env.LLM_MODEL || null,
    apiKey: serverKey,
    source: 'server',
    quotaTokens: row.quotaTokens,
  };
}

/** Normalizes legacy plaintext values written before encryption was introduced. */
export function readStoredSecret(value: string | null): string | null {
  if (!value) return null;
  return isEncrypted(value) ? decrypt(value) : value;
}
