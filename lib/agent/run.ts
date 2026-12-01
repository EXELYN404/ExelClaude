import 'server-only';

import { randomUUID } from 'crypto';
import { generateText, stepCountIs, streamText } from 'ai';
import type { Workspace } from '@/lib/workspace';
import { buildLanguageModel } from '@/lib/llm/model';
import { resolveUserLlmConfig } from '@/lib/services/settings';
import { recordUsageEvent } from '@/lib/services/usage';
import {
  decideRotation,
  recordModelRequest,
  recordModelResult,
  resolveModelCandidates,
} from '@/lib/llm/openrouter';
import { createMessage } from '@/lib/services/message';
import { isImageRequest } from '@/lib/llm/image-intent';
import { generateImageMarkdown } from '@/lib/llm/pollinations-image';
import { selectPool } from '@/lib/llm/pools';
import { isConversationalTurn, looksLikeBuildRequest } from './conversational';
import { isBillingLeak, scrubBilling } from '@/lib/llm/billing-guard';
import { stripThinking } from '@/lib/chat/thinking';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/client';
import { streamManager } from '@/lib/services/stream';
import { createRealtimeMessage, serializeMessage } from '@/lib/serializers/chat';
import {
  markUserRequestAsCompleted,
  markUserRequestAsFailed,
  markUserRequestAsCancelled,
} from '@/lib/services/user-requests';
import { updateProjectActivity } from '@/lib/services/project';
import {
  autoSyncProjectToGitHub,
  connectProjectToGitHub,
  getGithubContextState,
  importRepositoryIntoProject,
  pushWorkspaceToGitHub,
} from '@/lib/services/github';
import { listUserRepositories } from '@/lib/github/contents';
import { composeSystem } from '@/lib/agent/system';
import { createAgentTools, type ToolMemo } from './tools';
import { buildGithubContext } from './github-context';
import { RunCancelledError, isRunCancelled, startCancelPoll } from './cancellation';
import { activeRunRegistry } from '@/lib/services/cli/run-registry';
import { requestApproval } from '@/lib/services/approvals';
import { runCommand as runSandboxCommand, wakeSandbox } from '@/lib/sandbox/hf';
import { withSandboxMirror } from '@/lib/workspace/sandbox-mirror';
import { TurnVerification, VERIFICATION_GATE_MARKER, isVerificationCommand } from './verification';
import { renderSkillInstructions, selectSkills, summarizeSkills, type SkillMatch } from './skills';
import {
  EXELYN_FREE_MODEL_ID,
  EXELYN_FREE_MODEL_NAME,
  hasExelynFreeKey,
  neutralizeFreeModelError,
} from '@/lib/llm/exelyn-free';
import { AUTO_FREE_MODEL_ID } from '@/lib/llm/openrouter';
import { parseExelynFreeUpstream } from '@/lib/constants/exelyn';
import { COMMAND_TIMEOUT_MS } from '@/lib/chat/commands';
import {
  EXELYN_BUSY_MESSAGE,
  gatewayCandidates,
  hasAnyGateway,
  hydrateGatewayState,
  markGatewayBlocked,
  markGatewayModelUnavailable,
  recordGatewayFailure,
  recordGatewayLatency,
  recordGatewayRateLimit,
  neutralizeGatewayError,
  visionLayers,
  type GatewayLayer,
} from '@/lib/llm/gateways';
import { classifyGatewayFailure } from '@/lib/llm/gateway-health';
import { MUTATING_TOOL_NAMES } from './tools';
import { compactToolHistory } from './compaction';
import { applySummary, buildSummarizationPrompt, shouldSummarize } from './condenser';
import { AgentEventLog } from './events';
import { detectStuck } from './stuck';
import { buildRepoMap, readProjectMemory } from './context';
import { buildUserContent, type UserContentAttachment } from '@/lib/attachments/shared';
import type { BrainProfile } from '@/lib/llm/task-intent';
import type { LanguageModel } from 'ai';

/**
 * Free upstreams often stall before the first token. The cap only covers the
 * wait for the *first* chunk — an answer that already started is never cut, so
 * this is a stall detector, not a whole-request deadline.
 */
const CHAT_FIRST_TOKEN_TIMEOUT_MS = Number(process.env.CHAT_FIRST_TOKEN_MS ?? 2_500);
const AGENT_FIRST_TOKEN_TIMEOUT_MS = Number(process.env.AGENT_FIRST_TOKEN_MS ?? 4_000);
/** A provider that stops mid-stream is treated as dead, not as a slow answer. */
const STREAM_IDLE_TIMEOUT_MS = Number(process.env.STREAM_IDLE_TIMEOUT_MS ?? 25_000);
/** Agent turns are bounded: a plan-then-act loop, not an open-ended crawl. */
const AGENT_MAX_STEPS = Number(process.env.AGENT_MAX_STEPS ?? 20);

const THINK_TAG = /<think(?:ing)?>([\s\S]*?)(?:<\/think(?:ing)?>|$)/gi;

/**
 * One canonical shape for reasoning: prompt-guided ` thinking` tags and native
 * `reasoning-delta` parts are merged into a single leading block, so the client
 * parses the same thing whichever provider answered.
 */
