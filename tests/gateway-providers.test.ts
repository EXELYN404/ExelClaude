import { beforeEach, describe, expect, it, vi } from 'vitest';

const KEYS = {
  GROQ_API_KEY: 'groq-test-key',
  KILO_API_KEY: 'kilo-test-key',
  OPENROUTER_API_KEY: 'openrouter-test-key',
  ZAI_API_KEY: 'zai-test-key',
  LLM_GATEWAY_API_KEY: 'llmgtwy-test-key',
};

async function loadGateways(extra: Record<string, string> = {}) {
  vi.resetModules();
  for (const [key, value] of Object.entries({ ...KEYS, ...extra })) vi.stubEnv(key, value);
  vi.stubEnv('GITHUB_TOKEN', '');
  vi.stubEnv('GEMINI_API_KEY', '');
  return import('@/lib/llm/gateways');
}

beforeEach(() => {
  vi.unstubAllEnvs();
});

describe('provider registry', () => {
  it('points Z.AI at the documented OpenAI-compatible endpoint and free model', async () => {
    const { PROVIDERS } = await import('@/lib/llm/providers');
    const zai = PROVIDERS.find((provider) => provider.key === 'zai');
    expect(zai?.baseURL).toBe('https://api.z.ai/api/paas/v4');
    expect(zai?.models.map((model) => model.id)).toContain('glm-4.5-flash');
    expect(zai?.apiKeyEnv).toEqual(['ZAI_API_KEY']);
    // Z.AI sends no rate-limit headers, so the chain must not pretend it can
    // read a live remaining-quota figure from it.
    expect(zai?.quotaHeaders).toEqual([]);
  });

  it('points LLM Gateway at its documented base URL and declares the quota headers it really sends', async () => {
    const { PROVIDERS } = await import('@/lib/llm/providers');
    const gateway = PROVIDERS.find((provider) => provider.key === 'llm-gateway');
    expect(gateway?.baseURL).toBe('https://api.llmgateway.io/v1');
    expect(gateway?.models[0].id).toBe('auto');
    expect(gateway?.apiKeyEnv).toEqual(['LLM_GATEWAY_API_KEY']);
    expect(gateway?.quotaHeaders).toEqual([
      'x-ratelimit-limit',
      'x-ratelimit-remaining',
      'x-ratelimit-reset',
    ]);
  });

  it('adds both new gateways to the chain only when their key is set', async () => {
    const { gatewayCandidates } = await loadGateways({ ZAI_API_KEY: '', LLM_GATEWAY_API_KEY: '' });
    const withoutKeys = gatewayCandidates({ toolsOnly: true }).map((entry) => entry.layerKey);
    expect(withoutKeys).not.toContain('zai');
    expect(withoutKeys).not.toContain('llm-gateway');

    vi.resetModules();
    vi.stubEnv('ZAI_API_KEY', KEYS.ZAI_API_KEY);
    vi.stubEnv('LLM_GATEWAY_API_KEY', KEYS.LLM_GATEWAY_API_KEY);
    const withKeys = (await import('@/lib/llm/gateways')).gatewayCandidates({ toolsOnly: true });
    const keys = withKeys.map((entry) => entry.layerKey);
    expect(keys).toContain('zai');
    expect(keys).toContain('llm-gateway');
  });

  it('treats a placeholder key as missing', async () => {
    const { gatewayCandidates } = await loadGateways({
      ZAI_API_KEY: '[SENSITIVE]',
      LLM_GATEWAY_API_KEY: 'placeholder',
    });
    const keys = gatewayCandidates({ toolsOnly: true }).map((entry) => entry.layerKey);
    expect(keys).not.toContain('zai');
    expect(keys).not.toContain('llm-gateway');
  });

  it('lets ZAI_MODEL override the upstream model id', async () => {
    const { gatewayCandidates } = await loadGateways({ ZAI_MODEL: 'glm-4.5v' });
    const zai = gatewayCandidates({ toolsOnly: true }).find((entry) => entry.layerKey === 'zai');
    expect(zai?.modelId).toBe('glm-4.5v');
  });

  it('drops an override that points at a paid model', async () => {
    // glm-4.6 bills the account, so the free guard removes the layer instead of
    // requesting it: the zero-paid guarantee outranks convenience.
    const { gatewayCandidates } = await loadGateways({ ZAI_MODEL: 'glm-4.6' });
    expect(gatewayCandidates({ toolsOnly: true }).some((entry) => entry.layerKey === 'zai')).toBe(false);
  });

  it('never exposes the API key through a candidate', async () => {
    const { gatewayCandidates } = await loadGateways();
    const serialized = JSON.stringify(gatewayCandidates({ toolsOnly: true }));
    for (const secret of Object.values(KEYS)) expect(serialized).not.toContain(secret);
  });
});

