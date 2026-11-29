import 'server-only';

import { randomUUID } from 'crypto';
import { hasToolCall, stepCountIs, streamText } from 'ai';
import type { Workspace } from '@/lib/workspace';
import { buildLanguageModel } from '@/lib/llm/model';
import { resolveUserLlmConfig } from '@/lib/services/settings';
import { assertQuota, recordUsage } from '@/lib/services/usage';
import { recordModelRequest, recordModelResult, resolveModelCandidates } from '@/lib/llm/openrouter';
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
- If the workspace supports run_command, use it to install dependencies and verify the build when useful. Start the dev server on port 3000 with a background process, for example: "nohup npm run dev -- --port 3000 > /tmp/dev.log 2>&1 &".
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

  try {
    const config = await resolveUserLlmConfig(userId, cliSource);
    if (!config) {
      throw new Error(
        'No OpenRouter key is configured. Ask the administrator to set OPENROUTER_API_KEY, or add your own OpenRouter key in Settings.',
      );
    }

    await assertQuota(userId, config.source);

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
    for (let attemptIndex = 0; attemptIndex < maxAttempts; attemptIndex += 1) {
      const candidate = candidates[attemptIndex];
      const attemptStartedAt = Date.now();
      resolvedModelId = candidate.id;
      finishSummary = null;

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
      });

      try {
        recordModelRequest(candidate.id);
        publishStatus(projectId, requestId, 'running', `Using OpenRouter · ${candidate.name}`);
        const resolved = buildLanguageModel(config, candidate.id, (info) => {
          recordModelResult(candidate.id, { ok: info.status < 400, ...info });
        });

        const attempt = streamText({
          model: resolved.model,
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: buildUserContent(instruction, images) as never }],
          tools,
          stopWhen: [stepCountIs(30), hasToolCall('finish')],
          temperature: 0.2,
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

        for await (const delta of attempt.textStream) {
          text += delta;
          publishStreaming();
        }

        usagePromise = attempt.usage;
        recordModelResult(candidate.id, { ok: true, latencyMs: Date.now() - attemptStartedAt });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        text = '';
        recordModelResult(candidate.id, { ok: false, latencyMs: Date.now() - attemptStartedAt });
        if (attemptIndex < maxAttempts - 1) {
          publishStatus(projectId, requestId, 'running', 'Rotating to the next healthy free model…');
        }
      }
    }

    if (lastError) {
      throw lastError instanceof Error ? lastError : new Error('All OpenRouter models failed. Please try again.');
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

    await recordUsage(userId, inputTokens, outputTokens).catch((error) => {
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