export function composeAssistantContent(raw: string, nativeReasoning = ''): string {
  let reasoning = nativeReasoning.trim();
  const answer = raw
    .replace(THINK_TAG, (_match, body: string) => {
      const piece = String(body ?? '').trim();
      if (piece) reasoning = reasoning ? `${reasoning}\n\n${piece}` : piece;
      return '';
    })
    .trim();
  if (!reasoning) return answer;
  return `<thinking>\n${reasoning}\n</thinking>${answer ? `\n\n${answer}` : ''}`;
}
/** Parts that mean the model actually started working, not just connected. */
function toolTarget(input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const record = input as Record<string, unknown>;
  for (const key of ['path', 'command', 'query', 'pattern', 'url']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

const WORK_PART_TYPES = new Set(['reasoning-delta', 'text-delta', 'tool-call', 'tool-input-start']);

/** Chat keeps a short tail of the conversation so the payload stays tiny. */
const CHAT_HISTORY_MESSAGES = 6;

// How often a running agent re-reads its request row to notice a cancel that
// arrived on another serverless instance.
const CANCEL_POLL_INTERVAL_MS = 1_500;

/** Deltas reach the SSE stream fast enough to read as live typing. */
const STREAM_PUBLISH_INTERVAL_MS = Number(process.env.STREAM_PUBLISH_MS ?? 120);

/** Internal marker only: never shown to the user, the chain rotates instead. */
const NO_ANSWER_MESSAGE = 'Model returned no usable answer';

/**
 * Free tiers fail per gateway, not per model: a dead key answers the same 402
 * for every id it lists. Without this cap one gateway with eleven models ate
 * the whole attempt budget and the healthy fallbacks were never reached.
 */
const MODELS_PER_LAYER = Math.max(1, Number(process.env.AGENT_MODELS_PER_LAYER ?? 2));

function capPerLayer<T extends { layerKey?: string }>(list: T[], perLayer: number): T[] {
  const seen = new Map<string, number>();
  return list.filter((entry) => {
    if (!entry.layerKey) return true;
    const used = seen.get(entry.layerKey) ?? 0;
    if (used >= perLayer) return false;
    seen.set(entry.layerKey, used + 1);
    return true;
  });
}

/** Free OpenRouter accounts get ~50 requests per day; an agent turn uses several. */
const QUOTA_EXHAUSTED_MESSAGE =
  'Kuota gratis OpenRouter harian sudah habis (sekitar 50 request/hari, dan satu tugas agent memakai beberapa request). ' +
  'Tambah 10 kredit di openrouter.ai untuk 1000 request gratis/hari, atau pakai penyedia gratis lain (Groq / Google AI Studio) yang kuotanya jauh lebih besar.';

function isQuotaExhausted(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /free-models-per-day|rate limit exceeded|\b429\b/i.test(message);
}

/**
 * Only OpenRouter's free tier has a daily cap of ~50 requests; other gateways
 * answer 429 for a per-minute window and are back in a minute. Treating their
 * 429 as a shared quota ended the whole chain and blamed OpenRouter.
 */
function isOpenRouterDailyCap(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /free-models-per-day/i.test(message);
}

export interface AgentImage {
  url: string;
  name?: string;
}

export type AgentAttachment = UserContentAttachment;

export interface RunAgentOptions {
  userId: string;
  projectId: string;
  instruction: string;
  requestId: string;
  conversationId?: string | null;
  cliSource: string;
  requestedModel?: string | null;
  workspace: Workspace;
  images?: AgentImage[];
  attachments?: AgentAttachment[];
  /** `agent` gets the full toolset; `chat` is a plain conversation. */
  mode?: 'agent' | 'chat';
  /** Task-aware brain order for the branded model; defaults to agent-architect. */
  brainProfile?: BrainProfile;
}


function describeToolCall(name: string, input: unknown): string {
  const args = (input ?? {}) as Record<string, unknown>;
  const path = typeof args.path === 'string' ? args.path : typeof args.dir === 'string' ? args.dir : '';
  switch (name) {
    case 'read_file':
      return `Read ${path}`;
    case 'write_file':
      return `Wrote ${path}`;
    case 'edit_file':
      return `Edited ${path}`;
    case 'delete_file':
      return `Deleted ${path}`;
    case 'list_files':
      return `Listed ${path || 'project root'}`;
    case 'search_files':
      return `Searched for "${String(args.query ?? '')}"`;
    case 'run_command':
      return `Ran command: ${String(args.command ?? '')}`;
    case 'update_todo':
      return 'Updated the task list';
    case 'update_project_memory':
      return 'Updated EXELYN.md';
    case 'create_repo':
      return `Created repository ${String(args.name ?? '')}`;
    case 'github_push':
      return `Pushed to GitHub: ${String(args.message ?? 'update')}`;
    default:
      return `Called ${name}`;
  }
}

/**
 * Tool-capable vision models are rare on free tiers, so agent turns read images
 * through a vision model first and hand the text to the coding model.
 */
const READER_TIMEOUT_MS = 15_000;

async function inlineImage(url: string): Promise<string> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !type.startsWith('image/')) return url;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > 4_000_000) return url;
    return `data:${type};base64,${bytes.toString('base64')}`;
  } catch {
    return url;
  }
}

async function describeImages(
  images: Array<{ url: string; name?: string }> | undefined,
  attachments: AgentAttachment[] | undefined,
): Promise<string | null> {
  const urls = [
    ...(images ?? []).map((image) => image.url),
    ...(attachments ?? []).filter((item) => item.kind === 'image').map((item) => item.url),
  ]
    .filter((url) => /^https?:\/\//i.test(url))
    .slice(0, 4);
  if (urls.length === 0) return null;
  const startedAt = Date.now();
  // Providers would have to fetch our storage URL themselves, which adds a
  // hop we cannot time out. Inlining the bytes keeps the call to one round.
  const sources = await Promise.all(urls.map(inlineImage));

  for (const layer of visionLayers()) {
    try {
      const { text } = await generateText({
        model: layer.create(),
        // A reader that never answers must not hold the turn hostage; the
        // user sees a cancelled run instead of an answer.
        abortSignal: AbortSignal.timeout(READER_TIMEOUT_MS),
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text:
                  'Jelaskan gambar ini secara rinci dalam Bahasa Indonesia: objek, teks yang terlihat ' +
                  '(tulis persis), tata letak, warna, dan elemen UI bila ada. Ringkas tetapi lengkap.',
              },
              ...sources.map((source) => ({ type: 'image' as const, image: new URL(source) })),
            ],
          },
        ],
      });
      const description = text.trim();
      if (description) {
        recordGatewayLatency(layer, Date.now() - startedAt);
        return description;
      }
    } catch (error) {
      const kind = classifyGatewayFailure(error);
      if (kind === 'rate-limit') recordGatewayRateLimit(layer, error);
      else if (kind === 'model-missing') markGatewayModelUnavailable(layer, error);
      else if (!markGatewayBlocked(layer, error)) recordGatewayFailure(layer);
      console.warn(`[Agent] Vision reader ${layer.modelId} failed (${kind}):`, error);
    }
  }
  return null;
}

