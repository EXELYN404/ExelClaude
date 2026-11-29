import 'server-only';

import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import type { ResolvedLlmConfig } from '@/lib/services/settings';

export interface ResolvedModel {
  model: LanguageModel;
  provider: string;
  modelId: string;
  source: 'byok' | 'server';
  quotaTokens: number;
}

const DEFAULT_MODEL_BY_PROVIDER: Record<string, string> = {
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-5',
  openrouter: 'anthropic/claude-sonnet-4.5',
  groq: 'llama-3.3-70b-versatile',
};

function normalizeProvider(provider: string): string {
  const value = provider.toLowerCase();
  if (value.includes('anthropic')) return 'anthropic';
  if (value.includes('openai') && !value.includes('compatible')) return 'openai';
  if (value.includes('openrouter')) return 'openrouter';
  return value;
}

function mapModelId(provider: string, modelId: string): string {
  if (provider === 'anthropic') {
    return modelId.includes('/') ? modelId.split('/').pop() ?? modelId : modelId;
  }
  if (provider === 'openai') {
    return modelId.startsWith('openai/') ? modelId.slice('openai/'.length) : modelId;
  }
  if (provider === 'openrouter' && !modelId.includes('/')) {
    if (modelId.startsWith('claude')) return `anthropic/${modelId}`;
    if (modelId.startsWith('gpt') || modelId.startsWith('o1') || modelId.startsWith('o3')) {
      return `openai/${modelId}`;
    }
    if (modelId.startsWith('gemini')) return `google/${modelId}`;
    if (modelId.startsWith('qwen')) return `qwen/${modelId}`;
  }
  return modelId;
}

function resolveModelId(config: ResolvedLlmConfig, requestedModel?: string | null): string {
  const provider = normalizeProvider(config.provider);
  if (requestedModel) return mapModelId(provider, requestedModel);
  if (config.model) return mapModelId(provider, config.model);
  return DEFAULT_MODEL_BY_PROVIDER[provider] || 'gpt-5';
}

export function buildLanguageModel(
  config: ResolvedLlmConfig,
  requestedModel?: string | null,
): ResolvedModel {
  const provider = normalizeProvider(config.provider);
  const modelId = resolveModelId(config, requestedModel);

  let model: LanguageModel;
  switch (provider) {
    case 'anthropic': {
      const anthropic = createAnthropic({
        apiKey: config.apiKey,
        ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
      });
      model = anthropic(modelId);
      break;
    }
    case 'openai': {
      const openai = createOpenAI({
        apiKey: config.apiKey,
        ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
      });
      model = openai(modelId);
      break;
    }
    case 'openrouter': {
      const openrouter = createOpenAICompatible({
        name: 'openrouter',
        baseURL: config.baseUrl || 'https://openrouter.ai/api/v1',
        apiKey: config.apiKey,
        headers: {
          'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'https://exelyn.ai',
          'X-Title': 'EXELYN AI',
        },
      });
      model = openrouter.chatModel(modelId);
      break;
    }
    default: {
      const compatible = createOpenAICompatible({
        name: provider,
        baseURL: config.baseUrl || 'https://api.openai.com/v1',
        apiKey: config.apiKey,
      });
      model = compatible.chatModel(modelId);
      break;
    }
  }

  return {
    model,
    provider,
    modelId,
    source: config.source,
    quotaTokens: config.quotaTokens,
  };
}
