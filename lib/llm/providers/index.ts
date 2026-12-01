import { cerebrasProvider } from './cerebras';
import { cloudflareProvider } from './cloudflare';
import { geminiProvider } from './gemini';
import { githubModelsProvider } from './github-models';
import { groqProvider } from './groq';
import { hfSpaceProvider } from './hf-space';
import { kiloProvider } from './kilo';
import { llmGatewayProvider } from './llm-gateway';
import { nvidiaProvider } from './nvidia';
import { opencodeZenProvider } from './opencode-zen';
import { openRouterProvider } from './openrouter';
import { pollinationsProvider } from './pollinations';
import { sambanovaProvider } from './sambanova';
import type { GatewayProvider } from './types';
import { zaiProvider } from './zai';

export type { GatewayProvider, ProviderModelSpec } from './types';

/**
 * Registration order of every upstream the branded model can use. A provider
 * only enters the chain when its key is present, and the per-task order lives
 * in `BRAIN_PRIORITY` (`lib/llm/task-intent.ts`), overridable at deploy time
 * with `GATEWAY_ORDER`.
 */
export const PROVIDERS: GatewayProvider[] = [
  opencodeZenProvider,
  pollinationsProvider,
  hfSpaceProvider,
  groqProvider,
  cloudflareProvider,
  cerebrasProvider,
  nvidiaProvider,
  sambanovaProvider,
  kiloProvider,
  geminiProvider,
  githubModelsProvider,
  zaiProvider,
  llmGatewayProvider,
  openRouterProvider,
];

/**
 * Every upstream model the Auto-Free tier can route to. Usage accounting uses
 * this to know that a served model is free even when the OpenRouter catalog
 * does not list it.
 */
export const FREE_TIER_MODEL_IDS: ReadonlySet<string> = new Set(
  PROVIDERS.flatMap((provider) => provider.models.map((model) => model.id)),
);

/** `GATEWAY_ORDER=zai,groq` — a comma list of provider keys, trimmed, lowercased. */
export function parseProviderList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

export function providerByKey(key: string): GatewayProvider | undefined {
  return PROVIDERS.find((provider) => provider.key === key);
}
