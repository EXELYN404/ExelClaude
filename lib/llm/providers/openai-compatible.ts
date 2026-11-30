import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import type { GatewayProvider } from './types';

/**
 * Every upstream EXELYN talks to speaks the OpenAI chat-completions dialect, so
 * one factory covers them. The wrapper exists for two provider-specific needs
 * that the SDK has no first-class option for:
 *
 * - `extraBody`: fields that must ride along on every request (Z.AI's
 *   `thinking: disabled` turns a 20s reasoning detour into a ~1.5s answer).
 * - `onResponse`: the only place the raw quota headers are visible, so the
 *   caller can pace the chain from real numbers instead of guessing.
 */
export function createCompatModel(options: {
  baseURL: string;
  apiKey: string;
  modelId: string;
  headers?: Record<string, string>;
  extraBody?: Record<string, unknown>;
  onResponse?: (headers: Headers) => void;
}): LanguageModel {
  const { baseURL, apiKey, modelId, headers, extraBody, onResponse } = options;

  const fetchWithHooks: typeof fetch = async (input, init) => {
    let nextInit = init;
    if (extraBody && typeof init?.body === 'string') {
      try {
        const parsed = JSON.parse(init.body) as Record<string, unknown>;
        nextInit = { ...init, body: JSON.stringify({ ...parsed, ...extraBody }) };
      } catch {
        // Not JSON (should not happen for chat completions): send it untouched.
      }
    }
    const response = await fetch(input, nextInit);
    try {
      onResponse?.(response.headers);
    } catch {
      // Telemetry must never break a request.
    }
    return response;
  };

  return createOpenAI({
    baseURL,
    apiKey,
    name: 'exelyn-free',
    fetch: fetchWithHooks,
    ...(headers ? { headers } : {}),
  }).chat(modelId);
}

export function modelForProvider(
  provider: GatewayProvider,
  modelId: string,
  apiKey: string,
  onResponse: (headers: Headers) => void,
): LanguageModel {
  if (provider.createModel) return provider.createModel(modelId, apiKey, onResponse);
  return createCompatModel({
    baseURL: provider.baseURL,
    apiKey,
    modelId,
    headers: provider.headers,
    extraBody: provider.extraBody,
    onResponse,
  });
}