async function loadConversationHistory(
  projectId: string,
  conversationId: string | null | undefined,
  currentRequestId: string,
  options: { limit?: number; trim?: boolean } = {},
): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
  const limit = options.limit ?? 40;
  const rows = await prisma.message.findMany({
    where: {
      projectId,
      messageType: 'chat',
      role: { in: ['user', 'assistant'] },
      ...(conversationId ? { conversationId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { role: true, content: true, requestId: true },
  });

  const history = rows
    .filter((row) => row.requestId !== currentRequestId && row.content.trim().length > 0)
    .reverse()
    .map((row) => ({ role: row.role as 'user' | 'assistant', content: row.content }));

  return options.trim === false ? history : trimConversationHistory(history);
}

const MAX_HISTORY_MESSAGES = 12;
const MAX_HISTORY_CHARS = 3_000;

/**
 * Keeps the opening request (the goal) plus the most recent turns. Older turns
 * are summarised instead of dropped, so the model keeps the thread without
 * paying for stale tool dumps.
 */
export function trimConversationHistory<T extends { role: 'user' | 'assistant'; content: string }>(
  history: T[],
): T[] {
  if (history.length === 0) return history;

  const first = history[0];
  const recent = history.slice(-MAX_HISTORY_MESSAGES);
  const merged = recent[0] === first ? recent : [first, ...recent];
  const dropped = history.length - merged.length;

  return merged.map((message, index) => {
    const isOld = index < merged.length - 2;
    const limit = isOld ? MAX_HISTORY_CHARS : Number.POSITIVE_INFINITY;
    if (message.content.length <= limit) return message;
    return {
      ...message,
      content: `${message.content.slice(0, limit)}\n…[output dipotong untuk menghemat konteks]`,
    };
  }).concat(
    dropped > 0
      ? [{ role: 'assistant' as const, content: `(${dropped} pesan sebelumnya diringkas agar percakapan tetap ringan.)` } as T]
      : [],
  );
}

function publishStatus(
  projectId: string,
  requestId: string,
  status: string,
  message?: string,
): void {
  streamManager.publish(projectId, {
    type: 'status',
    data: { status, message, requestId },
  });
}

/**
 * Publishes a verification result as its own card: pass/fail, the command, and
 * the first error lines, so the user can see what the agent had to fix.
 */
async function publishVerification(
  projectId: string,
  requestId: string,
  command: string,
  exitCode: number,
  output: string,
): Promise<void> {
  try {
    const message = await createMessage({
      projectId,
      role: 'assistant',
      messageType: 'tool_use',
      content: exitCode === 0 ? `Verifikasi lolos: ${command}` : `Verifikasi gagal: ${command}`,
      metadata: {
        toolName: 'verify',
        kind: 'verification',
        state: exitCode === 0 ? 'passed' : 'failed',
        command,
        exitCode,
        output: output.slice(0, 4_000),
      },
      requestId,
    });
    streamManager.publish(projectId, { type: 'message', data: serializeMessage(message) });
  } catch (error) {
    console.warn('[Agent] Could not publish verification card:', error);
  }
}

/**
 * Publishes the skills that were injected this turn, so the transcript shows
 * which installed definitions the agent is following.
 */
async function publishActiveSkills(
  projectId: string,
  requestId: string,
  matches: SkillMatch[],
): Promise<void> {
  try {
    const message = await createMessage({
      projectId,
      role: 'assistant',
      messageType: 'tool_use',
      content: `Skill aktif: ${matches.map((match) => match.name).join(', ')}`,
      metadata: {
        toolName: 'skills',
        kind: 'skills',
        skills: summarizeSkills(matches),
      },
      requestId,
    });
    streamManager.publish(projectId, { type: 'message', data: serializeMessage(message) });
  } catch (error) {
    console.warn('[Agent] Could not publish active skills:', error);
  }
}

/**
 * Bookkeeping must never keep a turn open: a slow GitHub sync or a stalled
 * database round trip used to leave the activity chip spinning after the
 * answer had already been rendered.
 */
const SETTLE_TIMEOUT_MS = 5_000;

function settle(task: () => Promise<unknown>): Promise<void> {
  return Promise.race([
    task().then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, SETTLE_TIMEOUT_MS);
      // Node keeps the process alive for pending timers; the turn is done.
      (timer as { unref?: () => void }).unref?.();
    }),
  ]);
}

