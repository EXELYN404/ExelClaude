import 'server-only';

import { prisma } from '@/lib/db/client';
import { createMessage } from './message';
import {
  COMMAND_TIMEOUT_MS,
  buildCommandMetadata,
  isCommandPending,
  parseCommandMetadata,
  type CommandMetadata,
} from '@/lib/chat/commands';

const POLL_INTERVAL_MS = 1_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface PendingCommand {
  id: string;
  command: string;
  expiresAt: string;
  createdAt: string;
}

async function readCommand(messageId: string): Promise<CommandMetadata | null> {
  const row = await prisma.message.findUnique({
    where: { id: messageId },
    select: { metadataJson: true },
  });
  return parseCommandMetadata(row?.metadataJson);
}

async function writeMetadata(messageId: string, metadata: CommandMetadata) {
  await prisma.message.update({
    where: { id: messageId },
    data: { metadataJson: JSON.stringify(metadata) },
  });
}

/**
 * Publishes the command for the browser to execute and waits for the result.
 * The turn is already running inside the act route, so the window is bounded.
 */
export async function requestCommandRun(options: {
  projectId: string;
  requestId?: string | null;
  command: string;
  timeoutMs?: number;
}): Promise<{ status: CommandMetadata['status']; output: string; exitCode: number | null }> {
  const timeoutMs = options.timeoutMs ?? COMMAND_TIMEOUT_MS;
  const metadata = buildCommandMetadata(options.command, timeoutMs);

  const message = await createMessage({
    projectId: options.projectId,
    role: 'assistant',
    messageType: 'tool_use',
    content: options.command,
    metadata: { ...metadata, toolName: 'run_command', summary: options.command },
    requestId: options.requestId ?? undefined,
  });

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const current = await readCommand(message.id);
    if (!current) break;
    if (current.status === 'done') {
      return { status: 'done', output: current.output ?? '', exitCode: current.exitCode ?? null };
    }
  }

  const latest = await readCommand(message.id);
  if (latest && latest.status === 'pending') {
    await writeMetadata(message.id, { ...latest, status: 'expired' });
  }
  return { status: 'expired', output: 'The command did not run in time.', exitCode: null };
}

export async function completeCommandRun(
  projectId: string,
  messageId: string,
  result: { output: string; exitCode: number },
): Promise<CommandMetadata | null> {
  const row = await prisma.message.findFirst({
    where: { id: messageId, projectId, messageType: 'tool_use' },
    select: { metadataJson: true },
  });
  const metadata = parseCommandMetadata(row?.metadataJson);
  if (!metadata) return null;
  if (!isCommandPending(metadata)) return metadata;

  const next: CommandMetadata = {
    ...metadata,
    status: 'done',
    output: result.output.slice(0, 20_000),
    exitCode: result.exitCode,
    completedAt: new Date().toISOString(),
  };
  // Write the transcript entry first so the agent never sees a finished
  // command whose output is still missing from the conversation.
  await createMessage({
    projectId,
    role: 'tool',
    messageType: 'tool_result',
    content: next.output || '(no output)',
    metadata: {
      toolName: 'run_command',
      summary: metadata.command,
      exitCode: result.exitCode,
    },
  });

  await writeMetadata(messageId, next);
  return next;
}

export async function listPendingCommands(projectId: string): Promise<PendingCommand[]> {
  const rows = await prisma.message.findMany({
    where: {
      projectId,
      messageType: 'tool_use',
      createdAt: { gt: new Date(Date.now() - 15 * 60 * 1000) },
    },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: { id: true, metadataJson: true, createdAt: true },
  });

  return rows
    .map((row) => {
      const metadata = parseCommandMetadata(row.metadataJson);
      if (!metadata || !isCommandPending(metadata)) return null;
      return {
        id: row.id,
        command: metadata.command,
        expiresAt: metadata.expiresAt,
        createdAt: row.createdAt.toISOString(),
      };
    })
    .filter((item): item is PendingCommand => item !== null);
}
