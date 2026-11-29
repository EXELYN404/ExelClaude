import 'server-only';

import { randomUUID } from 'crypto';
import { hasToolCall, stepCountIs, streamText } from 'ai';
import type { Workspace } from '@/lib/workspace';
import { buildLanguageModel } from '@/lib/llm/model';
import { resolveUserLlmConfig } from '@/lib/services/settings';
import { recordUsageEvent } from '@/lib/services/usage';
import {
  backoffForAttempt,
  decideRotation,
  recordModelRequest,
  recordModelResult,
  resolveModelCandidates,
} from '@/lib/llm/openrouter';
import { createMessage } from '@/lib/services/message';
import { prisma } from '@/lib/db/client';
import { streamManager } from '@/lib/services/stream';
import { createRealtimeMessage, serializeMessage } from '@/lib/serializers/chat';
import {
  markUserRequestAsCompleted,
  markUserRequestAsFailed,
} from '@/lib/services/user-requests';
import { updateProjectActivity } from '@/lib/services/project';
import { autoSyncProjectToGitHub } from '@/lib/services/github';
import { createAgentTools } from './tools';
import { requestApproval } from '@/lib/services/approvals';
import { requestCommandRun } from '@/lib/services/commands';

/**
 * Free OpenRouter models often stall before the first token. Without a cap the
 * user waits for a model that will never answer; rotating at 12s keeps the
 * worst case close to the fastest healthy model.
 */
const FIRST_TOKEN_TIMEOUT_MS = 12_000;

export interface AgentImage {
  url: string;
  name?: string;
}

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
}

const SYSTEM_PROMPT = `You are EXELYN AI, a senior full-stack engineer that builds web apps for a user.

You work inside a project workspace (a Next.js 15 App Router project). You cannot see the host machine; the only way to change the project is through the provided tools.

Rules:
- Inspect before editing: call list_files and read_file before changing an unfamiliar file.
- write_file always replaces the entire file. Never write diffs or fragments.
- Keep the app runnable. Prefer plain React + CSS unless the user asks for a specific library.
- Do not ask clarifying questions. Make sensible decisions and state assumptions in your final summary.
- When the task is done, call the finish tool with a concise summary of the changes.
- The project runs inside the user's browser (WebContainers). You can run shell commands with run_command, but only while the preview is running; if a command reports that the preview is not running, ask the user to start it instead of retrying blindly.
- Read the output of every command you run before deciding the next step.
- Never expose secrets, tokens, or environment variables in generated client code.`;

