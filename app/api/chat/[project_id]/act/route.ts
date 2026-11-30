/**
 * POST /api/chat/[project_id]/act
 *
 * Starts a cloud LLM agent run. The response returns immediately; the run
 * continues in the background (Vercel `waitUntil`) and streams progress to the
 * SSE endpoint.
 */

import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { waitUntil } from '@vercel/functions';
import { isHttpError, requireProjectAccess } from '@/lib/auth/guards';
import { mapProject, updateProject, updateProjectActivity } from '@/lib/services/project';
import { createMessage } from '@/lib/services/message';
import { AUTO_FREE_MODEL_ID } from '@/lib/llm/openrouter';
import { streamManager } from '@/lib/services/stream';
import { serializeMessage } from '@/lib/serializers/chat';
import { upsertUserRequest, markUserRequestAsProcessing } from '@/lib/services/user-requests';
import { seedWorkspace } from '@/lib/workspace/memory';
import { createWorkspace } from '@/lib/workspace';
import { runAgent, type AgentAttachment } from '@/lib/agent/run';
import { classifyAttachment, readAttachmentText } from '@/lib/attachments';
import { BRAIN_PROFILE_HEADER, detectTaskIntent } from '@/lib/llm/task-intent';
import { uploadProjectAsset } from '@/lib/services/assets';
import { prisma } from '@/lib/db/client';
import type { ChatActRequest } from '@/types/backend';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

interface NormalizedImage {
  name: string;
  url: string;
}

function coerceString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function inferExtensionFromMime(mime?: string): string {
  const normalized = (mime ?? '').toLowerCase();
  if (normalized.includes('jpeg') || normalized.includes('jpg')) return '.jpg';
  if (normalized.includes('gif')) return '.gif';
  if (normalized.includes('webp')) return '.webp';
  if (normalized.includes('svg')) return '.svg';
  return '.png';
}

async function normalizeImages(
  projectId: string,
  rawImages: unknown[],
): Promise<NormalizedImage[]> {
  const images: NormalizedImage[] = [];

  for (let index = 0; index < rawImages.length; index += 1) {
    const raw = rawImages[index];
    if (!raw || typeof raw !== 'object') continue;
    const record = raw as Record<string, unknown>;
    const name =
      typeof record.name === 'string' && record.name.trim() ? record.name.trim() : `Image ${index + 1}`;
    const existingUrl =
      typeof record.publicUrl === 'string'
        ? record.publicUrl
        : typeof record.public_url === 'string'
        ? record.public_url
        : typeof record.url === 'string' && /^https?:\/\//i.test(record.url)
        ? record.url
        : null;

    if (existingUrl) {
      images.push({ name, url: existingUrl });
      continue;
    }

    const base64 =
      typeof record.base64_data === 'string'
        ? record.base64_data
        : typeof record.base64Data === 'string'
        ? record.base64Data
        : null;
    if (!base64) continue;

    const mimeType =
      typeof record.mime_type === 'string'
        ? record.mime_type
        : typeof record.mimeType === 'string'
        ? record.mimeType
        : 'image/png';

    try {
      const safeName = `${name.replace(/[^a-zA-Z0-9-_]/g, '-') || 'image'}${inferExtensionFromMime(mimeType)}`;
      const uploaded = await uploadProjectAsset(
        projectId,
        safeName,
        Buffer.from(base64, 'base64'),
        mimeType,
      );
      images.push({ name, url: uploaded.publicUrl });
    } catch (error) {
      console.warn('[API] Failed to upload image attachment:', error);
    }
  }

  return images;
}

interface RawAttachment {
  name?: unknown;
  url?: unknown;
  publicUrl?: unknown;
  public_url?: unknown;
  mime?: unknown;
  type?: unknown;
}

/**
 * Files the user attached besides images. Text is extracted here so the model
 * receives content, not a link it cannot open.
 */