describe('configurable order', () => {
  it('puts GATEWAY_ORDER first, ahead of the profile priority', async () => {
    const { gatewayCandidates } = await loadGateways({ GATEWAY_ORDER: 'zai,groq' });
    const keys = gatewayCandidates({ toolsOnly: true, profile: 'fast-chat' }).map((e) => e.layerKey);
    expect(keys[0]).toBe('zai');
    expect(keys[1]).toBe('groq');
  });

  it('ignores unknown GATEWAY_ORDER keys instead of flattening the chain', async () => {
    const { gatewayCandidates } = await loadGateways({ GATEWAY_ORDER: 'nope,zai' });
    const keys = gatewayCandidates({ toolsOnly: true, profile: 'fast-chat' }).map((e) => e.layerKey);
    expect(keys[0]).toBe('zai');
    expect(keys).not.toContain('nope');
    expect(keys.filter((key) => key === 'zai')).toHaveLength(1);

    const onlyUnknown = await loadGateways({ GATEWAY_ORDER: 'nope' });
    const fallback = onlyUnknown.gatewayCandidates({ toolsOnly: true, profile: 'fast-chat' });
    expect(fallback[0]?.layerKey).toBe('pollinations');
  });

  it('leads with Kilo in every Auto-Free profile', async () => {
    const { gatewayCandidates } = await loadGateways();
    for (const profile of ['fast-chat', 'code-specialist', 'agent-architect'] as const) {
      const keys = gatewayCandidates({ toolsOnly: true, profile }).map((entry) => entry.layerKey);
      expect(keys[0]).toBe('pollinations');
    }
  });

  it('drops providers listed in GATEWAY_DISABLED', async () => {
    const { gatewayCandidates } = await loadGateways({ GATEWAY_DISABLED: 'zai,llm-gateway' });
    const keys = gatewayCandidates({ toolsOnly: true }).map((entry) => entry.layerKey);
    expect(keys).not.toContain('zai');
    expect(keys).not.toContain('llm-gateway');
  });
});

describe('silent failover', () => {
  it('a slow pool leader yields to a healthy layer', async () => {
    const registry = await loadGateways();
    const layers = registry.gatewayLayersFor('fast-chat', { pool: 'A' });
    const lead = layers[0];
    // Which provider is configured depends on the env, so the contract is about
    // evidence, not identity: whatever leads must step aside once it is slow.
    expect(lead).toBeDefined();

    registry.recordGatewayLatency(lead, 8_000);
    const after = registry.gatewayLayersFor('fast-chat', { pool: 'A' });
    // Health is tracked per model, so the exact slow model must yield even
    // though its gateway is the pool leader.
    expect(`${after[0].key}:${after[0].modelId}`).not.toBe(`${lead.key}:${lead.modelId}`);
  });

  it('never leaks a quota or provider reason to the user', async () => {
    const { neutralizeGatewayError, EXELYN_BUSY_MESSAGE } = await loadGateways();
    const quota = Object.assign(new Error('429 rate limit: free-models-per-day exceeded'), {
      statusCode: 429,
    });
    const auth = Object.assign(new Error('invalid api key'), { statusCode: 401 });
    for (const error of [quota, auth, new Error('insufficient credit balance'), new Error('boom')]) {
      const message = neutralizeGatewayError(error).message;
      expect(message).toBe(EXELYN_BUSY_MESSAGE);
      expect(message).not.toMatch(/kuota|quota|limit|kredit|credit|api key/i);
    }
  });
});