function buildUserContent(instruction: string, images: AgentImage[] | undefined) {
  if (!images || images.length === 0) return instruction;

  const parts: Array<Record<string, unknown>> = [{ type: 'text', text: instruction }];
  for (const image of images) {
    if (!/^https?:\/\//i.test(image.url)) continue;
    parts.push({ type: 'image', image: new URL(image.url) });
  }
  return parts.length > 1 ? parts : instruction;
}

async function loadConversationHistory(
  projectId: string,
  conversationId: string | null | undefined,
  currentRequestId: string,
): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
  const rows = await prisma.message.findMany({
    where: {
      projectId,
      messageType: 'chat',
      role: { in: ['user', 'assistant'] },
      ...(conversationId ? { conversationId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 40,
    select: { role: true, content: true, requestId: true },
  });

  return rows
    .filter((row) => row.requestId !== currentRequestId && row.content.trim().length > 0)
    .slice(0, 20)
    .reverse()
    .map((row) => ({ role: row.role as 'user' | 'assistant', content: row.content }));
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
  } = options;

  const assistantMessageId = randomUUID();
  const startedAt = Date.now();
  let attemptedModel: string | null = null;

  try {
    const config = await resolveUserLlmConfig(userId, cliSource);
    if (!config) {
      throw new Error(
        'No OpenRouter key is configured. Ask the administrator to set OPENROUTER_API_KEY, or add your own OpenRouter key in Settings.',
      );
    }

    const candidates = await resolveModelCandidates(requestedModel);
    if (candidates.length === 0) {
      throw new Error('No OpenRouter models are available right now. Please try again shortly.');
    }

    let finishSummary: string | null = null;
    let text = '';
    let resolvedModelId = candidates[0].id;
    let usagePromise: PromiseLike<{ inputTokens?: number; outputTokens?: number }> | null = null;
    let lastError: unknown = null;

    const maxAttempts = Math.min(candidates.length, 4);
    let failureReason: string | null = null;
    for (let attemptIndex = 0; attemptIndex < maxAttempts; attemptIndex += 1) {
      const candidate = candidates[attemptIndex];
      const attemptStartedAt = Date.now();
      resolvedModelId = candidate.id;
      attemptedModel = candidate.id;
      finishSummary = null;
      let publishedChars = 0;

      const tools = createAgentTools(workspace, {
        onToolStart: (name) => {
          publishStatus(projectId, requestId, 'running', `Running ${name}…`);
        },
        onToolFinish: (name, output, isError) => {
          if (name === 'finish' && !isError) {
            finishSummary = output.trim() || null;
          }
          if (isError) {
            publishStatus(projectId, requestId, 'running', `Tool failed: ${output.slice(0, 200)}`);
          }
        },
        runCommand: async (command) => {
          publishStatus(projectId, requestId, 'running', `$ ${command}`);
          const result = await requestCommandRun({ projectId, requestId, command });
          return { output: result.output, exitCode: result.exitCode, status: result.status };
        },
        requestApproval: async ({ tool, summary }) => {
          publishStatus(projectId, requestId, 'running', summary);
          const decision = await requestApproval({ projectId, requestId, tool, summary });
          publishStatus(projectId, requestId, 'running', decision === 'approved' ? 'Approved by user' : 'Rejected by user');
          return decision === 'approved';
        },
      });

      try {
        recordModelRequest(candidate.id);
        publishStatus(projectId, requestId, 'running', `Using OpenRouter · ${candidate.name}`);
        const resolved = buildLanguageModel(config, candidate.id, (info) => {
          recordModelResult(candidate.id, { ok: info.status < 400, ...info });
        });

        const attemptAbort = new AbortController();
        const attempt = streamText({
          model: resolved.model,
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: buildUserContent(instruction, images) as never }],
          tools,
          stopWhen: [stepCountIs(30), hasToolCall('finish')],
          temperature: 0.2,
          abortSignal: attemptAbort.signal,
        });

        text = '';
        let lastPublished = 0;
        const publishStreaming = (force = false) => {
          const now = Date.now();
          if (!force && now - lastPublished < 500) return;
          lastPublished = now;
          streamManager.publish(projectId, {
            type: 'message',
            data: createRealtimeMessage({
              id: assistantMessageId,
              projectId,
              role: 'assistant',
              messageType: 'chat',
              content: text,
              conversationId: conversationId ?? null,
              cliSource: 'openrouter',
              requestId,
              isStreaming: !force,
              isFinal: force,
            }),
          });
        };

        const stream = attempt.textStream[Symbol.asyncIterator]();
        let watchdog: ReturnType<typeof setTimeout> | undefined;
        const first = await Promise.race([
          stream.next(),
          new Promise<'timeout'>((resolve) => {
            watchdog = setTimeout(() => resolve('timeout'), FIRST_TOKEN_TIMEOUT_MS);
          }),
        ]);
        if (watchdog) clearTimeout(watchdog);

        if (first === 'timeout') {
          attemptAbort.abort();
          throw new Error(`No first token within ${FIRST_TOKEN_TIMEOUT_MS}ms`);
        }

        let chunk = first;
        while (!chunk.done) {
          const delta = chunk.value as string;
          text += delta;
          publishedChars += delta.length;
          publishStreaming();
          chunk = await stream.next();
        }

        usagePromise = attempt.usage;
        recordModelResult(candidate.id, { ok: true, latencyMs: Date.now() - attemptStartedAt });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        recordModelResult(candidate.id, { ok: false, latencyMs: Date.now() - attemptStartedAt });

        // Content already reached the client: switching models now would splice
        // two different answers into one stream, so fail loudly instead.
        const decision = decideRotation({
          contentPublished: publishedChars > 0,
          attemptsLeft: maxAttempts - attemptIndex - 1,
          error,
        });
        if (!decision.rotate) {
          failureReason =
            decision.reason === 'stream-already-started'
              ? 'The model failed after it had already started answering. Please retry.'
              : decision.reason === 'permanent-error'
                ? 'OpenRouter rejected the request. Check the API key and model access, then retry.'
                : 'Every available free model failed. Please retry in a moment.';
          break;
        }
        publishStatus(projectId, requestId, 'running', 'Rotating to the next healthy free model…');
        await new Promise((resolve) => setTimeout(resolve, backoffForAttempt(attemptIndex)));
        text = '';
      }
    }

    if (lastError) {
      throw new Error(
        failureReason ??
          (lastError instanceof Error ? lastError.message : 'All OpenRouter models failed. Please try again.'),
      );
    }

    let inputTokens = 0;
    let outputTokens = 0;
    try {
      const usage = usagePromise ? await usagePromise : undefined;
      inputTokens = usage?.inputTokens ?? 0;
      outputTokens = usage?.outputTokens ?? 0;
    } catch {
      // Usage is best-effort; do not fail the run.
    }

    const finalText =
      text.trim() ||
      finishSummary ||
      `Task completed. Workspace provider: ${workspace.provider}.`;

    const assistantMessage = await createMessage({
      id: assistantMessageId,
      projectId,
      role: 'assistant',
      messageType: 'chat',
      content: finalText,
      conversationId: conversationId ?? null,
      cliSource,
      requestId,
    });

    streamManager.publish(projectId, {
      type: 'message',
      data: serializeMessage(assistantMessage, {
        requestId,
        isFinal: true,
        isStreaming: false,
        metadata: {
          provider: 'openrouter',
          model: resolvedModelId,
          durationMs: Date.now() - startedAt,
        },
      }),
    });

    await recordUsageEvent({
      userId,
      projectId,
      requestId,
      requestedModel: requestedModel ?? null,
      actualModel: resolvedModelId,
      inputTokens,
      outputTokens,
      status: 'succeeded',
      durationMs: Date.now() - startedAt,
    }).catch((error) => {
      console.warn('[Agent] Failed to record usage:', error);
    });

    await autoSyncProjectToGitHub(userId, projectId).catch((error) => {
      console.warn('[Agent] GitHub auto-sync skipped:', error);
    });

    await markUserRequestAsCompleted(requestId);
    await updateProjectActivity(projectId);
    publishStatus(projectId, requestId, 'completed');
  } catch (error) {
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
    streamManager.publish(projectId, {
      type: 'error',
      error: message,
      data: { requestId },
    });
  }
}
