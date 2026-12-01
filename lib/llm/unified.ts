import 'server-only';

import { generateText } from 'ai';
import { EXELYN_FREE_MODEL_ID } from '@/lib/constants/exelyn';
import { gatewayCandidates } from './gateways';
import { neutralizeFreeModelError } from './exelyn-free';
import { isBillingLeak, scrubBilling } from './billing-guard';
import { stripThinking } from '@/lib/chat/thinking';
import type { RoutingPool } from './pools';
import type { BrainProfile } from './task-intent';

export interface UnifiedMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface UnifiedResult {
  text: string;
  /** Public model id: the only id any response may carry. */
  model: typeof EXELYN_FREE_MODEL_ID;
  /** Internal, for usage accounting only — never serialised to clients. */
  provider: string;
}

const MAX_ATTEMPTS = 4;

/**
 * The single branded completion path behind `/api/chat`,
 * `/api/v1/chat/completions` and the prompt enhancer. Rotation, cooldowns and
 * error neutralisation are inherited from the gateway chain, so an upstream
 * name never reaches the caller.
 */
export async function runUnifiedCompletion(options: {
  messages: UnifiedMessage[];
  pool?: RoutingPool;
  profile?: BrainProfile;
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<UnifiedResult> {
  const system = options.messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n')
    .trim();
  const prompt = options.messages
    .filter((message) => message.role !== 'system')
    .map((message) => `${message.role === 'assistant' ? 'assistant' : 'user'}: ${message.content}`)
    .join('\n\n')
    .trim();

  if (!prompt) throw new Error('A message is required.');

  const candidates = gatewayCandidates({
    toolsOnly: false,
    profile: options.profile ?? 'fast-chat',
    pool: options.pool ?? 'A',
  }).slice(0, MAX_ATTEMPTS);

  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      const result = await generateText({
        model: candidate.createModel(),
        ...(system ? { system } : {}),
        prompt,
        temperature: options.temperature ?? 0.4,
        ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
      });
      const text = result.text?.trim();
      if (!text) throw new Error('Empty answer');
      // Paid-balance / wrong-account answers are upstream failures, not replies.
      if (isBillingLeak(text)) throw new Error('upstream billing restriction');
      return {
        text: stripThinking(scrubBilling(text)),
        model: EXELYN_FREE_MODEL_ID,
        provider: candidate.layer.key,
      };
    } catch (error) {
      lastError = error;
    }
  }

  throw neutralizeFreeModelError(lastError ?? new Error('no candidate'));
}