async function normalizeAttachments(rawAttachments: unknown[]): Promise<AgentAttachment[]> {
  const resolved = rawAttachments
    .filter((raw): raw is RawAttachment => Boolean(raw) && typeof raw === 'object')
    .map((raw, index) => {
      const url =
        coerceString(raw.publicUrl) ?? coerceString(raw.public_url) ?? coerceString(raw.url);
      if (!url || !/^https?:\/\//i.test(url)) return null;
      const name = coerceString(raw.name) ?? `Lampiran ${index + 1}`;
      const mime = coerceString(raw.mime) ?? coerceString(raw.type) ?? '';
      return { name, url, mime, kind: classifyAttachment(name, mime) };
    })
    .filter((item): item is { name: string; url: string; mime: string; kind: 'image' | 'document' } =>
      Boolean(item),
    )
    .slice(0, 6);

  return Promise.all(
    resolved.map(async (item) => {
      if (item.kind === 'image') return item;
      const text = await readAttachmentText(item.url, item.name, item.mime);
      return text ? { ...item, text } : item;
    }),
  );
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const routeStartedAt = Date.now();
  const mark = (label: string) =>
    console.log(`[Timing] act ${label} +${Date.now() - routeStartedAt}ms`);

  try {
    const { project_id } = await params;

    const rawBody = await request.json().catch(() => ({}));
    const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as ChatActRequest &
      Record<string, unknown>;

    const instruction = typeof body.instruction === 'string' ? body.instruction.trim() : '';
    // Chat mode is a plain conversation: no tools, no file access.
    const mode: 'agent' | 'chat' = body.mode === 'chat' ? 'chat' : 'agent';
    if (!instruction) {
      return NextResponse.json(
        { success: false, error: 'instruction is required' },
        { status: 400 },
      );
    }

    const rawImages = Array.isArray(body.images) ? body.images : [];
    const rawAttachments = Array.isArray((body as Record<string, unknown>).attachments)
      ? ((body as Record<string, unknown>).attachments as unknown[])
      : [];
    const [images, attachments] = await Promise.all([
      normalizeImages(project_id, rawImages),
      normalizeAttachments(rawAttachments),
    ]);

    // OpenRouter is the only provider. Legacy profile ids are ignored.
    const cliPreference = 'openrouter';

    const requestedRequestId =
      coerceString(body.requestId) ??
      coerceString((body as Record<string, unknown>).request_id) ??
      randomUUID();

    const conversationId =
      coerceString(body.conversationId) ??
      coerceString((body as Record<string, unknown>).conversation_id) ??
      randomUUID();

    // Auth, the project row and the two lookups routing needs are independent:
    // awaiting them one by one cost several seconds before the model started.
    const [{ user, project: projectRow }, existingRequest, recentToolMessages] = await Promise.all([
      requireProjectAccess(project_id),
      // A client-provided request id must never address another tenant's row.
      prisma.userRequest.findUnique({
        where: { id: requestedRequestId },
        select: { projectId: true },
      }),
      mode === 'chat'
        ? Promise.resolve([])
        : prisma.message
            .findMany({
              where: {
                projectId: project_id,
                conversationId,
                messageType: { in: ['tool_use', 'tool_result'] },
              },
              orderBy: { createdAt: 'desc' },
              take: 8,
              select: { messageType: true, metadataJson: true },
            })
            .catch(() => []),
    ]);
    mark('auth+project');

    const project = mapProject(projectRow as unknown as Record<string, unknown>);

    const selectedModel =
      coerceString(body.selectedModel) ??
      coerceString((body as Record<string, unknown>).selected_model) ??
      project.selectedModel ??
      AUTO_FREE_MODEL_ID;

    const requestId =
      existingRequest && existingRequest.projectId !== project_id ? randomUUID() : requestedRequestId;

    // Task-aware routing: pick the brain order for this turn from the mode, the
    // message and where the conversation stands (e.g. just read a file, or a
    // command failed). Pure string work — no extra API call, no latency.
    // Chat mode never uses tools, so the intent is known without a DB round trip.
    const recentTools = recentToolMessages
      .filter((entry) => entry.messageType === 'tool_use')
      .map((entry) => (entry.metadataJson as { toolName?: string } | null)?.toolName)
      .filter((name): name is string => typeof name === 'string');
    const latestToolMessage = recentToolMessages[0];
    const lastToolFailed =
      latestToolMessage?.messageType === 'tool_result' &&
      Boolean((latestToolMessage.metadataJson as { isError?: boolean } | null)?.isError);
    const brainProfile = detectTaskIntent({
      mode,
      message: instruction,
      recentTools,
      lastToolFailed,
    });

    const userMessage = await createMessage({
      projectId: project_id,
      role: 'user',
      messageType: 'chat',
      content: instruction,
      conversationId,
      cliSource: cliPreference,
      requestId,
      metadata: images.length > 0 ? { attachments: images.map((image) => ({ name: image.name, publicUrl: image.url })) } : undefined,
    });

    streamManager.publish(project_id, {
      type: 'message',
      data: serializeMessage(userMessage, { requestId }),
    });

    mark('message-published');
    // Bookkeeping must not sit between the user pressing send and the model
    // answering: these writes were adding 3-5s to every turn. Only the
    // workspace seed is awaited, because the agent tools read from it.
    let session: { id: string } | null = null;
    const bookkeeping = Promise.all([
      upsertUserRequest({
        id: requestId,
        projectId: project_id,
        instruction,
        cliPreference,
      }),
      prisma.session
        .create({
          data: {
            projectId: project_id,
            sessionType: 'chat',
            cliType: cliPreference,
            sessionId: requestId,
            modelName: selectedModel,
            status: 'active',
          },
        })
        .then((created) => {
          session = created;
          return created;
        })
        .catch(() => null),
      updateProjectActivity(project_id),
      project.preferredCli !== cliPreference || project.selectedModel !== selectedModel
        ? updateProject(project_id, { preferredCli: cliPreference, selectedModel }).catch(
            (error) => console.error('[API] Failed to persist project model settings:', error),
          )
        : Promise.resolve(),
    ])
      .then(() => markUserRequestAsProcessing(requestId))
      .catch((error) => console.error('[API] Failed to record request bookkeeping:', error));

    // The workspace only matters for tools; chat answers need no files.
    if (mode !== 'chat') await seedWorkspace(project_id).catch(() => undefined);
    mark('parallel-writes');

    const workspace = createWorkspace(project);

    const task = runAgent({
      userId: user.id,
      projectId: project_id,
      instruction,
      mode,
      requestId,
      conversationId,
      cliSource: cliPreference,
      requestedModel: selectedModel,
      workspace,
      images,
      attachments,
      brainProfile,
    })
      .catch(async (error) => {
        console.error('[API] Agent run failed:', error);
        // A failed turn must say why: otherwise the chat looks like it simply
        // ignored the message.
        const detail = error instanceof Error ? error.message : 'Agent run failed';
        try {
          const failure = await createMessage({
            projectId: project_id,
            role: 'assistant',
            messageType: 'error',
            content: detail,
            requestId,
            conversationId,
          });
          streamManager.publish(project_id, {
            type: 'message',
            data: serializeMessage(failure),
          });
        } catch (publishError) {
          console.error('[API] Failed to record agent failure:', publishError);
        }
      })
      .finally(async () => {
        await bookkeeping;
        if (session) {
          await prisma.session
            .update({ where: { id: session.id }, data: { status: 'ended', endedAt: new Date() } })
            .catch(() => undefined);
        }
      });

    if (process.env.VERCEL) {
      waitUntil(task);
    } else {
      void task;
    }

    return NextResponse.json(
      {
        success: true,
        message: 'AI execution started',
        requestId,
        conversationId,
        userMessageId: userMessage.id,
      },
      { headers: { [BRAIN_PROFILE_HEADER]: brainProfile } },
    );
  } catch (error) {
    if (isHttpError(error)) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[API] Failed to start AI execution:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to execute AI',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