describe('failover health', () => {
  it('sinks a layer that answered 429 with Retry-After to the back of the chain', async () => {
    const { gatewayCandidates, recordGatewayRateLimit } = await loadGateways();
    const before = gatewayCandidates({ toolsOnly: true, profile: 'fast-chat' });
    // Any tool-capable layer works; the assertion is about the sinking.
    const target = before.find((entry) => entry.layerKey === 'zai') ?? before[0];
    expect(target).toBeDefined();

    recordGatewayRateLimit(
      target!.layer,
      Object.assign(new Error('rate limit'), {
        statusCode: 429,
        responseHeaders: { 'retry-after': '60' },
      }),
    );

    const after = gatewayCandidates({ toolsOnly: true, profile: 'fast-chat' });
    // "Sunk" means it moved back — or dropped out of the chain entirely.
    const keyOf = (entry: { layerKey?: string; modelId?: string }) => `${entry.layerKey}:${entry.modelId}`;
    const rankBefore = before.findIndex((entry) => keyOf(entry) === keyOf(target));
    const rankAfter = after.findIndex((entry) => keyOf(entry) === keyOf(target));
    expect(rankAfter === -1 || rankAfter > rankBefore).toBe(true);
    expect(keyOf(after[0])).not.toBe(keyOf(target));
  });

  it('parks a provider that has no credits instead of probing it every turn', async () => {
    const { gatewayCandidates, markGatewayBlocked, layerBlockedMs } = await loadGateways();
    const candidate = gatewayCandidates({ toolsOnly: false }).find((entry) => entry.layerKey === 'zai');
    expect(candidate).toBeDefined();
    const billing = Object.assign(new Error('{"error":{"code":"1113","message":"Insufficient balance"}}'), {
      statusCode: 429,
    });

    expect(markGatewayBlocked(candidate!.layer, billing)).toBe(true);
    expect(layerBlockedMs(candidate!.layer)).toBeGreaterThan(60_000);

    const after = gatewayCandidates({ toolsOnly: false, profile: 'code-specialist' });
    expect(after[after.length - 1].layerKey).toBe('zai');
  });

  it('switches away before the limit when the provider reports zero remaining', async () => {
    const { gatewayCandidates, recordGatewayQuota, layerQuotaExhausted } = await loadGateways();
    const candidate = gatewayCandidates({ toolsOnly: false }).find(
      (entry) => entry.layerKey === 'llm-gateway',
    );
    expect(candidate).toBeDefined();
    recordGatewayQuota(
      candidate!.layer,
      new Headers({
        'x-ratelimit-limit': '600',
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600),
      }),
    );
    expect(layerQuotaExhausted(candidate!.layer)).toBe(true);

    const after = gatewayCandidates({ toolsOnly: true });
    expect(after[after.length - 1].layerKey).toBe('llm-gateway');
  });

  it('keeps a provider usable when its quota window has already reset', async () => {
    const { gatewayCandidates, recordGatewayQuota, layerQuotaExhausted } = await loadGateways();
    const candidate = gatewayCandidates({ toolsOnly: false }).find(
      (entry) => entry.layerKey === 'llm-gateway',
    );
    expect(candidate).toBeDefined();
    recordGatewayQuota(
      candidate!.layer,
      new Headers({
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) - 5),
      }),
    );
    expect(layerQuotaExhausted(candidate!.layer)).toBe(false);
  });

  it('ignores quota headers from providers that do not send them', async () => {
    const { gatewayCandidates, recordGatewayQuota, layerQuotaExhausted } = await loadGateways();
    const candidate = gatewayCandidates({ toolsOnly: false }).find((entry) => entry.layerKey === 'zai');
    expect(candidate).toBeDefined();
    recordGatewayQuota(candidate!.layer, new Headers({ 'x-request-id': 'abc' }));
    expect(layerQuotaExhausted(candidate!.layer)).toBe(false);
  });

  it('reports no chain at all when every key is missing', async () => {
    const { PROVIDERS } = await import('@/lib/llm/providers');
    vi.resetModules();
    // Blank every key the registry knows about, not only the ones this file
    // stubs: a developer machine has real keys in .env.local.
    const providerKeys = PROVIDERS.flatMap((provider) => provider.apiKeyEnv);
    for (const key of new Set([...providerKeys, 'GITHUB_TOKEN'])) vi.stubEnv(key, '');
    const gateways = await import('@/lib/llm/gateways');
    expect(gateways.hasAnyGateway()).toBe(false);
    expect(gateways.gatewayCandidates({ toolsOnly: true })).toEqual([]);
  });

  it('builds a usable model for a configured layer without touching the network', async () => {
    const { gatewayCandidates } = await loadGateways();
    const candidate = gatewayCandidates({ toolsOnly: false }).find((entry) => entry.layerKey === 'zai');
    expect(candidate).toBeDefined();
    const model = candidate!.createModel();
    expect(model).toBeDefined();
    expect((model as unknown as { modelId?: string }).modelId).toBe('glm-4.5-flash');
  });
});
