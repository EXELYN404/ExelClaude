import { geminiProvider } from './gemini';
import { githubModelsProvider } from './github-models';
import { groqProvider } from './groq';
import { kiloProvider } from './kilo';
import { llmGatewayProvider } from './llm-gateway';
import { openRouterProvider } from './openrouter';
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
  groqProvider,
  kiloProvider,
  geminiProvider,
  githubModelsProvider,
  zaiProvider,
  llmGatewayProvider,
  openRouterProvider,
];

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
