import 'server-only';

import type { LanguageModel } from 'ai';
import type { ResolvedLlmConfig } from '@/lib/services/settings';
import {
  AUTO_FREE_MODEL_ID,
  createOpenRouterModel,
  type ModelHeaderInfo,
} from './openrouter';
import { EXELYN_FREE_MODEL_ID, createExelynFreeModel, hasExelynFreeKey } from './exelyn-free';

export interface ResolvedModel {
  model: LanguageModel;
  provider: 'openrouter';
  modelId: string;
  source: 'byok' | 'server';
}

export function buildLanguageModel(
  config: ResolvedLlmConfig,
  modelId?: string | null,
  onHeaders?: (info: ModelHeaderInfo) => void,
): ResolvedModel {
  const resolvedModelId = modelId?.trim() || config.model?.trim() || AUTO_FREE_MODEL_ID;

  if (resolvedModelId === EXELYN_FREE_MODEL_ID && hasExelynFreeKey()) {
    return {
      model: createExelynFreeModel(),
      provider: 'openrouter',
      modelId: EXELYN_FREE_MODEL_ID,
      source: 'server',
    };
  }

  const model = createOpenRouterModel(config.apiKey, resolvedModelId, onHeaders);

  return {
    model,
    provider: 'openrouter',
    modelId: resolvedModelId,
    source: config.source,
  };
}
