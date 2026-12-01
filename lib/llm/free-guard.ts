import { OPENCODE_ZEN_FREE_MODELS } from './providers/opencode-zen';
import { POLLINATIONS_FREE_TEXT_MODELS } from './providers/pollinations';
import { providerByKey } from './providers';

/**
 * Zero-paid guarantee. Every model id that can leave this server passes through
 * here first; a paid id never becomes a routing layer, so a request to a billed
 * endpoint is impossible rather than merely unlikely.
 */

export class PaidModelBlockedError extends Error {
  constructor(providerKey: string) {
    super(`Blocked a non-free model for provider "${providerKey}"`);
    this.name = 'PaidModelBlockedError';
  }
}

const OPENROUTER_FREE = 'openrouter/free';

export function isFreeModelId(providerKey: string, modelId: string): boolean {
  const id = modelId.trim().toLowerCase();
  if (!id) return false;
  switch (providerKey) {
    case 'openrouter':
      // Either the free router or an explicit `:free` variant. A bare paid id is
      // never accepted, however it arrived here.
      return id === OPENROUTER_FREE || id.endsWith(':free') || id.startsWith('openrouter/free');
    case 'pollinations':
      // 'openai' and 'deepseek' bill the paid balance.
      return (POLLINATIONS_FREE_TEXT_MODELS as readonly string[]).includes(id);
    case 'opencode-zen':
      return (OPENCODE_ZEN_FREE_MODELS as readonly string[]).includes(id);
    case 'kilo':
      return id === 'kilo-auto/free';
    case 'llm-gateway':
      return id === 'auto';
    default: {
      // Every other provider is a free-tier endpoint; the declared list is the
      // allowlist, so an undeclared (possibly billed) id is rejected.
      const provider = providerByKey(providerKey);
      if (!provider) return false;
      return provider.models.some((model) => model.id.trim().toLowerCase() === id);
    }
  }
}

export function assertFreeModelId(providerKey: string, modelId: string): void {
  if (!isFreeModelId(providerKey, modelId)) throw new PaidModelBlockedError(providerKey);
}