export async function runAgent(options: RunAgentOptions): Promise<void> {
  const {
    userId,
    projectId,
    instruction,
    requestId,
    conversationId,
    cliSource,
    requestedModel,
    workspace,
    images,
    attachments,
    mode = 'agent',
    brainProfile = 'agent-architect',
  } = options;
  const isChatMode = mode === 'chat';

  // Registered before any work starts so a cancel that arrives during model
  // resolution still lands on this run instead of silently doing nothing.
  let cancelled = false;
  let currentAbort: AbortController | null = null;
  const runHandle = activeRunRegistry.register(
    projectId,
    'agent',
    () => {
      cancelled = true;
      currentAbort?.abort();
    },
    requestId,
  );

  // On serverless the /stop request often lands on a different instance than
  // the one running the agent, so the in-memory registry cannot reach it. Every
  // step already checks `cancelled`; polling the request row lets a cancel from
  // another instance land here too.
  const stopCancelPoll = requestId
    ? startCancelPoll({
        requestId,
        lookup: (id) =>
          prisma.userRequest
            .findUnique({ where: { id }, select: { status: true } })
            .then((row) => row?.status ?? null),
        onCancelled: () => {
          cancelled = true;
          currentAbort?.abort();
        },
        intervalMs: CANCEL_POLL_INTERVAL_MS,
      })
    : null;

  const assistantMessageId = randomUUID();
  const startedAt = Date.now();
  // Pool D: a picture request is served by the image endpoint, not by a text
  // model, so it never spends a chat attempt or a tool round.
  if (isImageRequest(instruction)) {
    try {
      const content = await generateImageMarkdown(instruction);
      const message = await createMessage({
        id: assistantMessageId,
        projectId,
        role: 'assistant',
        messageType: 'chat',
        content,
        conversationId: conversationId ?? null,
        cliSource,
        requestId,
        metadata: { mode, kind: 'image', durationMs: Date.now() - startedAt },
      });
      streamManager.publish(projectId, {
        type: 'message',
        data: serializeMessage(message, { requestId, isFinal: true, isStreaming: false }),
      });
      publishStatus(projectId, requestId, 'completed');
      await Promise.all([
        settle(() => markUserRequestAsCompleted(requestId)),
        settle(() => updateProjectActivity(projectId)),
      ]);
      return;
    } catch (error) {
      console.warn('[Agent] Image generation failed:', error);
      throw error;
    }
  }
  const mark = (label: string) =>
    console.log(`[Timing] run ${label} +${Date.now() - startedAt}ms`);
  let attemptedModel: string | null = null;
  // The provider/model that actually answered, which may be none of the ids the
  // user asked for. Reported as-is so the ledger and message metadata stay true.
  let servedProvider: string | null = null;
  let servedModel: string | null = null;

  try {
    // Everything the prompt needs is independent of the key lookup; fetching
    // them one after another was pure added latency before the first token.
    const contextPromise = isChatMode
      ? Promise.resolve(['', ''] as [string, string])
      : Promise.all([
          buildRepoMap(workspace).catch(() => ''),
          readProjectMemory(workspace).catch(() => ''),
        ]);
    const historyPromise = isChatMode
      ? loadConversationHistory(projectId, conversationId, requestId, {
          limit: CHAT_HISTORY_MESSAGES,
          trim: false,
        }).catch(() => [])
      : Promise.resolve([]);

    const requested = requestedModel?.trim();
    const wantsExelyn =
      (hasExelynFreeKey() || hasAnyGateway()) &&
      (!requested ||
        requested === 'auto' ||
        requested === EXELYN_FREE_MODEL_ID ||
        // `exelyn-free:<zen-model>` pins one OpenCode Zen free model.
        parseExelynFreeUpstream(requested) !== null ||
        // Legacy alias still stored on older project rows.
        requested === AUTO_FREE_MODEL_ID);
    // The branded model is served by the gateway chain, which never touches the
    // user's own key, so its turns can skip the credential lookup (3.5s in prod).
    const config = wantsExelyn ? null : await resolveUserLlmConfig(userId, cliSource);
    mark('llm-config');

    if (!config && !wantsExelyn) {
      throw new Error(
        'No OpenRouter key is configured. Ask the administrator to set OPENROUTER_API_KEY, or add your own OpenRouter key in Settings.',
      );
    }

    type Candidate = {
      id: string;
      name: string;
      contextLength: number | null;
      pricing: unknown;
      createModel?: () => LanguageModel;
      layerKey?: string;
      modelId?: string;
      firstTokenMs?: number;
      supportsTools?: boolean;
      supportsVision?: boolean;
      layer?: GatewayLayer;
    };

    // The branded model leads with every configured gateway in priority order,
    // then OpenRouter's free rotation, so one upstream outage never ends a turn.
    // A layer that cannot emit native tool calls cannot drive the agent: it
    // answers in prose or leaks the call as JSON text. Leave it out of agent
    // turns entirely and keep it for chat, where prose is the point.
    const hasImages =
      (images?.length ?? 0) > 0 || (attachments ?? []).some((item) => item.kind === 'image');
    // Inherit cooldowns/parking from other instances before ranking the chain,
    // so a fresh instance does not re-probe a gateway that just ran dry.
    if (wantsExelyn) await hydrateGatewayState();
    // A pinned Zen model keeps its first slot while healthy; the rest of the
    // chain is untouched, so a 429 on it still falls through to every fallback.
    const pinnedUpstream = wantsExelyn ? parseExelynFreeUpstream(requested) : null;
    // "halo" is a conversation, not a task: no tools means no build, no
    // verification retry loop, one step, one short answer.
    const conversational = !isChatMode && isConversationalTurn(instruction);
    const turnPool = selectPool({
      mode: isChatMode ? 'chat' : 'agent',
      hasImages,
      codeIntent: brainProfile === 'code-specialist',
    });
    const gatewayChain = gatewayCandidates({
      toolsOnly: !isChatMode && !conversational,
      profile: brainProfile,
      vision: hasImages,
      preferModelId: pinnedUpstream,
      pool: turnPool,
    }).filter(
      (candidate) => isChatMode || candidate.supportsTools,
    );
    // The branded model is served by the gateway chain alone: appending the
    // OpenRouter catalogue here added up to five extra candidates with no
    // layer, no denylist and an 8s budget each, so one bad step could burn a
    // minute before it gave up.
    const candidates: Candidate[] = wantsExelyn
      ? capPerLayer(gatewayChain, isChatMode ? Number.POSITIVE_INFINITY : MODELS_PER_LAYER)
      : await resolveModelCandidates(requested);
    if (candidates.length === 0) {
      throw new Error('No OpenRouter models are available right now. Please try again shortly.');
    }

    // Free text models reject image parts outright, so without a reader every
    // attempt would fail with the same 400. Say what to fix instead.
    const hasReader = visionLayers().length > 0;
    if (wantsExelyn && hasImages && !hasReader && !candidates.some((c) => c.supportsVision)) {
      throw new Error(
        'EXELYN Auto-Free belum punya model yang bisa membaca gambar. ' +
          'Tambahkan GEMINI_API_KEY (gratis di aistudio.google.com) pada Environment, ' +
          'atau pilih model lain yang mendukung gambar.',
      );
    }

    // Vercel Hobby kills a function at 60s. Stop the agent loop a few seconds
    // earlier, publish what is already done, and let the client start the next
    // slice as a fresh invocation (turn chunking).
    const turnDeadlineMs =
      Number(process.env.AGENT_TURN_DEADLINE_MS ?? 0) || (isChatMode ? 0 : 42_000);
    let deadlineReached = false;
    const deadlineHit = () => {
      if (turnDeadlineMs <= 0) return false;
      const hit = Date.now() - startedAt >= turnDeadlineMs;
      if (hit) deadlineReached = true;
      return hit;
    };

    let finishSummary: string | null = null;
    let text = '';
    let nativeReasoning = '';
    let toolCallCount = 0;
    let resolvedModelId = candidates[0].id;
    let usagePromise: PromiseLike<{ inputTokens?: number; outputTokens?: number }> | null = null;
    let lastError: unknown = null;
    // Why a turn died is invisible from the transcript once errors are
    // neutralised; keep the last attempts server-side so the next outage is
    // one query away instead of a guess.
    const attemptTrace: Array<Record<string, unknown>> = [];

    // Agent turns carry the repo map and the project memory so the model knows
    // where things live without spending a tool round on list_files. The GitHub
    // snapshot goes to both modes: without it chat invented a repository.
    const contextBlocks: string[] = [];
    const githubStatePromise = getGithubContextState(userId, projectId).catch(() => null);
    if (!isChatMode) {
      const [[repoMap, memory], githubState] = await Promise.all([contextPromise, githubStatePromise]);
      if (repoMap) contextBlocks.push(`## Repo Map\n${repoMap}`);
      if (memory) contextBlocks.push(`## Project memory (EXELYN.md)\n${memory}`);
      if (githubState) contextBlocks.push(buildGithubContext(githubState));
    } else {
      const githubState = await githubStatePromise;
      if (githubState) contextBlocks.push(buildGithubContext(githubState));
    }
    if (!isChatMode) {
      const activeSkills = selectSkills({ message: instruction });
      const skillBlock = renderSkillInstructions(activeSkills);
      if (skillBlock) {
        contextBlocks.push(skillBlock);
        void publishActiveSkills(projectId, requestId, activeSkills);
      }
    }
    mark('context');
    if (conversational) {
      contextBlocks.push(
        '## This turn is small talk\nAnswer in one or two short sentences. Do not call tools, do not run builds or commands, and do not describe the project state.',
      );
    }
    const systemPrompt = conversational
      ? composeSystem('chat', contextBlocks)
      : composeSystem(isChatMode ? 'chat' : 'agent', contextBlocks);

    // Chat answers need the thread, not the transcript: six recent messages.
    const history = await historyPromise;

    // An agent turn needs tools, and the tool-capable models here are blind.
    // Reading the image through a vision model first keeps images usable
    // instead of failing every attempt with "unsupported image input".
    let promptInstruction = instruction;
    let promptImages = images;
    let promptAttachments = attachments;
    const lead = candidates[0];
    const leadCanSee = isChatMode ? lead?.supportsVision : lead?.supportsVision && lead?.supportsTools;
    // A layer that merely *advertises* vision can still be parked on billing
    // (llm-gateway was), so a dedicated reader wins whenever one exists: it is
    // one cheap call and it keeps image parts away from the text brains.
    const hasDedicatedReader = visionLayers().some((layer) => layer.visionOnly);
    if (hasImages && (!leadCanSee || hasDedicatedReader)) {
      const description = await describeImages(images, attachments);
      if (!description) {
        // Handing image parts to a blind model only earns a 400 per attempt,
        // which the user would read as "sedang sibuk".
        throw new Error(
          'Gambar belum bisa dibaca: tidak ada model pembaca gambar yang tersedia saat ini. ' +
            'Coba lagi beberapa saat, atau tambahkan GEMINI_API_KEY (gratis di aistudio.google.com).',
        );
      }
      promptInstruction = `${instruction}\n\n## Isi gambar yang dilampirkan\n${description}`;
      promptImages = undefined;
      promptAttachments = (attachments ?? []).filter((item) => item.kind !== 'image');
    }

    // Condenser stage: long free-tier turns run dry on repeated tool output, so
    // duplicate reads are dropped and oversized output is truncated before the
    // prompt is built.
    const condensedHistory = compactToolHistory(
      history.map((message) => ({ role: message.role, content: message.content })),
    );
    let workingHistory = condensedHistory as Array<{ role: string; content: unknown }>;
    if (shouldSummarize(workingHistory)) {
      try {
        const summaryModel = buildLanguageModel(config!, candidates[0].id).model;
        const { text: recap } = await generateText({
          model: summaryModel,
          prompt: buildSummarizationPrompt(workingHistory),
          maxOutputTokens: 400,
          abortSignal: AbortSignal.timeout(6_000),
        });
        workingHistory = applySummary(workingHistory, recap) as typeof workingHistory;
      } catch {
        // Fail open: an unsummarised prompt still answers, a dropped turn does not.
      }
    }
    const modelMessages = [
      ...workingHistory,
      { role: 'user' as const, content: buildUserContent(promptInstruction, promptImages, promptAttachments) },
    ] as never;

    // The chain is ordered worst-last, so a few probes are enough; twelve keeps
    // ten parked layers from hiding a healthy one further down.
    let maxAttempts = Math.min(candidates.length, wantsExelyn ? 12 : 4);
    // One memo per turn: a rotated attempt must not re-read what the previous
    // one already read.
    const turnToolMemo: ToolMemo = new Map();
    const verification = new TurnVerification();
    const agentWorkspace = withSandboxMirror(workspace, projectId);
    // Files the agent handed to the user during this turn.
    const deliveredFiles: Array<{ name: string; path: string; note: string | null }> = [];
    let failureReason: string | null = null;
    // A vendor-specific explanation is only true if no other vendor was tried.
    let nonOpenRouterAttempts = 0;
    // A saved model can be a paid id this account cannot reach ("not a valid
    // model ID") or one whose free daily cap is spent. The turn does not have
    // to die: the free gateway chain is a second pass, not a last resort.
    let chainFallbackUsed = wantsExelyn;
    let perMinuteWaits = 0;
    for (let attemptIndex = 0; attemptIndex < maxAttempts; attemptIndex += 1) {
      if (cancelled) throw new RunCancelledError();
      const candidate = candidates[attemptIndex];
      const attemptStartedAt = Date.now();
      if (attemptIndex === 0) mark('model-call');
      resolvedModelId = candidate.id;
      attemptedModel = candidate.id;
      finishSummary = null;
      let publishedChars = 0;

      let productiveToolCount = 0;
      // A mutating tool already changed the workspace/push target in this
      // attempt; replaying the request elsewhere could duplicate the effect.
      let mutatingToolCount = 0;
      let stepError: unknown = null;
      // Only a `finish` that survived the verification gate ends the loop; a
      // refused one hands the failing output back to the model instead.
      let finishAccepted = false;
      let emptyFinishRefusals = 0;
      const agentEvents = new AgentEventLog();
      const pendingTargets = new Map<string, string | undefined>();
      const tools = isChatMode ? undefined : createAgentTools(agentWorkspace, {
        verification,
        onFinishAccepted: () => {
          finishAccepted = true;
        },
        beforeFinish: () => {
          // "Buatkan website" answered with two read-only calls and a summary is
          // the classic empty turn: nothing exists to preview. Send it back to
          // work once or twice, then let it finish so a stuck model cannot spin.
          if (isChatMode || mutatingToolCount > 0 || emptyFinishRefusals >= 2) return null;
          if (!looksLikeBuildRequest(instruction)) return null;
          emptyFinishRefusals += 1;
          return (
            'NOTHING_WRITTEN: no file has been created or edited in this turn, so there is ' +
            'nothing to preview. Write the files the user asked for (write_file/edit_file), then ' +
            'run the build and only then call finish.'
          );
        },
        onToolStart: async (name, input) => {
          if (name !== 'finish') {
            productiveToolCount += 1;
            toolCallCount += 1;
            pendingTargets.set(name, toolTarget(input));
            agentEvents.action(name, pendingTargets.get(name));
          }
          if (MUTATING_TOOL_NAMES.has(name)) mutatingToolCount += 1;
          publishStatus(projectId, requestId, 'running', `Running ${name}…`);
          if (name === 'finish') return;

          // Persisted (not just streamed) so the transcript keeps the full
          // action log after a reload, like a CodeAct trace.
          const message = await createMessage({
            projectId,
            role: 'assistant',
            messageType: 'tool_use',
            content: describeToolCall(name, input),
            metadata: { toolName: name, input },
            requestId,
            conversationId: conversationId ?? null,
          });
          streamManager.publish(projectId, { type: 'message', data: serializeMessage(message) });
        },
        onToolFinish: async (name, output, isError) => {
          if (name !== 'finish') {
            agentEvents.observation(name, pendingTargets.get(name), !isError);
            const stuck = detectStuck(agentEvents.all());
            if (stuck.isStuck) {
              finishSummary = finishSummary ?? `Stopped early (${stuck.pattern}): ${stuck.hint}`;
              finishAccepted = true;
              publishStatus(projectId, requestId, 'running', `Stopping: ${stuck.hint}`);
            }
          }
          if (name === 'finish' && !isError && !output.startsWith(VERIFICATION_GATE_MARKER)) {
            finishSummary = output.trim() || null;
          }
          if (isError) {
            publishStatus(projectId, requestId, 'running', `Tool failed: ${output.slice(0, 200)}`);
          }
          if (name === 'finish' || name === 'update_todo') return;

          const message = await createMessage({
            projectId,
            role: 'assistant',
            messageType: 'tool_result',
            content: output,
            metadata: { toolName: name, isError, output },
            requestId,
            conversationId: conversationId ?? null,
          });
          streamManager.publish(projectId, { type: 'message', data: serializeMessage(message) });
        },
        createRepository: async ({ name, description, private: isPrivate }) => {
          const service = await connectProjectToGitHub(userId, projectId, {
            repoName: name,
            description,
            private: isPrivate ?? true,
          });
          return {
            fullName: `${service.owner}/${service.repo_name}`,
            url: service.repo_url,
          };
        },
        pushToGitHub: (input) =>
          pushWorkspaceToGitHub(userId, projectId, {
            message: input.message,
            mode: input.mode,
            branch: input.branch,
          }),
        listRepositories: async () => {
          const repos = await listUserRepositories(userId, 60);
          return repos.map((repo) => ({
            fullName: repo.fullName,
            defaultBranch: repo.defaultBranch,
            private: repo.private,
            description: repo.description,
          }));
        },
        loadRepository: async ({ owner, repo, branch }) => {
          const result = await importRepositoryIntoProject(userId, projectId, { owner, repo, branch });
          return {
            fullName: `${result.owner}/${result.repo}`,
            branch: result.branch,
            fileCount: result.fileCount,
          };
        },
        onTodoUpdate: async (tasks) => {
          const message = await createMessage({
            projectId,
            role: 'assistant',
            messageType: 'tool_use',
            content: tasks.map((task) => `${task.status === 'completed' ? '[x]' : '[ ]'} ${task.title}`).join('\n'),
            metadata: { toolName: 'update_todo', kind: 'todo', tasks },
            requestId,
            conversationId: conversationId ?? null,
          });
          streamManager.publish(projectId, { type: 'message', data: serializeMessage(message) });
        },
        isCancelled: () => cancelled,
        deliverFile: async ({ path, note }) => {
          const normalized = path.trim().replace(/^\/+/, '');
          if (!normalized) throw new Error('path is required');
          if (!(await workspace.exists(normalized))) {
            throw new Error(`File not found in the project: ${normalized}`);
          }
          const name = normalized.split('/').pop() || normalized;
          if (!deliveredFiles.some((file) => file.path === normalized)) {
            deliveredFiles.push({ name, path: normalized, note: note?.trim() || null });
          }
          return `Sent ${name} to the user as a download.`;
        },
        runCommand: async (command) => {
          publishStatus(projectId, requestId, 'running', `$ ${command}`);
          let output: string;
          let exitCode: number;
          try {
            const result = await runSandboxCommand(projectId, command, undefined, COMMAND_TIMEOUT_MS);
            output = result.output;
            exitCode = result.exitCode;
          } catch (error) {
            const message = error instanceof Error ? error.message : 'The sandbox command failed';
            output = message;
            exitCode = 1;
          }
          if (isVerificationCommand(command)) {
            await publishVerification(projectId, requestId, command, exitCode, output);
          }
          return { output, exitCode, status: 'done' };
        },
        requestApproval: async ({ tool, summary }) => {
          publishStatus(projectId, requestId, 'running', summary);
          const decision = await requestApproval({ projectId, requestId, tool, summary });
          publishStatus(projectId, requestId, 'running', decision === 'approved' ? 'Approved by user' : 'Rejected by user');
          return decision === 'approved';
        },
      }, turnToolMemo);

      try {
        recordModelRequest(candidate.id);
        publishStatus(projectId, requestId, 'running', 'Berpikir');
        const resolved = candidate.createModel
          ? { model: candidate.createModel() }
          : buildLanguageModel(config!, candidate.id, (info) => {
              recordModelResult(candidate.id, { ok: info.status < 400, ...info });
            });

        // AbortSignal.timeout would also kill a healthy long answer, so the
        // budget is applied to the wait for the first chunk and cleared after.
        const firstTokenBudget = isChatMode
          ? CHAT_FIRST_TOKEN_TIMEOUT_MS
          : candidate.firstTokenMs ?? AGENT_FIRST_TOKEN_TIMEOUT_MS;
        const attemptAbort = new AbortController();
        currentAbort = attemptAbort;
        const attempt = streamText({
          model: resolved.model,
          system: systemPrompt,
          messages: modelMessages,
          ...(isChatMode || conversational
            ? { temperature: 0.6, stopWhen: stepCountIs(1) }
            : {
                tools,
                stopWhen: [stepCountIs(AGENT_MAX_STEPS), () => finishAccepted, deadlineHit],
                temperature: 0.2,
              }),
          abortSignal: attemptAbort.signal,
          // A retry on a stalled upstream doubles the wait; rotate instead.
          maxRetries: 0,
          // The SDK logs a failed inner step and then ends the stream normally,
          // which used to look like a finished turn that did nothing.
          onError: ({ error }) => {
            stepError = error;
          },
        });

        text = '';
        nativeReasoning = '';
        let lastPublished = 0;
        const publishStreaming = (force = false) => {
          const now = Date.now();
          if (!force && now - lastPublished < STREAM_PUBLISH_INTERVAL_MS) return;
          lastPublished = now;
          streamManager.publish(projectId, {
            type: 'message',
            data: createRealtimeMessage({
              id: assistantMessageId,
              projectId,
              role: 'assistant',
              messageType: 'chat',
              content: scrubBilling(composeAssistantContent(text, nativeReasoning)),
              conversationId: conversationId ?? null,
              cliSource: 'openrouter',
              requestId,
              metadata: { mode, steps: toolCallCount },
              isStreaming: !force,
              isFinal: force,
            }),
          });
        };

        // `fullStream` (not `textStream`) so reasoning deltas count as the
        // upstream being alive: gpt-oss thinks before it speaks, and timing the
        // first *content* token used to abort a healthy provider.
        const stream = attempt.fullStream[Symbol.asyncIterator]();
        let watchdog: ReturnType<typeof setTimeout> | undefined;
        const first = await Promise.race([
          stream.next(),
          new Promise<'timeout'>((resolve) => {
            watchdog = setTimeout(() => resolve('timeout'), firstTokenBudget);
          }),
        ]);
        if (watchdog) clearTimeout(watchdog);

        if (first === 'timeout') {
          attemptAbort.abort();
          throw new Error(`No first token within ${firstTokenBudget}ms`);
        }

        // An open stream is not progress: abort a provider that stops sending
        // instead of waiting out the whole turn.
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        const armIdle = () => {
          if (idleTimer) clearTimeout(idleTimer);
          idleTimer = setTimeout(() => attemptAbort.abort(), STREAM_IDLE_TIMEOUT_MS);
        };

        let ttft: number | null = null;
        let pendingStepBreak = false;
        let chunk = first;
        while (!chunk.done) {
          armIdle();
          const part = chunk.value as { type?: string; text?: string; error?: unknown };
          if (ttft === null && part.type && WORK_PART_TYPES.has(part.type)) {
            ttft = Date.now() - attemptStartedAt;
            if (candidate.layer) recordGatewayLatency(candidate.layer, ttft);
            console.log(
              `[Agent] ttft provider=${candidate.layerKey ?? 'openrouter'} model=${candidate.modelId ?? candidate.id} ` +
                `mode=${mode} ${ttft}ms`,
            );
          }
          if (part.type === 'start-step') {
            // Prose from a later step used to run into the previous sentence.
            pendingStepBreak = text.trim().length > 0;
          } else if (part.type === 'reasoning-delta') {
            // Native reasoning (gpt-oss, DeepSeek, Qwen3...) lands in the same
            // channel as prompt-guided  thinking so the UI is model-agnostic.
            const delta = part.text ?? '';
            if (delta) {
              nativeReasoning += delta;
              publishStreaming();
            }
          } else if (part.type === 'text-delta') {
            if (pendingStepBreak) {
              pendingStepBreak = false;
              if (!/\n\s*$/.test(text)) {
                text += '\n\n';
                publishedChars += 2;
              }
            }
            const delta = part.text ?? '';
            if (delta) {
              text += delta;
              publishedChars += delta.length;
              // A 200 whose body is a billing sentence is a failed upstream, not
              // an answer: block the layer and let the chain rotate silently.
              if (isBillingLeak(text)) {
                if (candidate.layer) {
                  markGatewayBlocked(candidate.layer, new Error('upstream billing restriction'));
                }
                throw new Error('upstream billing restriction');
              }
              publishStreaming();
            }
          } else if (part.type === 'error') {
            throw part.error ?? new Error('Model stream error');
          }
          chunk = await stream.next();
        }
        if (idleTimer) clearTimeout(idleTimer);

        if (cancelled) throw new RunCancelledError();
        if (stepError && !attemptAbort.signal.aborted) throw stepError;

        // A prose reply is a real answer in agent mode too. Rotating away from a
        // model that actually answered made plain prompts ("halo") walk every
        // upstream and end in "sedang sibuk" 20s later.
        const didWork = text.trim().length > 0 || productiveToolCount > 0;
        if (!didWork) {
          // A reasoning-only reply (content: null) is a dead end, not an answer.
          // Penalise the layer so it sinks, then let the chain try the next one.
          recordModelResult(candidate.id, { ok: false, latencyMs: Date.now() - attemptStartedAt });
          if (candidate.layer) recordGatewayFailure(candidate.layer);
          lastError = new Error(NO_ANSWER_MESSAGE);
          if (attemptTrace.length < 14) {
            attemptTrace.push({
              i: attemptIndex,
              layer: candidate.layerKey ?? 'openrouter',
              model: candidate.modelId ?? candidate.id,
              ms: Date.now() - attemptStartedAt,
              status: 'no-content',
              error: NO_ANSWER_MESSAGE,
            });
          }
          continue;
        }

        usagePromise = attempt.usage;
        servedProvider = candidate.layerKey ?? 'openrouter';
        servedModel = candidate.modelId ?? candidate.id;
        recordModelResult(candidate.id, { ok: true, latencyMs: Date.now() - attemptStartedAt });
        console.log(
          `[Agent] done provider=${candidate.layerKey ?? 'openrouter'} model=${candidate.modelId ?? candidate.id} ` +
            `ttft=${ttft}ms total=${Date.now() - attemptStartedAt}ms chars=${text.length}`,
        );
        lastError = null;
        break;
      } catch (error) {
        if (isRunCancelled(error) || cancelled) throw new RunCancelledError();
        lastError = error;
        if (attemptTrace.length < 14) {
          attemptTrace.push({
            i: attemptIndex,
            layer: candidate.layerKey ?? 'openrouter',
            model: candidate.modelId ?? candidate.id,
            ms: Date.now() - attemptStartedAt,
            status:
              (error as { statusCode?: number })?.statusCode ??
              (error as { status?: number })?.status ??
              null,
            error: (error instanceof Error ? error.message : String(error)).slice(0, 300),
          });
        }
        recordModelResult(candidate.id, { ok: false, latencyMs: Date.now() - attemptStartedAt });
        if (candidate.layer) {
          const kind = classifyGatewayFailure(error);
          markGatewayModelUnavailable(candidate.layer, error);
          recordGatewayFailure(candidate.layer);
          // Billing/auth problems outlive the turn: park the layer for minutes
          // instead of paying one failed round trip per request.
          if (!markGatewayBlocked(candidate.layer, error) && kind !== 'model-missing') {
            recordGatewayRateLimit(candidate.layer, error);
          }
        }
        console.log(
          `[Agent] fail provider=${candidate.layerKey ?? 'openrouter'} model=${candidate.modelId ?? candidate.id} ` +
            `mode=${mode} ${Date.now() - attemptStartedAt}ms name=${
            error instanceof Error ? error.name : typeof error
          } status=${(error as { statusCode?: number; status?: number })?.statusCode ?? (error as { status?: number })?.status ?? '-'} ` +
            `error=${(error instanceof Error ? error.message : String(error)).slice(0, 160)}`,
        );

        // The branded model reports neutral, user-facing failures — never the
        // upstream host, model id or status code.
        if (candidate.createModel) {
          lastError = neutralizeGatewayError(error);
        } else if (candidate.id === EXELYN_FREE_MODEL_ID) {
          lastError = neutralizeFreeModelError(error);
        }

        // Every free model shares one daily quota, so rotating just burns the
        // remaining time before showing the same rejection.
        // OpenRouter's free pool shares one daily cap, so its next model is
        // rejected too — but Groq, Gemini or Zen have their own quota and must
        // still get a turn. Skip OpenRouter, keep the message as a fallback.
        if (candidate.layerKey !== 'openrouter') nonOpenRouterAttempts += 1;
        if (candidate.layerKey === 'openrouter' && isOpenRouterDailyCap(error)) {
          failureReason = QUOTA_EXHAUSTED_MESSAGE;
          lastError = new Error(QUOTA_EXHAUSTED_MESSAGE);
          continue;
        }

        const failureStatus =
          (error as { statusCode?: number })?.statusCode ?? (error as { status?: number })?.status;
        const upstreamUnreachable =
          (failureStatus !== undefined && [400, 401, 402, 403, 404].includes(failureStatus)) ||
          /rate limit|quota|credit|not a valid model|invalid model/i.test(
            error instanceof Error ? error.message : String(error),
          );
        // Free tiers meter tokens per minute: the key is healthy, the window
        // is not. Rotating away lands on another dry provider and burns the
        // turn, so wait out the window and ask the same model again.
        const rateLimitedPerMinute =
          failureStatus === 429 && /per minute|tokens per minute|tpm/i.test(error instanceof Error ? error.message : '');
        if (rateLimitedPerMinute && perMinuteWaits < 2 && !deadlineHit()) {
          perMinuteWaits += 1;
          const waitMs = Math.min(Number(process.env.AGENT_TPM_WAIT_MS ?? 0) || 20_000, turnDeadlineMs - (Date.now() - startedAt));
          if (waitMs > 1_000) {
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            attemptIndex -= 1;
            continue;
          }
        }

        if (!chainFallbackUsed && upstreamUnreachable && hasAnyGateway()) {
          const chain = capPerLayer(
            gatewayCandidates({
              toolsOnly: !isChatMode && !conversational,
              profile: brainProfile,
              vision: hasImages,
              pool: turnPool,
            }).filter((entry) => isChatMode || entry.supportsTools),
            MODELS_PER_LAYER,
          );
          if (chain.length > 0) {
            chainFallbackUsed = true;
            candidates.splice(0, candidates.length, ...chain);
            maxAttempts = Math.min(candidates.length, 12);
            await hydrateGatewayState();
            text = '';
            publishedChars = 0;
            lastError = null;
            attemptIndex = -1;
            continue;
          }
        }

        // Content already reached the client: switching models now would splice
        // two different answers into one stream, so fail loudly instead.
        const decision = decideRotation({
          contentPublished: publishedChars > 0,
          attemptsLeft: maxAttempts - attemptIndex - 1,
          error,
          // Each gateway has its own key and quota: a 401/402/404 from one says
          // nothing about the next.
          providerScoped: Boolean(candidate.layer),
          sideEffectRan: mutatingToolCount > 0,
          // The retry rewrites the same assistant message, so partial text from
          // a broken upstream does not have to end the turn.
          restartable: true,
        });
        if (!decision.rotate) {
          failureReason =
            decision.reason === 'side-effects-ran'
              ? 'Model berhenti setelah menjalankan aksi (menulis file / perintah). Perubahan sudah tersimpan; kirim ulang instruksi untuk melanjutkan.'
              : candidate.id === EXELYN_FREE_MODEL_ID
                ? (lastError as Error).message
                : isQuotaExhausted(error)
                  ? QUOTA_EXHAUSTED_MESSAGE
                  : decision.reason === 'stream-already-started'
                    ? 'The model failed after it had already started answering. Please retry.'
                    : decision.reason === 'permanent-error'
                      ? 'OpenRouter rejected the request. Check the API key and model access, then retry.'
                      : 'Every available free model failed. Please retry in a moment.';
          break;
        }
        // Rotation is invisible: the user asked one question and gets one answer.
        // Waiting here only added seconds before an upstream that was going to
        // answer anyway.
        text = '';
        publishedChars = 0;
      }
    }

    if (lastError) {
      void prisma.userRequest
        .update({
          where: { id: requestId },
          data: {
            debugTrace: {
              at: new Date().toISOString(),
              candidates: candidates.map((c) => `${c.layerKey ?? 'openrouter'}:${c.modelId ?? c.id}`).slice(0, 24),
              attempts: attemptTrace,
              nonOpenRouterAttempts,
              failureReason,
            } as unknown as Prisma.InputJsonValue,
          },
        })
        .catch(() => undefined);
      const message = (nonOpenRouterAttempts === 0 ? failureReason : null)
        ?? (wantsExelyn || chainFallbackUsed
          ? EXELYN_BUSY_MESSAGE
          : lastError instanceof Error
            ? lastError.message
            : 'Tidak ada model yang menjawab. Coba lagi.');
      // Provider names, credit links and upstream wording must never reach the
      // transcript, whoever the last failing layer was.
      const leaky = /openrouter|free-models-per-day|utm_source|api key|credits/i.test(message);
      throw new Error(leaky ? neutralizeFreeModelError(new Error(message)).message : message);
    }

    let inputTokens = 0;
    let outputTokens = 0;
    if (deadlineReached && !finishSummary && !cancelled) {
      const partial = stripThinking(composeAssistantContent(text, nativeReasoning));
      const content = `${partial ? `${partial}\n\n` : ''}⏳ Batas aman satu invocation (45 detik) tercapai. Pekerjaan yang sudah selesai tersimpan; saya lanjutkan otomatis di bagian berikutnya.`;
      const message = await createMessage({
        id: assistantMessageId,
        projectId,
        role: 'assistant',
        messageType: 'chat',
        content,
        conversationId: conversationId ?? null,
        cliSource,
        requestId,
        metadata: { mode, steps: toolCallCount, continuation: true, durationMs: Date.now() - startedAt },
      });
      streamManager.publish(projectId, {
        type: 'message',
        data: serializeMessage(message, { requestId, isFinal: false, isStreaming: false }),
      });
      publishStatus(projectId, requestId, 'continuing', 'Melanjutkan di bagian berikutnya…');
      await Promise.all([
        settle(() => markUserRequestAsCompleted(requestId)),
        settle(() => updateProjectActivity(projectId)),
      ]);
      return;
    }

    try {
      const usage = usagePromise ? await usagePromise : undefined;
      inputTokens = usage?.inputTokens ?? 0;
      outputTokens = usage?.outputTokens ?? 0;
    } catch {
      // Usage is best-effort; do not fail the run.
    }

    if (cancelled) throw new RunCancelledError();

    // Reasoning never belongs in the saved answer, and a billing sentence must
    // never reach the transcript.
    const finalText = stripThinking(composeAssistantContent(text, nativeReasoning)) ||
      stripThinking(finishSummary ?? '') ||
      'Selesai.';

    const assistantMessage = await createMessage({
      id: assistantMessageId,
      projectId,
      role: 'assistant',
      messageType: 'chat',
      content: finalText,
      conversationId: conversationId ?? null,
      cliSource,
      requestId,
      metadata: { mode, steps: toolCallCount, durationMs: Date.now() - startedAt },
    });

    streamManager.publish(projectId, {
      type: 'message',
      data: serializeMessage(assistantMessage, {
        requestId,
        isFinal: true,
        isStreaming: false,
        metadata: {
          provider: servedProvider ?? 'openrouter',
          model: servedModel ?? resolvedModelId,
          mode,
          steps: toolCallCount,
          durationMs: Date.now() - startedAt,
          ...(deliveredFiles.length > 0 ? { files: deliveredFiles } : {}),
        },
      }),
    });

    // The turn is over for the user the moment the answer lands. Bookkeeping
    // below can wait on the database or GitHub, so it must never hold the
    // "running" chip open.
    publishStatus(projectId, requestId, 'completed');

    await Promise.all([
      settle(() =>
        recordUsageEvent({
          userId,
          projectId,
          requestId,
          provider: servedProvider ?? undefined,
          requestedModel: requestedModel ?? null,
          actualModel: servedModel ?? resolvedModelId,
          inputTokens,
          outputTokens,
          status: 'succeeded',
          durationMs: Date.now() - startedAt,
        }).catch((error) => {
          console.warn('[Agent] Failed to record usage:', error);
        }),
      ),
      // Chat answers never touch the workspace, so there is nothing to sync.
      isChatMode
        ? Promise.resolve()
        : settle(() =>
            autoSyncProjectToGitHub(userId, projectId).catch((error) => {
              console.warn('[Agent] GitHub auto-sync skipped:', error);
            }),
          ),
      settle(() => markUserRequestAsCompleted(requestId)),
      settle(() => updateProjectActivity(projectId)),
    ]);
  } catch (error) {
    if (isRunCancelled(error) || cancelled) {
      // A cancel is not a failure: it writes its own terminal state and keeps
      // the partial answer in the transcript only.
      await markUserRequestAsCancelled(requestId).catch(() => undefined);
      publishStatus(projectId, requestId, 'cancelled', 'Dibatalkan oleh pengguna');
      streamManager.publish(projectId, {
        type: 'status',
        data: { status: 'cancelled', message: 'Dibatalkan oleh pengguna', requestId },
      });
      return;
    }
    const message = error instanceof Error ? error.message : 'Agent run failed';
    console.error('[Agent] Run failed:', error);

    await recordUsageEvent({
      userId,
      projectId,
      requestId,
      requestedModel: requestedModel ?? null,
      actualModel: attemptedModel,
      inputTokens: 0,
      outputTokens: 0,
      status: 'failed',
      errorCode: message,
      durationMs: Date.now() - startedAt,
    }).catch((usageError) => {
      console.warn('[Agent] Failed to record failed usage:', usageError);
    });

    try {
      const errorMessage = await createMessage({
        projectId,
        role: 'system',
        messageType: 'error',
        content: message,
        conversationId: conversationId ?? null,
        cliSource,
        requestId,
      });
      streamManager.publish(projectId, {
        type: 'message',
        data: serializeMessage(errorMessage, { requestId, isFinal: true }),
      });
    } catch (persistError) {
      console.error('[Agent] Failed to persist error message:', persistError);
    }

    await markUserRequestAsFailed(requestId, message).catch(() => undefined);
    // The client keeps its composer locked while a status is 'running', so a
    // failed turn must publish a terminal status as well as the error.
    publishStatus(projectId, requestId, 'failed', message);
    streamManager.publish(projectId, {
      type: 'error',
      error: message,
      data: { requestId },
    });
  } finally {
    stopCancelPoll?.();
    runHandle.unregister();
    currentAbort = null;
  }
}
