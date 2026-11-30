import { beforeEach, describe, expect, it, vi } from 'vitest';

const ENV = {
  GROQ_API_KEY: 'groq-test',
  KILO_API_KEY: 'kilo-test',
  MISTRAL_API_KEY: 'mistral-test',
  OPENROUTER_API_KEY: 'openrouter-test',
  CLOUDFLARE_ACCOUNT_ID: 'cf-account',
  CLOUDFLARE_API_TOKEN: 'cf-token',
};

async function loadGateways() {
  vi.resetModules();
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  vi.stubEnv('GITHUB_TOKEN', '');
  return import('@/lib/llm/gateways');
}

beforeEach(() => {
  vi.unstubAllEnvs();
});

describe('gateway candidates', () => {
  it('offers several upstreams from one Groq key so a single 429 is not fatal', async () => {
    const { gatewayCandidates } = await loadGateways();
    const candidates = gatewayCandidates({ toolsOnly: true });
    const groqModels = candidates.filter((entry) => entry.layerKey === 'groq');
    expect(groqModels.length).toBeGreaterThan(1);
    expect(candidates.length).toBeGreaterThanOrEqual(6);
  });

  it('puts a vision-capable model first when the turn carries images', async () => {
    const { gatewayCandidates } = await loadGateways();
    vi.stubEnv('GEMINI_API_KEY', 'gemini-test');
    const candidates = gatewayCandidates({ toolsOnly: true, vision: true });
    expect(candidates[0].supportsVision).toBe(true);
    expect(candidates[0].layerKey).toBe('gemini');
  });

  it('treats a placeholder credential as unconfigured', async () => {
    const { gatewayCandidates } = await loadGateways();
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '[SENSITIVE]');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', '[SENSITIVE]');
    const layers = gatewayCandidates({ toolsOnly: true }).map((entry) => entry.layerKey);
    expect(layers).not.toContain('cloudflare');
  });

  it('sinks a layer that is serving its 429 window', async () => {
    const gateways = await loadGateways();
    const before = gateways.gatewayCandidates({ toolsOnly: true });
    const throttled = before[0];
    const layer = gateways.GATEWAY_LAYERS.find(
      (entry) => entry.key === throttled.layerKey && entry.modelId === throttled.modelId,
    );
    expect(layer).toBeDefined();

    gateways.recordGatewayRateLimit(layer!, { responseHeaders: { 'retry-after': '30' } });

    const after = gateways.gatewayCandidates({ toolsOnly: true });
    expect(after[0].modelId).not.toBe(throttled.modelId);
    expect(after.map((entry) => entry.modelId)).toContain(throttled.modelId);
    expect(gateways.layerCooldownMs(layer!)).toBeGreaterThan(0);
  });
});
