import 'server-only';

import { prisma } from '@/lib/db/client';
import { decrypt, encrypt, isEncrypted } from '@/lib/crypto';
import {
  AUTO_FREE_MODEL_ID,
  DAILY_TOKEN_LIMIT,
  OPENROUTER_BASE_URL,
} from '@/lib/llm/openrouter';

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
  dailyLimit: number;
  builtInAvailable: boolean;
}

export interface UserSettingsResponse extends GlobalSettings {
  llm: LlmSettings;
}

const DEFAULT_SETTINGS: GlobalSettings = {
  default_cli: 'openrouter',
  cli_settings: {
    openrouter: { model: AUTO_FREE_MODEL_ID },
  },
};

function hasBuiltInKey(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY?.trim());
}

export function normalizeCliSettings(settings: unknown): CLISettings | undefined {
  if (!settings || typeof settings !== 'object') return undefined;

  const normalized: CLISettings = {};
  for (const [cli, config] of Object.entries(settings)) {
    if (cli !== 'openrouter') continue;
    if (config && typeof config === 'object') {
      const entry = { ...(config as Record<string, unknown>) };
      // Never accept ciphertext from the client; keys are encrypted server-side.
      delete entry.apiKeyEnc;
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
      llmProvider: 'openrouter',
      llmBaseUrl: OPENROUTER_BASE_URL,
      llmModel: AUTO_FREE_MODEL_ID,
      quotaTokens: DAILY_TOKEN_LIMIT,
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
    if (cli !== 'openrouter') continue;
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
    default_cli: DEFAULT_SETTINGS.default_cli,
    cli_settings: sanitizeCliSettings({
      ...DEFAULT_SETTINGS.cli_settings,
      ...(parsed.cli_settings?.openrouter ? { openrouter: parsed.cli_settings.openrouter } : {}),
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

  const nextCliSettings: CLISettings = {
    ...(parsed.cli_settings?.openrouter ? { openrouter: parsed.cli_settings.openrouter } : {}),
  };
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

  await prisma.userSettings.update({
    where: { userId },
    data: {
      defaultCli: DEFAULT_SETTINGS.default_cli,
      settingsJson: JSON.stringify({ cli_settings: nextCliSettings }),
    },
  });

  return {
    default_cli: DEFAULT_SETTINGS.default_cli,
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
      provider: 'openrouter',
      baseUrl: OPENROUTER_BASE_URL,
      model: row.llmModel || AUTO_FREE_MODEL_ID,
      hasApiKey: Boolean(row.llmApiKeyEnc),
      quotaTokens: DAILY_TOKEN_LIMIT,
      dailyLimit: DAILY_TOKEN_LIMIT,
      builtInAvailable: hasBuiltInKey(),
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

  const data: Record<string, unknown> = {
    llmProvider: 'openrouter',
    llmBaseUrl: OPENROUTER_BASE_URL,
  };
  if (input.model !== undefined) data.llmModel = input.model || AUTO_FREE_MODEL_ID;
  if (input.apiKey !== undefined) {
    const trimmed = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
    if (trimmed && !trimmed.startsWith('sk-or-')) {
      throw new Error('Invalid OpenRouter API key. Keys start with "sk-or-".');
    }
    data.llmApiKeyEnc = trimmed ? encrypt(trimmed) : null;
  }

  const row = await prisma.userSettings.update({ where: { userId }, data });

  return {
    provider: 'openrouter',
    baseUrl: OPENROUTER_BASE_URL,
    model: row.llmModel || AUTO_FREE_MODEL_ID,
    hasApiKey: Boolean(row.llmApiKeyEnc),
    quotaTokens: DAILY_TOKEN_LIMIT,
    dailyLimit: DAILY_TOKEN_LIMIT,
    builtInAvailable: hasBuiltInKey(),
  };
}

export interface ResolvedLlmConfig {
  provider: 'openrouter';
  baseUrl: string;
  model: string | null;
  apiKey: string;
  source: 'byok' | 'server';
  quotaTokens: number;
}

function decryptCandidate(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  try {
    return decrypt(value);
  } catch {
    return null;
  }
}

export async function resolveUserLlmConfig(
  userId: string,
  _cliSource?: string | null,
): Promise<ResolvedLlmConfig | null> {
  const row = await getOrCreateRow(userId);
  const parsed = parseSettingsJson(row.settingsJson);

  // BYOK: the primary field plus legacy per-profile OpenRouter keys.
  const byokCandidates = [
    row.llmApiKeyEnc,
    parsed.cli_settings?.openrouter?.apiKeyEnc,
    parsed.cli_settings?.cursor?.apiKeyEnc,
  ];
  for (const candidate of byokCandidates) {
    const apiKey = decryptCandidate(candidate);
    if (apiKey) {
      return {
        provider: 'openrouter',
        baseUrl: OPENROUTER_BASE_URL,
        model: row.llmModel || AUTO_FREE_MODEL_ID,
        apiKey,
        source: 'byok',
        quotaTokens: DAILY_TOKEN_LIMIT,
      };
    }
  }

  const serverKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!serverKey) return null;

  return {
    provider: 'openrouter',
    baseUrl: OPENROUTER_BASE_URL,
    model: row.llmModel || AUTO_FREE_MODEL_ID,
    apiKey: serverKey,
    source: 'server',
    quotaTokens: DAILY_TOKEN_LIMIT,
  };
}

/** Normalizes legacy plaintext values written before encryption was introduced. */
export function readStoredSecret(value: string | null): string | null {
  if (!value) return null;
  return isEncrypted(value) ? decrypt(value) : value;
}
